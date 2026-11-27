import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { PageRecord } from "../../../src/core/page.ts";
import { NOTHING_TO_SAVE } from "../../../src/tui/docs/page-editor.tsx";
import { footerOf } from "../commands/harness.tsx";
import { settle } from "../editing/fields.tsx";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, type LoadedApp } from "../state/helpers.ts";
import { cliJson, runElsewhere, until } from "../tickets/helpers.tsx";
import { focusConfirm, focusedButton, lineWith } from "../widgets/helpers.tsx";
import { type DocsSpec, docsProject, mountDocs, pageNamed } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const MAIN = join(import.meta.dir, "../../../src/main.ts");

const SETUP: DocsSpec = { pages: [{ name: "Setup", body: "Old" }] };

function topKind(loaded: LoadedApp): string | undefined {
  return loaded.app.getState().screens.at(-1)?.kind;
}

async function shown(loaded: LoadedApp, name: string): Promise<PageRecord> {
  return (await cliJson(loaded, ["page", "show", name])) as PageRecord;
}

/** Runs `hacopa page update <name> --body -` in a process of its own, the body on its stdin. */
async function updateElsewhere(loaded: LoadedApp, name: string, body: string): Promise<void> {
  const child = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "page",
      "update",
      name,
      "--body",
      "-",
      "--project",
      loaded.fixture.name,
    ],
    {
      env: { ...process.env, ...loaded.fixture.env },
      stdin: new Blob([body]),
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  if ((await child.exited) !== 0) {
    throw new Error(`the other process failed: ${await new Response(child.stderr).text()}`);
  }
}

/** The app over the Docs page with the keys an editor test uses. */
async function mountEditor(loaded: LoadedApp, options: { width?: number } = {}) {
  const mounted = await mountDocs(mount, loaded, options);
  const { setup } = mounted;
  const text = () => {
    const editor = setup.renderer.currentFocusedEditor as { plainText: string } | null;
    return editor?.plainText ?? "";
  };
  const save = () => mounted.press("s", { ctrl: true });
  const opened = () =>
    until(
      setup,
      () => topKind(loaded) === "doc-editor" && setup.renderer.currentFocusedEditor !== null,
    );
  /** Draws frames until the notice holds `part`. */
  const noticed = (part: string) =>
    until(setup, () => loaded.app.getState().notice?.includes(part) === true);
  return { ...mounted, text, save, opened, noticed };
}

/** The editor opened by `e` on the page the tree has selected. */
async function openEditor(loaded: LoadedApp, options: { width?: number } = {}) {
  const editor = await mountEditor(loaded, options);
  await editor.press("e");
  const frame = await editor.opened();
  return { ...editor, frame };
}

describe("opening the editor", () => {
  test("`e` on the selected page opens its body in the editor, over the Docs page", async () => {
    const loaded = await docsProject({
      pages: [
        { name: "Alpha", body: "First" },
        { name: "Setup", body: "Line one\nLine two" },
      ],
    });
    const editor = await mountEditor(loaded);
    await editor.arrow("down");
    await until(editor.setup, () => loaded.app.getState().project?.bodies.size === 1);
    await editor.press("e");
    const frame = await editor.opened();
    expect(loaded.app.getState().screens.map((screen) => screen.kind)).toEqual([
      "docs",
      "doc-editor",
    ]);
    expect(lineWith(frame, "Setup")).toBeDefined();
    expect(lineWith(frame, "Line one")).toContain("│ Line one");
    expect(editor.text()).toBe("Line one\nLine two");
    expect(footerOf(frame)).toBe("ctrl+s Save  esc Cancel  ctrl+c Copy  ctrl+x Cut  ctrl+v Paste");
    await editor.pressEscape();
    expect(topKind(loaded)).toBe("docs");
  });

  test("`e` on a page's own view, on a narrow page, opens the editor over the view", async () => {
    const loaded = await docsProject(SETUP);
    const editor = await mountEditor(loaded, { width: 60 });
    await editor.enter();
    expect(topKind(loaded)).toBe("doc");
    await editor.press("e");
    await editor.opened();
    expect(loaded.app.getState().screens.map((screen) => screen.kind)).toEqual([
      "docs",
      "doc",
      "doc-editor",
    ]);
    expect(editor.text()).toBe("Old");
    await editor.pressEscape();
    expect(topKind(loaded)).toBe("doc");
  });

  test("`e` on a folder does nothing", async () => {
    const loaded = await docsProject({ folders: ["Guides"] });
    const editor = await mountEditor(loaded);
    await editor.press("e");
    expect(topKind(loaded)).toBe("docs");
  });

  test("a page made in the tree opens in the editor, empty; `escape` with nothing typed leaves the empty page", async () => {
    const loaded = await docsProject(SETUP);
    const editor = await mountEditor(loaded);
    await editor.press("n");
    await editor.type("Notes");
    await editor.enter();
    const frame = await editor.opened();
    expect(lineWith(frame, "Notes")).toBeDefined();
    expect(editor.text()).toBe("");
    await editor.pressEscape();
    expect(topKind(loaded)).toBe("docs");
    expect((await shown(loaded, "Notes")).body).toBeNull();
  });

  test("a body holding escape sequences draws them as plain characters", async () => {
    const loaded = await docsProject({
      pages: [{ name: "Setup", body: "a\u001b]52;c;aGk=\u0007b \u001b[31mred" }],
    });
    const editor = await openEditor(loaded);
    expect(editor.frame).not.toContain("\u001b");
    expect(editor.frame).not.toContain("\u0007");
    expect(lineWith(editor.frame, "^[]52;c;aGk=^Gb ^[[31mred")).toBeDefined();
    expect(editor.text()).toBe("a\u001b]52;c;aGk=\u0007b \u001b[31mred");
  });
});

describe("typing and saving", () => {
  test("type and save: `hacopa page show` has the typed body, and the Docs page shows it at once", async () => {
    const loaded = await docsProject(SETUP);
    const editor = await openEditor(loaded);
    await editor.press("END");
    await editor.type(" and new");
    await editor.enter();
    await editor.type("Second line");
    await editor.save();
    await editor.noticed("saved");
    const page = await shown(loaded, "Setup");
    expect(page.body).toBe("Old and new\nSecond line");
    expect(loaded.app.getState().notice).toBe('page "Setup" saved; no problems');
    expect(loaded.app.getState().project?.bodies.get(page.id)).toEqual({
      etag: page.etag,
      body: page.body,
    });
    expect(loaded.app.getState().project?.pages[0]?.etag).toBe(page.etag);
    expect(topKind(loaded)).toBe("doc-editor");

    // The editor saves its next change against the new etag, and closes unasked.
    await editor.type("!");
    await editor.save();
    await until(editor.setup, () => loaded.app.getState().project?.pages[0]?.etag !== page.etag);
    expect((await shown(loaded, "Setup")).body).toBe("Old and new\nSecond line!");
    const frame = await editor.pressEscape();
    expect(topKind(loaded)).toBe("docs");
    expect(frame).toContain("Second line!");
  });

  test("typing `q`, `n`, `e`, `?` and `,` types the letters", async () => {
    const loaded = await docsProject({ pages: [{ name: "Setup" }] });
    const editor = await openEditor(loaded);
    await editor.type("qne?,");
    expect(editor.text()).toBe("qne?,");
    expect(editor.ran).toEqual([]);
    expect(loaded.app.getState().screens.map((screen) => screen.kind)).toEqual([
      "docs",
      "doc-editor",
    ]);
  });

  test("a multi-line paste keeps its newlines, from the clipboard and from the terminal", async () => {
    const loaded = await docsProject({ pages: [{ name: "Setup" }] });
    const editor = await openEditor(loaded);
    editor.clipboard.setHostText("one\ntwo\n");
    await editor.press("v", { ctrl: true });
    await settle(editor.setup);
    expect(editor.text()).toBe("one\ntwo\n");
    await step(editor.setup, () => editor.setup.mockInput.pasteBracketedText("three\nfour"));
    expect(editor.text()).toBe("one\ntwo\nthree\nfour");
    await editor.save();
    await editor.noticed("saved");
    expect((await shown(loaded, "Setup")).body).toBe("one\ntwo\nthree\nfour");
  });

  test("saving a body with an unclosed block says 1 problem and its line", async () => {
    const loaded = await docsProject({ pages: [{ name: "Setup" }] });
    const editor = await openEditor(loaded);
    for (const line of ["intro", "::: details x"]) {
      await editor.type(line);
      await editor.enter();
    }
    await editor.type("text");
    await editor.save();
    const frame = await editor.noticed("saved");
    const notice = 'page "Setup" saved; 1 problem, on line 2';
    expect(loaded.app.getState().notice).toBe(notice);
    expect(lineWith(frame, notice)).toBeDefined();
    expect((await shown(loaded, "Setup")).body).toBe("intro\n::: details x\ntext");
  });

  test("emptying a page and saving stores no body", async () => {
    const loaded = await docsProject(SETUP);
    const editor = await openEditor(loaded);
    await editor.press("END");
    for (let i = 0; i < "Old".length; i++) await editor.press("BACKSPACE");
    expect(editor.text()).toBe("");
    await editor.save();
    await editor.noticed("saved");
    expect((await shown(loaded, "Setup")).body).toBeNull();
    await editor.pressEscape();
    expect(topKind(loaded)).toBe("docs");
  });

  test("an unchanged save writes nothing", async () => {
    const loaded = await docsProject(SETUP);
    const before = await shown(loaded, "Setup");
    const editor = await openEditor(loaded);
    await editor.type("x");
    await editor.press("BACKSPACE");
    await editor.save();
    expect(loaded.app.getState().notice).toBe(NOTHING_TO_SAVE);
    expect(await shown(loaded, "Setup")).toEqual(before);
  });

  test("one save runs at a time: a second save before the first lands writes nothing", async () => {
    const loaded = await docsProject(SETUP);
    const editor = await openEditor(loaded);
    await editor.type("New ");
    await step(editor.setup, () => {
      editor.setup.mockInput.pressKey("s", { ctrl: true });
      editor.setup.mockInput.pressKey("s", { ctrl: true });
    });
    await editor.noticed("saved");
    // Service calls run in turn, so once a refresh has run any second save has too.
    await step(editor.setup, () => loaded.app.actions.refresh());
    await settle(editor.setup);
    expect(topKind(loaded)).toBe("doc-editor");
    expect((await shown(loaded, "Setup")).body).toBe("New Old");
  });

  test("a page deleted elsewhere: a refresh leaves the editor open, a save says so, and the editor keeps its text", async () => {
    const loaded = await docsProject(SETUP);
    const editor = await openEditor(loaded);
    await editor.type("Kept ");
    await runElsewhere(loaded, ["page", "delete", "Setup"]);
    await step(editor.setup, () => loaded.app.actions.refresh());
    expect(loaded.app.getState().project?.pages).toEqual([]);
    expect(topKind(loaded)).toBe("doc-editor");
    await editor.save();
    const frame = await editor.noticed("does not exist");
    expect(lineWith(frame, "does not exist")).toBeDefined();
    expect(topKind(loaded)).toBe("doc-editor");
    expect(editor.text()).toBe("Kept Old");
    expect(lineWith(frame, "Setup")).toBeDefined();
  });

  test("a refresh leaves the typed text alone", async () => {
    const loaded = await docsProject(SETUP);
    const editor = await openEditor(loaded);
    await editor.type("Mine ");
    await updateElsewhere(loaded, "Setup", "Theirs");
    await step(editor.setup, () => loaded.app.actions.refresh());
    expect(loaded.app.getState().project?.bodies.get(pageNamed(loaded.app, "Setup").id)?.body).toBe(
      "Theirs",
    );
    expect(editor.text()).toBe("Mine Old");
    expect(topKind(loaded)).toBe("doc-editor");
  });
});

/**
 * The editor on Setup with `Mine ` typed, saved after another process wrote `theirs` (`Theirs`
 * unless given) to the page, with the conflict dialog open. `prepare` runs before the app is mounted.
 */
async function conflicted(prepare: (loaded: LoadedApp) => void = () => {}, theirs = "Theirs") {
  const loaded = await docsProject(SETUP);
  prepare(loaded);
  const editor = await openEditor(loaded);
  await editor.type("Mine ");
  await updateElsewhere(loaded, "Setup", theirs);
  const stored = await shown(loaded, "Setup");
  await editor.save();
  const frame = await until(editor.setup, () => topKind(loaded) === "dialog");
  expect(frame).toContain("Page changed");
  expect(focusedButton(editor.setup)).toBe("[ Keep editing ]");
  return { loaded, editor, stored };
}

describe("a page changed elsewhere after the editor loaded it", () => {
  test('"Overwrite" stores the editor\'s text, and the editor stays open on it', async () => {
    const { loaded, editor } = await conflicted();
    await editor.arrow("left");
    await editor.arrow("left");
    expect(focusedButton(editor.setup)).toBe("[ Overwrite ]");
    await editor.enter();
    await editor.noticed("saved");
    const page = await shown(loaded, "Setup");
    expect(page.body).toBe("Mine Old");
    expect(loaded.app.getState().project?.bodies.get(page.id)?.etag).toBe(page.etag);
    expect(topKind(loaded)).toBe("doc-editor");
    expect(editor.text()).toBe("Mine Old");
    await editor.pressEscape();
    expect(topKind(loaded)).toBe("docs");
  });

  test('"Reload" puts the page\'s text in the editor and writes nothing', async () => {
    const { loaded, editor, stored } = await conflicted();
    await editor.arrow("left");
    expect(focusedButton(editor.setup)).toBe("[ Reload ]");
    await editor.enter();
    await until(editor.setup, () => topKind(loaded) === "doc-editor" && editor.text() === "Theirs");
    expect(await shown(loaded, "Setup")).toEqual(stored);
    expect(loaded.app.getState().notice).toBe('page "Setup" reloaded; your changes were dropped');
    await editor.type("New ");
    await editor.save();
    await editor.noticed("saved");
    expect((await shown(loaded, "Setup")).body).toBe("New Theirs");
  });

  test('"Keep editing" writes nothing and goes back to the editor as it was', async () => {
    const { loaded, editor, stored } = await conflicted();
    await editor.enter();
    await until(editor.setup, () => topKind(loaded) === "doc-editor");
    expect(editor.text()).toBe("Mine Old");
    expect(await shown(loaded, "Setup")).toEqual(stored);
    await editor.type("more ");
    expect(editor.text()).toBe("Mine more Old");

    // The editor still saves against the etag it loaded.
    await editor.save();
    const frame = await until(editor.setup, () => topKind(loaded) === "dialog");
    expect(frame).toContain("Page changed");
    expect(await shown(loaded, "Setup")).toEqual(stored);
  });

  test('"Overwrite" that meets a second conflict, then "Keep editing": the text is still unsaved', async () => {
    let again = true;
    // The overwrite reads the editor's own text from the page, then another write lands before its
    // save does.
    const { loaded, editor } = await conflicted((loaded) => {
      const read = loaded.app.actions.readPage;
      loaded.app.actions.readPage = async (id) => {
        const page = await read(id);
        if (again) await updateElsewhere(loaded, "Setup", "Again");
        again = false;
        return page;
      };
    }, "Mine Old");
    await editor.arrow("left");
    await editor.arrow("left");
    expect(focusedButton(editor.setup)).toBe("[ Overwrite ]");
    await editor.enter();
    await until(editor.setup, () => !again && topKind(loaded) === "dialog");
    expect(focusedButton(editor.setup)).toBe("[ Keep editing ]");
    await editor.enter();
    await until(editor.setup, () => topKind(loaded) === "doc-editor");
    expect((await shown(loaded, "Setup")).body).toBe("Again");
    expect(editor.text()).toBe("Mine Old");

    await editor.save();
    expect(loaded.app.getState().notice).not.toBe(NOTHING_TO_SAVE);
    const asked = await until(editor.setup, () => topKind(loaded) === "dialog");
    expect(asked).toContain("Page changed");
    await editor.enter();
    await until(editor.setup, () => topKind(loaded) === "doc-editor");
    const frame = await editor.pressEscape();
    expect(topKind(loaded)).toBe("dialog");
    expect(frame).toContain("Discard the changes?");
  });

  test.each(["Reload", "Overwrite"])(
    'a page deleted while the dialog is open: "%s" says so, the lists drop it, and the editor keeps its text',
    async (choice) => {
      const { loaded, editor } = await conflicted();
      await runElsewhere(loaded, ["page", "delete", "Setup"]);
      await editor.arrow("left");
      if (choice === "Overwrite") await editor.arrow("left");
      expect(focusedButton(editor.setup)).toBe(`[ ${choice} ]`);
      await editor.enter();
      const frame = await editor.noticed("does not exist");
      expect(lineWith(frame, "does not exist")).toBeDefined();
      expect(loaded.app.getState().project?.pages).toEqual([]);
      expect(topKind(loaded)).toBe("doc-editor");
      expect(editor.text()).toBe("Mine Old");
    },
  );

  test('a page deleted while the dialog is open: "Reload" closes its view under the editor', async () => {
    const loaded = await docsProject(SETUP);
    const editor = await mountEditor(loaded, { width: 60 });
    await editor.enter();
    await editor.press("e");
    await editor.opened();
    await editor.type("Mine ");
    await updateElsewhere(loaded, "Setup", "Theirs");
    await editor.save();
    await until(editor.setup, () => topKind(loaded) === "dialog");
    await runElsewhere(loaded, ["page", "delete", "Setup"]);
    await editor.arrow("left");
    await editor.enter();
    await editor.noticed("does not exist");
    expect(loaded.app.getState().screens.map((screen) => screen.kind)).toEqual([
      "docs",
      "doc-editor",
    ]);
    expect(editor.text()).toBe("Mine Old");
  });

  test('`escape` right after "Reload" closes the editor without asking', async () => {
    const { loaded, editor } = await conflicted();
    await editor.arrow("left");
    await editor.enter();
    await until(editor.setup, () => editor.text() === "Theirs");
    await editor.pressEscape();
    expect(topKind(loaded)).toBe("docs");
  });
});

describe("escape", () => {
  test("on an unchanged editor it closes", async () => {
    const loaded = await docsProject(SETUP);
    const editor = await openEditor(loaded);
    await editor.type("x");
    await editor.press("BACKSPACE");
    await editor.pressEscape();
    expect(topKind(loaded)).toBe("docs");
  });

  test("on a changed editor it asks; keep editing goes back to the text, discard closes", async () => {
    const loaded = await docsProject(SETUP);
    const before = await shown(loaded, "Setup");
    const editor = await openEditor(loaded);
    await editor.type("Draft ");
    const frame = await editor.pressEscape();
    expect(topKind(loaded)).toBe("dialog");
    expect(frame).toContain("Discard the changes?");
    expect(focusedButton(editor.setup)).toBe("[ Keep editing ]");
    await editor.enter();
    expect(topKind(loaded)).toBe("doc-editor");
    await editor.type("more ");
    expect(editor.text()).toBe("Draft more Old");

    await editor.pressEscape();
    expect(await focusConfirm(editor.setup, "Keep editing")).toBe("[ Discard ]");
    await editor.enter();
    expect(topKind(loaded)).toBe("docs");
    expect(await shown(loaded, "Setup")).toEqual(before);
  });
});
