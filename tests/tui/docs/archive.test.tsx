import { afterEach, describe, expect, test } from "bun:test";
import { act } from "react";
import { footerOf } from "../commands/harness.tsx";
import { until } from "../frame.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles } from "../state/helpers.ts";
import { runElsewhere } from "../tickets/helpers.tsx";
import { coloursOf, focusConfirm } from "../widgets/helpers.tsx";
import {
  cliDocs,
  docsProject,
  folderNamed,
  mountDocs,
  pageHints,
  pageNamed,
  selectedDoc,
  stateDocs,
  treeRows,
} from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const GUIDES = {
  folders: ["Guides/Deep"],
  pages: [
    { name: "Top", body: "The top page" },
    { name: "Setup", folder: "Guides", body: "How to set up" },
    { name: "Inner", folder: "Guides/Deep", body: "Deep inside" },
  ],
};

describe("archiving on the Docs page", () => {
  test("a archives the selected page: it leaves Live, and ] shows it under its folder in Archived", async () => {
    const loaded = await docsProject(GUIDES);
    const { app, setup, click, press, enter, pressEscape } = await mountDocs(mount, loaded, {
      width: 120,
    });
    const guidesColour = () => coloursOf(setup, "Guides")[0]?.fg;
    const liveColour = guidesColour();
    await click("Setup");
    const asked = await press("a");
    expect(asked).toContain('Archive page "Setup"?');
    expect(asked).toContain("It can then be read and deleted, and nothing");
    await pressEscape();
    expect(pageNamed(app, "Setup").archived).toBe(false);
    await press("a");
    await focusConfirm(setup);
    await enter();
    const live = await until(setup, () => pageNamed(app, "Setup").archived);
    expect(treeRows(live)).toEqual(["▾ ▢ Guides", "  ▾ ▢ Deep", "      ≡ Inner", "  ≡ Top"]);
    expect(app.getState().notice).toBe('page "Setup" archived');
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Top").id });
    expect(await cliDocs(loaded)).toEqual(stateDocs(app));

    const archived = await press("]");
    expect(app.getState().docsPage.view).toBe("archived");
    expect(treeRows(archived)).toEqual(["▾ ▢ Guides", "    ≡ Setup"]);
    expect(archived.split("\n")[0]).toMatch(/Live {3}Archived $/);
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Setup").id });
    expect(archived).toContain("Setup (archived)");
    // The live folder that holds it keeps its colour.
    expect(guidesColour()).toBe(liveColour);

    // Each view goes back to where its tree was.
    await press("[");
    expect(app.getState().docsPage.view).toBe("live");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Top").id });
    await press("]");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Setup").id });
  });

  test("a folder takes everything below it along, and ⇧a brings it all back", async () => {
    const loaded = await docsProject(GUIDES);
    const { app, setup, arrow, click, press, enter } = await mountDocs(mount, loaded, {
      width: 120,
    });
    const liveColour = coloursOf(setup, "Guides")[0]?.fg;
    await click("Guides");
    expect(await press("a")).toContain("The 1 folder and 2 pages in it are archived");
    await focusConfirm(setup);
    await enter();
    const live = await until(setup, () => folderNamed(app, "Guides").archived);
    expect(treeRows(live)).toEqual(["  ≡ Top"]);
    expect(app.getState().notice).toBe('folder "Guides" archived');

    expect(treeRows(await press("]"))).toEqual([
      "▾ ▢ Guides",
      "  ▾ ▢ Deep",
      "      ≡ Inner",
      "    ≡ Setup",
    ]);
    // An archived folder is muted.
    expect(coloursOf(setup, "Guides")[0]?.fg).not.toBe(liveColour);
    // A folder inside an archived folder comes back only with it.
    // The reader's text sits above the Deep row, so the row is reached by key from Inner.
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Inner").id });
    await arrow("up");
    expect(selectedDoc(app)).toEqual({ kind: "folder", id: folderNamed(app, "Guides/Deep").id });
    expect(pageHints(footerOf(setup.captureCharFrame()))).not.toContain("Unarchive");
    await press("a", { shift: true });
    expect(folderNamed(app, "Guides/Deep").archived).toBe(true);

    // A page inside one comes back alone, at the top level, selected in Live.
    await arrow("down");
    expect(pageHints(footerOf(setup.captureCharFrame()))).toContain("⇧a Unarchive");
    const alone = await press("a", { shift: true });
    expect(alone).toContain('Unarchive page "Inner"?');
    expect(alone).toContain("It moves to the top level");
    await focusConfirm(setup);
    await enter();
    const moved = await until(setup, () => !pageNamed(app, "Inner").archived);
    expect(app.getState().docsPage.view).toBe("live");
    expect(treeRows(moved)).toEqual(["  ≡ Inner", "  ≡ Top"]);
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "Inner").id });
    expect(pageNamed(app, "Inner").folder).toBeNull();
    expect(app.getState().notice).toBe('page "Inner" unarchived to the top level');
    expect(await cliDocs(loaded)).toEqual(stateDocs(app));

    await press("]");
    await click("Guides");
    expect(pageHints(footerOf(setup.captureCharFrame()))).toContain("⇧a Unarchive");
    const unasked = await press("a", { shift: true });
    expect(unasked).toContain('Unarchive folder "Guides"?');
    expect(unasked).toContain("The 1 folder and 1 page in it are unarchived");
    await focusConfirm(setup);
    await enter();
    const back = await until(setup, () => !folderNamed(app, "Guides").archived);
    expect(app.getState().docsPage.view).toBe("live");
    expect(selectedDoc(app)).toEqual({ kind: "folder", id: folderNamed(app, "Guides").id });
    expect(treeRows(back)).toEqual([
      "▾ ▢ Guides",
      "    ▢ Deep",
      "    ≡ Setup",
      "  ≡ Inner",
      "  ≡ Top",
    ]);
    expect(app.getState().project?.pages.every((page) => !page.archived)).toBe(true);
    expect(treeRows(await press("]"))).toEqual(["  Nothing archived"]);
  });

  test("a folder's dialog counts only what changes with it", async () => {
    const loaded = await docsProject(GUIDES);
    const { app, setup, click, press } = await mountDocs(mount, loaded, { width: 120 });
    await runElsewhere(loaded, ["page", "archive", String(pageNamed(app, "Setup").id)]);
    act(() => {
      void app.actions.refresh();
    });
    await until(setup, () => pageNamed(app, "Setup").archived);
    await click("Guides");
    expect(await press("a")).toContain("The 1 folder and 1 page in it are archived");
  });

  test("an archived page is read-only: no new, edit, rename, move or comment, but delete", async () => {
    const loaded = await docsProject(GUIDES);
    const { app, setup, click, press } = await mountDocs(mount, loaded, { width: 160 });
    await runElsewhere(loaded, ["page", "archive", String(1)]);
    await press("r", { ctrl: true });
    await until(setup, () => pageNamed(app, "Top").archived);
    await press("]");
    await click("Top");
    const hints = pageHints(footerOf(setup.captureCharFrame()));
    for (const hint of ["n New", "⇧n Folder", "e Edit", "r Rename", "m Move", "a Archive"]) {
      expect(hints).not.toContain(hint);
    }
    expect(hints).toContain("del Delete");
    expect(hints).toContain("⇧a Unarchive");
    await press("e");
    expect(app.getState().screens.at(-1)?.kind).toBe("docs");
  });

  test("a page opened as a target turns the view to the one that shows it", async () => {
    const loaded = await docsProject(GUIDES);
    const { app, setup } = await mountDocs(mount, loaded);
    await runElsewhere(loaded, ["page", "archive", String(1)]);
    act(() => {
      void app.actions.refresh();
    });
    await until(setup, () => pageNamed(app, "Top").archived);
    act(() => app.actions.showTarget({ kind: "page", name: "Top" }));
    await step(setup);
    expect(app.getState().docsPage).toMatchObject({
      view: "archived",
      selected: { kind: "page", id: pageNamed(app, "Top").id },
    });
  });

  test("the Inbox counter leaves out the threads of archived pages", async () => {
    const loaded = await docsProject(GUIDES);
    const { app, setup } = await mountDocs(mount, loaded, { width: 120 });
    for (const page of ["Top", "Guides/Setup"]) {
      await runElsewhere(loaded, [
        "comment",
        "create",
        page,
        "--quote",
        page === "Top" ? "The top page" : "How to set up",
        "--body",
        "Check",
      ]);
    }
    act(() => {
      void app.actions.refresh();
    });
    const before = await until(
      setup,
      () => Object.keys(app.getState().project?.openThreadCounts ?? {}).length === 2,
    );
    expect(before.split("\n")[0]).toContain("Inbox 2");
    const top = pageNamed(app, "Top").id;
    act(() => {
      void app.actions.setDocArchived({ kind: "page", id: top }, true);
    });
    const after = await until(setup, () => pageNamed(app, "Top").archived);
    expect(after.split("\n")[0]).toContain("Inbox 1");
  });

  test("an archived page keeps its threads through a refresh and a visit to the Inbox, which lists none of them", async () => {
    const loaded = await docsProject(GUIDES);
    const { app, setup, click, press } = await mountDocs(mount, loaded, { width: 120 });
    for (const [page, quote] of [
      ["Top", "The top page"],
      ["Guides/Setup", "How to set up"],
    ] as const) {
      await runElsewhere(loaded, ["comment", "create", page, "--quote", quote, "--body", "Check"]);
    }
    await runElsewhere(loaded, ["page", "archive", "1"]);
    act(() => {
      void app.actions.refresh();
    });
    await until(setup, () => pageNamed(app, "Top").archived);
    await press("]");
    await click("Top");
    const top = pageNamed(app, "Top").id;
    const threadsOfTop = () => app.getState().project?.pageThreads.get(top)?.length;
    await until(setup, () => threadsOfTop() === 1);

    act(() => {
      void app.actions.refresh();
    });
    await until(setup, () => app.getState().refreshChanges !== undefined);
    await step(setup);
    expect(threadsOfTop()).toBe(1);

    act(() => app.actions.showPage("inbox"));
    await until(setup, () => app.getState().project?.inboxThreads !== undefined);
    expect(app.getState().project?.inboxThreads?.map((thread) => thread.pageId)).toEqual([
      pageNamed(app, "Setup").id,
    ]);
    act(() => app.actions.showPage("docs"));
    await step(setup);
    expect(threadsOfTop()).toBe(1);
  });
});
