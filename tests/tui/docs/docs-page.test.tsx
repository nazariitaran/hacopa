import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { createLogger } from "../../../src/log/logger.ts";
import { createAppStore } from "../../../src/tui/state/app-state.ts";
import { footerOf, mountApp } from "../commands/harness.tsx";
import { cursorLine, until } from "../frame.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, databaseHash, type LoadedApp, screenKinds } from "../state/helpers.ts";
import { idArg, runElsewhere } from "../tickets/helpers.tsx";
import { focusConfirm, focusedButton, lines, lineWith } from "../widgets/helpers.tsx";
import {
  cliDocs,
  docsProject,
  folderNamed,
  mountDocs,
  pageNamed,
  selectedDoc,
  stateDocs,
  treeRows,
} from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const GUIDES = {
  folders: ["Guides/Deep", "Archive"],
  pages: [
    { name: "Top", body: "The top page" },
    { name: "Setup", folder: "Guides", body: "How to set up" },
    { name: "Inner", folder: "Guides/Deep", body: "Deep inside" },
  ],
};

/** The ids of the folders the database holds closed. */
function savedClosed(loaded: LoadedApp): number[] {
  const db = new Database(loaded.fixture.databasePath, { readonly: true });
  try {
    return db
      .query<{ id: number }, []>("SELECT id FROM folder WHERE collapsed = 1 ORDER BY id")
      .all()
      .map((row) => row.id);
  } finally {
    db.close();
  }
}

async function expectCliAgrees(loaded: LoadedApp): Promise<void> {
  expect(await cliDocs(loaded)).toEqual(stateDocs(loaded.app));
}

function rename(loaded: LoadedApp, table: "page" | "folder", id: number, name: string): void {
  const db = new Database(loaded.fixture.databasePath);
  try {
    db.run(`UPDATE ${table} SET name = ? WHERE id = ?`, [name, id]);
  } finally {
    db.close();
  }
}

describe("the Docs page at start", () => {
  test("with the startup page docs, opens on the first page in tree order, shown beside the tree", async () => {
    const loaded = await docsProject({ ...GUIDES, startOnDocs: true });
    const { fixture } = loaded;
    const log = createLogger({
      folder: mkdtempSync(join(fixture.env.HACOPA_HOME, "log-")),
      front: "tui",
    });
    const app = createAppStore({ log, env: fixture.env });
    expect(await app.actions.open({ id: fixture.id, name: fixture.name, folders: [] })).toBe(true);
    const { setup } = await mountApp(mount, { app, renderer: { width: 100, height: 20 } });
    const frame = await step(setup);
    expect(screenKinds({ app })).toEqual(["docs"]);
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Inner").id });
    expect(cursorLine(frame)).toContain("Inner");
    expect(lineWith(frame, "┌─Pages")).toContain("┌─Inner");
    expect(frame).toContain("Deep inside");
    await app.getState().project?.handle.close();
  });

  test("in a project with no pages, the tree and the page beside it say how to create one", async () => {
    const loaded = await docsProject();
    const { setup } = await mountDocs(mount, loaded, { width: 100, height: 16 });
    const frame = setup.captureCharFrame();
    expect(selectedDoc(loaded.app)).toBeNull();
    expect(lineWith(frame, "┌─Pages")).toContain("┌─Docs");
    const first = lineWith(frame, "No pages");
    expect(first).toMatch(
      /^ │ +No pages: n makes one +││No pages yet: n makes a page, ⇧n a folder +│$/,
    );
  });
  test("an empty folder's pane says how to make a page in it", async () => {
    const loaded = await docsProject({ folders: ["Empty"], pages: [{ name: "Top" }] });
    const { app } = loaded;
    const { setup } = await mountDocs(mount, loaded, { width: 100, height: 16 });
    await step(setup, () =>
      app.actions.selectDoc({ kind: "folder", id: folderNamed(app, "Empty").id }),
    );
    expect(lineWith(setup.captureCharFrame(), "An empty folder")).toMatch(
      /││An empty folder: n makes a page in it +│$/,
    );
  });
});

describe("the tree", () => {
  test("lists folders before pages at each level, each by name ignoring case, and an empty folder", async () => {
    const loaded = await docsProject({
      folders: ["Banana", "Ärger", "apple/Inner"],
      pages: [
        { name: "Ärger page" },
        { name: "apple page" },
        { name: "Banana page" },
        { name: "Inside", folder: "apple" },
      ],
    });
    const { setup } = await mountDocs(mount, loaded);
    expect(treeRows(setup.captureCharFrame())).toEqual([
      "▾ ▢ apple",
      "    ▢ Inner",
      "    ≡ Inside",
      "  ▢ Banana",
      "  ▢ Ärger",
      "  ≡ apple page",
      "  ≡ Banana page",
      "  ≡ Ärger page",
    ]);
  });

  test("left and right close and open a folder, and so does a click on its mark", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { arrow, click, setup } = await mountDocs(mount, loaded);
    const guides = folderNamed(app, "Guides");
    await arrow("up");
    expect(selectedDoc(app)).toEqual({ kind: "folder", id: folderNamed(app, "Guides/Deep").id });
    await arrow("up");
    expect(selectedDoc(app)).toEqual({ kind: "folder", id: guides.id });
    expect(treeRows(await arrow("left"))).toEqual(["  ▢ Archive", "▸ ■ Guides", "  ≡ Top"]);
    expect(app.getState().docsPage.closed).toEqual(new Set([guides.id]));
    expect(treeRows(await arrow("right"))).toHaveLength(6);
    await click("▾ ▢ Guides");
    expect(treeRows(setup.captureCharFrame())).toEqual(["  ▢ Archive", "▸ ■ Guides", "  ≡ Top"]);
    await click("▸ ■ Guides");
    expect(treeRows(setup.captureCharFrame())).toHaveLength(6);
  });

  test("closed folders last through the Tickets page and a refresh, and not into another project", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { arrow, click, refresh, setup } = await mountDocs(mount, loaded);
    await arrow("up");
    await arrow("up");
    await arrow("left");
    const closed = ["  ▢ Archive", "▸ ■ Guides", "  ≡ Top"];
    await click("Tickets");
    expect(screenKinds({ app })).toEqual(["tickets"]);
    expect(treeRows(await click("Docs"))).toEqual(closed);
    expect(treeRows(await refresh())).toEqual(closed);

    const other = await docsProject(GUIDES);
    await step(setup, () => app.actions.load(other.handle));
    expect(app.getState().docsPage.closed.size).toBe(0);
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Inner").id });
  });

  test("closing and opening a folder is saved, and the project opens with it closed", async () => {
    const loaded = await docsProject(GUIDES);
    const { app, fixture } = loaded;
    const { arrow, setup } = await mountDocs(mount, loaded);
    const guides = folderNamed(app, "Guides");
    const archive = folderNamed(app, "Archive");
    await step(setup, () => app.actions.setFolderOpen(archive.id, false));
    await arrow("up");
    await arrow("up");
    await arrow("left");
    await until(setup, () => savedClosed(loaded).length === 2);
    expect(savedClosed(loaded)).toEqual([guides.id, archive.id].sort((a, b) => a - b));
    await arrow("right");
    await until(setup, () => savedClosed(loaded).length === 1);
    expect(savedClosed(loaded)).toEqual([archive.id]);

    const log = createLogger({
      folder: mkdtempSync(join(fixture.env.HACOPA_HOME, "log-")),
      front: "tui",
    });
    const again = createAppStore({ log, env: fixture.env });
    expect(await again.actions.open({ id: fixture.id, name: fixture.name, folders: [] })).toBe(
      true,
    );
    expect(again.getState().docsPage.closed).toEqual(new Set([archive.id]));
    await again.getState().project?.handle.close();
  });

  test("a folder closed just before the project closes is saved once the queued writes settle", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const archive = folderNamed(app, "Archive");
    app.actions.setFolderOpen(archive.id, false);
    await app.actions.settled();
    expect(savedClosed(loaded)).toEqual([archive.id]);
  });

  test("a page opened as a target opens and saves the closed folders above it", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { setup } = await mountDocs(mount, loaded);
    const guides = folderNamed(app, "Guides");
    const deep = folderNamed(app, "Guides/Deep");
    const archive = folderNamed(app, "Archive");
    for (const folder of [guides, deep, archive]) {
      await step(setup, () => app.actions.setFolderOpen(folder.id, false));
    }
    await step(setup, () => app.actions.showTarget({ kind: "page", name: "Guides/Deep/Inner" }));
    await app.actions.settled();
    const inner = pageNamed(app, "Inner");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: inner.id });
    expect(app.getState().docsPage.closed).toEqual(new Set([archive.id]));
    expect(savedClosed(loaded)).toEqual([archive.id]);
  });

  test("a selection inside a folder closed elsewhere moves to that folder", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { setup } = await mountDocs(mount, loaded);
    const guides = folderNamed(app, "Guides");
    const frame = await step(setup, () => app.actions.setFolderOpen(guides.id, false));
    expect(selectedDoc(app)).toEqual({ kind: "folder", id: guides.id });
    expect(cursorLine(frame)).toContain("▸ ■ Guides");
  });
});

describe("the tree's filter", () => {
  test("/ shows the pages whose path matches with the folders above them open, and leaves the closed folders as they were", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { press, pressEscape, setup } = await mountDocs(mount, loaded);
    const guides = folderNamed(app, "Guides");
    await step(setup, () => app.actions.setFolderOpen(guides.id, false));
    await until(setup, () => savedClosed(loaded).length === 1);
    expect(lineWith(setup.captureCharFrame(), "Filter")).toContain("3 pages");

    await press("/");
    await until(setup, () => setup.renderer.currentFocusedEditor !== null);
    const deep = await step(setup, () => setup.mockInput.typeText("deep"));
    expect(app.getState().docsPage.query).toBe("deep");
    expect(treeRows(deep)).toEqual(["▾ ▢ Guides", "  ▾ ▢ Deep", "      ≡ Inner"]);
    expect(lineWith(deep, "Filter")).toContain("1 of 3 pages");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Inner").id });
    await until(setup, () => setup.captureCharFrame().includes("Deep inside"));
    // A folder's path is in its pages' paths, and the words match in any order.
    const both = await step(setup, () => app.actions.filterDocs("setup guides"));
    expect(treeRows(both)).toEqual(["▾ ▢ Guides", "    ≡ Setup"]);
    expect(app.getState().docsPage.closed).toEqual(new Set([guides.id]));
    expect(savedClosed(loaded)).toEqual([guides.id]);

    await pressEscape();
    expect(app.getState().docsPage.query).toBe("setup guides");
    // The tree has focus: escape clears the filter, and the folders above the selection open.
    const cleared = await pressEscape();
    expect(app.getState().docsPage.query).toBe("");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Setup").id });
    expect(treeRows(cleared)).toHaveLength(6);
    await until(setup, () => savedClosed(loaded).length === 0);
  });

  test("a filter that matches nothing says so in the tree and beside it; up and down in the field move over its rows", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { press, setup } = await mountDocs(mount, loaded);
    await press("/");
    await until(setup, () => setup.renderer.currentFocusedEditor !== null);
    const none = await step(setup, () => setup.mockInput.typeText("nothing"));
    expect(selectedDoc(app)).toBeNull();
    expect(treeRows(none)).toEqual(["  No match"]);
    lineWith(none, "No page matches the filter");
    await step(setup, () => {
      for (let n = 0; n < 7; n++) setup.mockInput.pressBackspace();
      setup.mockInput.typeText("guides");
    });
    expect(cursorLine(setup.captureCharFrame())).toContain("Inner");
    expect(cursorLine(await press("ARROW_DOWN"))).toContain("Setup");
    expect(cursorLine(await press("ARROW_DOWN"))).toContain("Setup");
    expect(cursorLine(await press("ARROW_UP"))).toContain("Inner");
    expect(cursorLine(await press("ARROW_UP"))).toContain("Deep");
    expect(app.getState().docsPage.query).toBe("guides");
  });

  test("a page made where the filter hides it clears the filter and is selected", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { setup } = await mountDocs(mount, loaded);
    await step(setup, () => app.actions.filterDocs("setup"));
    await step(setup, () => app.actions.createPage("Notes", null));
    expect(app.getState().docsPage.query).toBe("");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Notes").id });
    expect(cursorLine(await step(setup))).toContain("Notes");
  });

  test("a page or folder renamed out of the filter clears it and stays selected", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { setup } = await mountDocs(mount, loaded);
    const setupPage = pageNamed(app, "Setup").id;
    await step(setup, () => app.actions.filterDocs("setup"));
    expect(selectedDoc(app)).toEqual({ kind: "page", id: setupPage });
    await step(setup, () => app.actions.renamePage(setupPage, "Install"));
    expect(app.getState().docsPage.query).toBe("");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: setupPage });
    expect(cursorLine(await step(setup))).toContain("Install");

    const archive = folderNamed(app, "Archive").id;
    await step(setup, () => app.actions.filterDocs("archive"));
    expect(selectedDoc(app)).toEqual({ kind: "folder", id: archive });
    await step(setup, () => app.actions.renameFolder(archive, "Old"));
    expect(app.getState().docsPage.query).toBe("");
    expect(cursorLine(await step(setup))).toContain("Old");
  });

  test("left walks up the folders the filter keeps open, and a click on a folder's mark leaves it open", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { arrow, click, setup } = await mountDocs(mount, loaded);
    await step(setup, () => app.actions.filterDocs("inner"));
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Inner").id });
    await arrow("left");
    expect(selectedDoc(app)).toEqual({ kind: "folder", id: folderNamed(app, "Guides/Deep").id });
    const up = await arrow("left");
    expect(selectedDoc(app)).toEqual({ kind: "folder", id: folderNamed(app, "Guides").id });
    expect(treeRows(up)).toHaveLength(3);
    await click("▾ ▢ Guides");
    expect(treeRows(setup.captureCharFrame())).toHaveLength(3);
    expect(app.getState().docsPage.closed).toEqual(new Set());
  });
});

describe("the tree's commands", () => {
  test("new page and new folder create in the selected folder and select what they made", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { press, type, enter, pressEscape, setup } = await mountDocs(mount, loaded);
    await press("n");
    expect(setup.captureCharFrame()).toContain("In Guides/Deep");
    await type("Notes");
    await enter();
    await until(setup, () => app.getState().screens.at(-1)?.kind === "doc-editor");
    const made = await pressEscape();
    expect(pageNamed(app, "Notes").folder).toBe("Guides/Deep");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Notes").id });
    expect(cursorLine(made)).toContain("≡ Notes");
    expect(made).toContain("This page is empty");
    await expectCliAgrees(loaded);

    await press("n", { shift: true });
    await type("Sub");
    await enter();
    const folder = await until(setup, () => app.getState().project?.folders.length === 4);
    expect(folderNamed(app, "Guides/Deep/Sub").pages).toBe(0);
    expect(selectedDoc(app)).toEqual({
      kind: "folder",
      id: folderNamed(app, "Guides/Deep/Sub").id,
    });
    expect(cursorLine(folder)).toContain("▢ Sub");
    await expectCliAgrees(loaded);
  });

  test("a new folder in a closed folder opens it, so the tree shows the new one", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { press, type, enter, setup } = await mountDocs(mount, loaded);
    const guides = folderNamed(app, "Guides");
    await step(setup, () => app.actions.setFolderOpen(guides.id, false));
    await press("n", { shift: true });
    expect(setup.captureCharFrame()).toContain("In Guides");
    await type("Fresh");
    await enter();
    const frame = await until(setup, () => app.getState().project?.folders.length === 4);
    expect(app.getState().docsPage.closed.has(guides.id)).toBe(false);
    expect(cursorLine(frame)).toContain("▢ Fresh");
    await until(setup, () => savedClosed(loaded).length === 0);
  });

  test("a taken name, or one a folder cannot have, shows under the field and writes nothing", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const path = loaded.fixture.databasePath;
    const { press, type, enter, pressEscape, setup } = await mountDocs(mount, loaded);
    const hash = databaseHash(path);
    await press("n");
    await type("setup");
    await enter();
    const taken = await until(setup, () => setup.captureCharFrame().includes("already named"));
    expect(taken).toContain('a page is already named "Setup"');
    expect(app.getState().screens.at(-1)?.kind).toBe("dialog");
    await pressEscape();

    await press("n", { shift: true });
    await type("a/b");
    await enter();
    const refused = await until(setup, () => setup.captureCharFrame().includes("cannot contain"));
    expect(refused).toContain("a folder name cannot contain /, |, [ or ]");
    await pressEscape();
    expect(screenKinds({ app })).toEqual(["docs"]);
    expect(databaseHash(path)).toBe(hash);
    await expectCliAgrees(loaded);
  });

  test("rename renames the selected page or folder, and a taken name is refused", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { press, type, enter, arrow, pressEscape, setup } = await mountDocs(mount, loaded);
    const inner = pageNamed(app, "Inner");
    await press("r");
    for (let n = 0; n < 5; n++) await press("BACKSPACE");
    await type("Core");
    await enter();
    const renamed = await until(
      setup,
      () => app.getState().project?.pages.some((p) => p.name === "Core") === true,
    );
    expect(selectedDoc(app)).toEqual({ kind: "page", id: inner.id });
    expect(lineWith(renamed, "┌─Pages")).toContain("┌─Core");
    await expectCliAgrees(loaded);

    await arrow("up");
    await press("r");
    for (let n = 0; n < 4; n++) await press("BACKSPACE");
    await type("Low");
    await enter();
    await until(
      setup,
      () => app.getState().project?.folders.some((f) => f.path === "Guides/Low") === true,
    );
    await expectCliAgrees(loaded);

    await arrow("up");
    await press("r");
    for (let n = 0; n < 6; n++) await press("BACKSPACE");
    await type("archive");
    await enter();
    const taken = await until(setup, () => setup.captureCharFrame().includes("already has"));
    expect(taken).toContain('a folder already has the path "Archive"');
    await pressEscape();
    expect(folderNamed(app, "Guides").name).toBe("Guides");
  });

  test("move offers the top level first and marks the current folder; a folder's own subtree is left out", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { press, enter, arrow, pressEscape, setup } = await mountDocs(mount, loaded);
    const guides = folderNamed(app, "Guides");
    await arrow("up");
    await arrow("up");
    expect(selectedDoc(app)).toEqual({ kind: "folder", id: guides.id });
    const offered = await press("m");
    expect(offered).toContain("Top level (current)");
    expect(offered).toContain("Archive");
    expect(offered).not.toContain("Guides/Deep");
    await pressEscape();

    await arrow("down");
    await arrow("down");
    const page = await press("m");
    expect(lines(page).findIndex((line) => line.includes("Top level"))).toBeLessThan(
      lines(page).findIndex((line) => line.includes("Guides/Deep (current)")),
    );
    await arrow("up");
    await arrow("up");
    await enter();
    const moved = await until(setup, () => pageNamed(app, "Inner").folder === "Archive");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Inner").id });
    expect(cursorLine(moved)).toContain("≡ Inner");
    await expectCliAgrees(loaded);

    await arrow("down");
    expect(selectedDoc(app)).toEqual({ kind: "folder", id: guides.id });
    await press("m");
    await arrow("down");
    await enter();
    await until(setup, () => folderNamed(app, "Archive/Guides").id === guides.id);
    expect(selectedDoc(app)).toEqual({ kind: "folder", id: guides.id });
    await expectCliAgrees(loaded);
  });

  test("delete confirms; a folder's dialog counts what goes with it, and the next row is selected", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { press, enter, arrow, setup } = await mountDocs(mount, loaded);
    await press("DELETE");
    expect(setup.captureCharFrame()).toContain('Delete page "Inner"?');
    await focusConfirm(setup);
    await enter();
    const gone = await until(setup, () => app.getState().project?.pages.length === 2);
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Setup").id });
    expect(gone).toContain('page "Inner" deleted');
    await expectCliAgrees(loaded);

    await arrow("up");
    await arrow("up");
    const asked = await press("DELETE");
    expect(asked).toContain('Delete folder "Guides"?');
    expect(asked).toContain("The 1 folder and 1 page in it are deleted");
    await focusConfirm(setup);
    await enter();
    const after = await until(setup, () => app.getState().project?.folders.length === 1);
    expect(after).toContain('folder "Guides" deleted with 1 folder and 1 page');
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Top").id });
    await expectCliAgrees(loaded);

    await arrow("up");
    expect(await press("DELETE")).toContain("It is empty.");
  });

  test("cancelling a delete leaves the database file as it was", async () => {
    const loaded = await docsProject(GUIDES);
    const path = loaded.fixture.databasePath;
    const { press, pressEscape, arrow, app, setup } = await mountDocs(mount, loaded);
    const hash = databaseHash(path);
    await press("DELETE");
    await pressEscape();
    await arrow("up");
    await press("DELETE");
    expect(focusedButton(setup)).toBe("[ Cancel ]");
    await step(setup, () => setup.mockInput.pressEnter());
    expect(screenKinds({ app })).toEqual(["docs"]);
    await step(setup, () => app.actions.refresh());
    expect(databaseHash(path)).toBe(hash);
    expect(app.getState().project?.pages).toHaveLength(3);
  });

  test("tab moves focus between the tree and the page beside it", async () => {
    const body = Array.from({ length: 40 }, (_, n) => `line ${n + 1}`).join("\n\n");
    const loaded = await docsProject({ pages: [{ name: "Long", body }, { name: "Next" }] });
    const { tab, arrow, app, setup } = await mountDocs(mount, loaded, { height: 16 });
    const long = { kind: "page" as const, id: pageNamed(app, "Long").id };
    expect(setup.captureCharFrame()).toContain("││ line 1 ");
    await tab();
    const scrolled = await arrow("down");
    expect(scrolled).not.toContain("││ line 1 ");
    expect(scrolled).toContain("││ line 2 ");
    expect(selectedDoc(app)).toEqual(long);
    await tab();
    await arrow("down");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Next").id });
  });
});

describe("outside changes", () => {
  test("another process deletes the selected page: after a refresh the next row is selected", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { refresh } = await mountDocs(mount, loaded);
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Inner").id });
    await runElsewhere(loaded, ["page", "delete", await idArg(loaded, "page", "Inner")]);
    const frame = await refresh();
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Setup").id });
    expect(cursorLine(frame)).toContain("≡ Setup");
    expect(frame).toContain("How to set up");
  });

  test("another process creates a page: after a refresh it is in the tree and the selection stays", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { refresh } = await mountDocs(mount, loaded);
    const before = selectedDoc(app);
    await runElsewhere(loaded, ["page", "create", "Aaa", "--folder", "Guides/Deep"]);
    const frame = await refresh();
    expect(treeRows(frame)).toContain("      ≡ Aaa");
    expect(selectedDoc(app)).toEqual(before);
    expect(cursorLine(frame)).toContain("≡ Inner");
  });

  test("a refresh reads the shown page's body again", async () => {
    const loaded = await docsProject(GUIDES);
    const { refresh } = await mountDocs(mount, loaded);
    await runElsewhere(loaded, [
      "page",
      "update",
      await idArg(loaded, "page", "Inner"),
      "--body",
      "Written elsewhere",
    ]);
    expect(await refresh()).toContain("Written elsewhere");
  });

  test("a page name and a body holding escape sequences draw as plain characters", async () => {
    const loaded = await docsProject({
      pages: [{ name: "Plain", body: "\x1b[31mred\x1b[0m and \x1b]52;c;aGk=\x07copied" }],
    });
    const { app } = loaded;
    const { refresh } = await mountDocs(mount, loaded);
    rename(
      loaded,
      "page",
      pageNamed(app, "Plain").id,
      "a \x1b[31mred\x1b[0m name\x1b]52;c;aGk=\x07!",
    );
    const frame = await refresh();
    expect(frame).toContain("≡ a red name!");
    expect(lineWith(frame, "┌─Pages")).toContain("┌─a red name!");
    expect(frame).toContain("red and copied");
    expect(frame).not.toContain("\x1b");
    expect(frame).not.toContain("52;c");
  });
});

describe("the narrow layout", () => {
  test("at 60 columns the tree fills the page, and enter opens the page on a screen of its own", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { enter, pressEscape, tab, setup } = await mountDocs(mount, loaded, {
      width: 60,
      height: 16,
    });
    const frame = setup.captureCharFrame();
    expect(lineWith(frame, "┌─Pages")).toMatch(/^ ┌─Pages─+┐$/);
    expect(lineWith(frame, "┌─Pages")).toHaveLength(59);
    expect(frame).not.toContain("Deep inside");
    expect(await tab()).toBe(frame);
    const opened = await enter();
    expect(screenKinds({ app })).toEqual(["docs", "doc"]);
    expect(opened).toContain("┌─Inner");
    expect(opened).toContain("Deep inside");
    await pressEscape();
    expect(screenKinds({ app })).toEqual(["docs"]);
  });

  test("a page's screen closes when a refresh finds the page gone, with a notice", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { enter, refresh } = await mountDocs(mount, loaded, { width: 60, height: 16 });
    await enter();
    await runElsewhere(loaded, ["page", "delete", await idArg(loaded, "page", "Inner")]);
    const frame = await refresh();
    expect(screenKinds({ app })).toEqual(["docs"]);
    expect(frame).toContain('page "Inner" was deleted');
  });
});

describe("the full screen", () => {
  test("f opens the selected page on a screen of its own from the tree and from the page beside it", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { press, pressEscape, tab, setup } = await mountDocs(mount, loaded);
    await step(setup, () =>
      app.actions.selectDoc({ kind: "page", id: pageNamed(app, "Setup").id }),
    );
    const opened = await press("f");
    expect(screenKinds({ app })).toEqual(["docs", "doc"]);
    expect(opened).toContain("┌─Setup");
    expect(opened).not.toContain("┌─Pages");
    await pressEscape();
    expect(screenKinds({ app })).toEqual(["docs"]);
    const besideFocused = await tab();
    expect(footerOf(besideFocused)).not.toContain("enter Open");
    const again = await press("f");
    expect(screenKinds({ app })).toEqual(["docs", "doc"]);
    expect(again).toContain("┌─Setup");
    expect(again).not.toContain("┌─Pages");
  });

  test("f in the filter is a letter of the query", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { press, type } = await mountDocs(mount, loaded);
    await press("/");
    await type("f");
    expect(screenKinds({ app })).toEqual(["docs"]);
    expect(app.getState().docsPage.query).toBe("f");
  });

  test("f on a folder does nothing", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { press, setup } = await mountDocs(mount, loaded);
    await step(setup, () =>
      app.actions.selectDoc({ kind: "folder", id: folderNamed(app, "Guides").id }),
    );
    await press("f");
    expect(screenKinds({ app })).toEqual(["docs"]);
  });
});

describe("focus and enter", () => {
  test("two tabs with no frame between them come back to the tree", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { setup, arrow } = await mountDocs(mount, loaded);
    await step(setup, () => {
      setup.mockInput.pressTab();
      setup.mockInput.pressTab();
    });
    await arrow("down");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Setup").id });
  });

  test("tab then enter with no frame between them leaves focus on the page", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { setup, arrow } = await mountDocs(mount, loaded);
    await step(setup, () => {
      setup.mockInput.pressTab();
      setup.mockInput.pressEnter();
    });
    await arrow("down");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Inner").id });
  });

  test("tab, enter and tab with no frame between them: enter leaves the page focused, tab goes back", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { setup, arrow } = await mountDocs(mount, loaded);
    await step(setup, () => {
      setup.mockInput.pressTab();
      setup.mockInput.pressEnter();
      setup.mockInput.pressTab();
    });
    await arrow("down");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Setup").id });
  });

  test("right on a page row moves focus to the page, and left from the page back to the tree", async () => {
    const loaded = await docsProject({ pages: [{ name: "Long" }, { name: "Next" }] });
    const { app } = loaded;
    const { arrow } = await mountDocs(mount, loaded);
    await arrow("right");
    await arrow("down");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Long").id });
    await arrow("left");
    await arrow("down");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Next").id });
  });

  test("enter on a page in the wide layout moves focus to the page beside the tree", async () => {
    const body = Array.from({ length: 40 }, (_, n) => `line ${n + 1}`).join("\n\n");
    const loaded = await docsProject({ pages: [{ name: "Long", body }, { name: "Next" }] });
    const { app } = loaded;
    const { enter, arrow } = await mountDocs(mount, loaded, { height: 16 });
    await enter();
    const scrolled = await arrow("down");
    expect(scrolled).toContain("││ line 2 ");
    expect(scrolled).not.toContain("││ line 1 ");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Long").id });
    expect(screenKinds({ app })).toEqual(["docs"]);
  });

  test("enter on a folder closes and opens it", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { arrow, enter } = await mountDocs(mount, loaded);
    await arrow("up");
    await arrow("up");
    expect(selectedDoc(app)).toEqual({ kind: "folder", id: folderNamed(app, "Guides").id });
    expect(treeRows(await enter())).toEqual(["  ▢ Archive", "▸ ■ Guides", "  ≡ Top"]);
    expect(treeRows(await enter())).toHaveLength(6);
  });
});

describe("the layout", () => {
  for (const [width, tree] of [
    [80, 26],
    [120, 30],
    [160, 44],
  ] as const) {
    test(`at ${width} columns the tree is ${tree} cells wide`, async () => {
      const loaded = await docsProject(GUIDES);
      const { setup } = await mountDocs(mount, loaded, { width });
      const top = lineWith(setup.captureCharFrame(), "┌─Pages");
      expect(/┌─Pages─*┐/.exec(top)?.[0]).toHaveLength(tree);
    });
  }

  test("at 160 columns typical page names and thread counts fit without truncation", async () => {
    const loaded = await docsProject({
      pages: [{ name: "Notes for implementation", body: "Alpha beta." }],
    });
    const { setup } = await mountDocs(mount, loaded, { width: 160, height: 24 });
    const row = lineWith(setup.captureCharFrame(), "≡ Notes for implementation");
    expect(row).toContain("≡ Notes for implementation");
    expect(row).not.toContain("…");
  });

  test("at 120 columns long folder and page names wrap across two lines with hanging indent past their icon", async () => {
    const loaded = await docsProject({
      folders: ["Hacopa Engineering Architecture"],
      pages: [
        {
          name: "Production React internals",
          folder: "Hacopa Engineering Architecture",
          body: "Alpha.",
        },
        {
          name: "Performance & Stress Testing Guide for Teams",
          folder: "Hacopa Engineering Architecture",
          body: "Beta.",
        },
      ],
    });
    const { setup } = await mountDocs(mount, loaded, { width: 120, height: 24 });
    const all = lines(setup.captureCharFrame());
    const folderLine1 = all.findIndex((line) => line.includes("▢ Hacopa Engineering"));
    expect(folderLine1).toBeGreaterThan(0);
    expect(all[folderLine1 + 1]).toContain("Architecture");
    expect(all[folderLine1 + 1]?.indexOf("Architecture")).toBe(all[folderLine1]?.indexOf("Hacopa"));

    const prodLine1 = all.findIndex((line) => line.includes("≡ Production React"));
    expect(prodLine1).toBeGreaterThan(folderLine1);
    expect(all[prodLine1 + 1]).toContain("internals");
    expect(all[prodLine1 + 1]).not.toContain("…");
    expect(all[prodLine1 + 1]?.indexOf("internals")).toBe(all[prodLine1]?.indexOf("Production"));

    const perfLine1 = all.findIndex((line) => line.includes("≡ Performance &"));
    expect(perfLine1).toBeGreaterThan(folderLine1);
    expect(all[perfLine1 + 1]).toContain("…");
  });
});

describe("moving into a closed folder", () => {
  test("opens the folder, and the moved row stays selected", async () => {
    const loaded = await docsProject(GUIDES);
    const { app } = loaded;
    const { setup, press, arrow, enter } = await mountDocs(mount, loaded);
    const archive = folderNamed(app, "Archive");
    const top = { kind: "page" as const, id: pageNamed(app, "Top").id };
    await step(setup, () => app.actions.selectDoc(top));
    await step(setup, () => app.actions.setFolderOpen(archive.id, false));
    await press("m");
    await arrow("down");
    await enter();
    const moved = await until(setup, () => pageNamed(app, "Top").folder === "Archive");
    expect(app.getState().docsPage.closed.has(archive.id)).toBe(false);
    expect(selectedDoc(app)).toEqual(top);
    expect(cursorLine(moved)).toContain("≡ Top");

    const guides = folderNamed(app, "Guides");
    await step(setup, () => app.actions.selectDoc({ kind: "folder", id: guides.id }));
    await step(setup, () => app.actions.setFolderOpen(archive.id, false));
    await press("m");
    await arrow("down");
    await enter();
    const folder = await until(setup, () => folderNamed(app, "Archive/Guides").id === guides.id);
    expect(app.getState().docsPage.closed.has(archive.id)).toBe(false);
    expect(selectedDoc(app)).toEqual({ kind: "folder", id: guides.id });
    expect(cursorLine(folder)).toContain("▢ Guides");
  });
});
