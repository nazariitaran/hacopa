import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import type { PageThread } from "../../../src/core/comment.ts";
import { localDateTime } from "../../../src/core/local-time.ts";
import { matchQuote } from "../../../src/core/markdown/anchors.ts";
import { parsePage, segmentsOf } from "../../../src/core/markdown/segments.ts";
import {
  createPageThread,
  replyToPageThread,
  resolvePageThread,
} from "../../../src/service/comments.ts";
import { writePageBody } from "../../../src/service/pages.ts";
import { setUserSetting } from "../../../src/service/user-settings.ts";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import { SCHEMA_VERSION } from "../../../src/store/sqlite/database.ts";
import { RESTART_NOTICE } from "../../../src/tui/state/app-state.ts";
import { ALL_COMMANDS, run as runCli } from "../../cli/harness.ts";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { closeHandles, type LoadedApp } from "../state/helpers.ts";
import { cliJson, until } from "../tickets/helpers.tsx";
import {
  cellColours,
  columnOf,
  focusConfirm,
  lines,
  lineWith,
  rowOf,
  strayColours,
} from "../widgets/helpers.tsx";
import { docsProject, mountDocs, pageNamed } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

function anchorFor(body: string, quote: string) {
  const match = matchQuote(segmentsOf(parsePage(body)), quote);
  if (match.kind !== "matched") throw new Error(`quote not matched: ${quote} (${match.kind})`);
  return match.occurrence.anchor;
}

function cellOf(setup: Mounted, text: string) {
  const frame = setup.captureCharFrame();
  const row = rowOf(frame, text);
  return cellColours(setup.captureSpans(), row)[columnOf(lines(frame)[row] ?? "", text)];
}

async function cliComment(loaded: LoadedApp, args: readonly string[], stdin?: string) {
  return runCli(["comment", ...args, "--project", loaded.fixture.name, "--json"], {
    home: loaded.fixture.env.HACOPA_HOME,
    commands: ALL_COMMANDS,
    ...(stdin === undefined ? {} : { stdin }),
  });
}

describe("page thread panel and Docs tree open-thread counts", () => {
  test("creates a new thread from keyboard caret (v -> c -> type -> ctrl+s), refuses empty body, and prevents duplicate submit", async () => {
    const body = "Alpha beta gamma paragraph.";
    const loaded = await docsProject({ pages: [{ name: "Spec", body }] });
    setUserSetting(loaded.fixture.env, "name", "Ada");
    expect(await loaded.app.actions.refresh()).toBe(true);

    const { setup, tab, press, type, pressEscape } = await mountDocs(mount, loaded, {
      width: 120,
      height: 30,
    });
    const pageId = pageNamed(loaded.app, "Spec").id;

    // Focus the reader, enter keyboard select mode, and open new-thread composer on first word ("Alpha")
    await tab();
    await press("v");
    let frame = await press("c");
    expect(frame).toContain("New thread");
    expect(frame).toContain('"Alpha"');
    expect(frame).toContain("New comment");

    // Empty body is refused with a notice
    frame = await step(setup, () => setup.mockInput.pressKey("s", { ctrl: true }));
    expect(loaded.app.getState().notice).toContain("cannot be empty");
    expect(loaded.app.getState().noticeKind).toBe("error");
    expect(frame).toContain("New thread");

    // Letters including command keys (r, x, ], [, q, e) type cleanly into composer
    await type("Check rx][qe ok");
    await step(setup, () => {
      setup.mockInput.pressKey("s", { ctrl: true });
      setup.mockInput.pressKey("s", { ctrl: true });
    });
    await until(
      setup,
      () => (loaded.app.getState().project?.pageThreads.get(pageId)?.length ?? 0) === 1,
    );
    frame = await step(setup);
    expect(loaded.app.getState().project?.pageThreads.get(pageId)).toHaveLength(1);

    expect(frame).toContain("Thread 1/1");
    expect(frame).toContain("Open");
    expect(frame).toContain('"Alpha"');
    expect(frame).toContain("Ada");
    expect(frame).toContain("Check rx][qe ok");
    expect(lineWith(frame, "≡ Spec")).toContain("1 thread");
    // Thread pane has side padding inside its left border.
    expect(lineWith(frame, "Open")).toContain("│ Open ");

    // Highlight is drawn in commentActive colour for the active thread
    const colours = loaded.app.getState().theme.colours;
    expect(cellOf(setup, "Alpha beta")?.bg).toBe(colours.commentActive);

    // Escape closes active thread, leaving highlight in commentHighlight
    await pressEscape();
    expect(setup.captureCharFrame()).not.toContain("Thread 1/1");
    expect(cellOf(setup, "Alpha beta")?.bg).toBe(colours.commentHighlight);

    // CLI agrees
    const fromCli = (await cliJson(loaded, ["comment", "list", "--page", "Spec"])) as PageThread[];
    expect(fromCli).toHaveLength(1);
    expect(fromCli[0]?.comments[0]?.author).toBe("Ada");
    expect(fromCli[0]?.comments[0]?.body).toBe("Check rx][qe ok");
  });

  test("replies to a thread (r -> type -> ctrl+s), renders markdown, sanitizes escapes, and shows Anonymous when author is null", async () => {
    const body = "Important sentence to review.";
    const loaded = await docsProject({ pages: [{ name: "Notes", body }] });
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing handle");
    const pageId = pageNamed(loaded.app, "Notes").id;
    const thread = await createPageThread(
      handle,
      pageId,
      [anchorFor(body, "Important")],
      "**Bold** and `code`\n\n- bullet one",
      null,
    );
    await replyToPageThread(
      handle,
      thread.id,
      "\x1b[31mred\x1b[0m and \x1b]52;c;aGk=\x07safe",
      "Ben",
    );
    expect(await loaded.app.actions.refresh()).toBe(true);

    const { setup, tab, press, type } = await mountDocs(mount, loaded, {
      width: 120,
      height: 32,
    });

    await tab();
    let frame = await press("]");
    expect(frame).toContain("Thread 1/1");
    expect(frame).toContain("Anonymous");
    const firstComment = thread.comments[0];
    if (firstComment === undefined) throw new Error("missing opening comment");
    expect(frame).toContain(localDateTime(firstComment.created));
    expect(frame).toContain("Bold and code");
    expect(frame).not.toContain("**Bold**");
    expect(frame).toContain("bullet one");
    expect(frame).toContain("Ben");
    expect(frame).toContain("red and safe");
    expect(frame).not.toContain("[31m");
    expect(frame).not.toContain("52;c");
    expect(frame).not.toContain("\x1b");
    expect(strayColours(setup.captureSpans(), loaded.app.getState().theme)).toEqual([]);

    // Open reply composer with r, refuse empty, then submit a reply
    frame = await press("r");
    expect(frame).toContain("Reply");
    await step(setup, () => setup.mockInput.pressKey("s", { ctrl: true }));
    expect(loaded.app.getState().notice).toContain("cannot be empty");

    await type("Looks good");
    await step(setup, () => setup.mockInput.pressKey("s", { ctrl: true }));
    frame = await until(
      setup,
      () =>
        (loaded.app.getState().project?.pageThreads.get(pageId)?.[0]?.comments.length ?? 0) === 3,
    );
    expect(frame).toContain("Looks good");
  });

  test("resolves and reopens a thread with x, updating highlights and Docs tree counts", async () => {
    const body = "Target phrase here.";
    const loaded = await docsProject({ pages: [{ name: "Guide", body }] });
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing handle");
    const pageId = pageNamed(loaded.app, "Guide").id;
    await createPageThread(handle, pageId, [anchorFor(body, "Target")], "Check this", "Ada");
    expect(await loaded.app.actions.refresh()).toBe(true);

    const { setup, tab, press } = await mountDocs(mount, loaded, { width: 120, height: 28 });
    const colours = loaded.app.getState().theme.colours;

    expect(lineWith(setup.captureCharFrame(), "≡ Guide")).toContain("1 thread");
    await tab();
    await press("]");
    expect(setup.captureCharFrame()).toContain("Open");
    expect(cellOf(setup, "Target phrase")?.bg).toBe(colours.commentActive);

    // Resolve with x
    await press("x");
    let frame = await until(
      setup,
      () => loaded.app.getState().project?.pageThreads.get(pageId)?.[0]?.resolved === true,
    );
    expect(frame).toContain("Resolved");
    expect(lineWith(frame, "≡ Guide")).not.toContain("1 thread");
    // Resolved thread highlight is removed from the reader
    expect(cellOf(setup, "Target phrase")?.bg).not.toBe(colours.commentActive);
    expect(cellOf(setup, "Target phrase")?.bg).not.toBe(colours.commentHighlight);

    // Reopen with x
    await press("x");
    frame = await until(
      setup,
      () => loaded.app.getState().project?.pageThreads.get(pageId)?.[0]?.resolved === false,
    );
    expect(frame).toContain("Open");
    expect(lineWith(frame, "≡ Guide")).toContain("1 thread");
    expect(cellOf(setup, "Target phrase")?.bg).toBe(colours.commentActive);
  });

  test("deletes a thread with confirmation dialog (cancel keeps it, confirm deletes it)", async () => {
    const body = "Delete me quote.";
    const loaded = await docsProject({ pages: [{ name: "Clean", body }] });
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing handle");
    const pageId = pageNamed(loaded.app, "Clean").id;
    await createPageThread(handle, pageId, [anchorFor(body, "Delete me")], "Remove this", "Ada");
    expect(await loaded.app.actions.refresh()).toBe(true);

    const { setup, tab, press, pressEscape, enter } = await mountDocs(mount, loaded, {
      width: 120,
      height: 28,
    });

    await tab();
    await press("]");
    expect(setup.captureCharFrame()).toContain("Thread 1/1");

    // Cancel deletion
    let frame = await press("BACKSPACE");
    expect(loaded.app.getState().screens.at(-1)?.kind).toBe("dialog");
    expect(frame).toContain("Delete thread");
    expect(frame).toContain("Delete this comment thread?");
    await pressEscape();
    expect(loaded.app.getState().project?.pageThreads.get(pageId)).toHaveLength(1);

    // Confirm deletion
    await press("DELETE");
    expect(loaded.app.getState().screens.at(-1)?.kind).toBe("dialog");
    await focusConfirm(setup);
    await enter();
    frame = await until(
      setup,
      () => (loaded.app.getState().project?.pageThreads.get(pageId)?.length ?? -1) === 0,
    );
    expect(frame).not.toContain("Thread 1/1");
    expect(lineWith(frame, "Clean")).not.toContain("1 thread");

    const fromCli = (await cliJson(loaded, [
      "comment",
      "list",
      "--page",
      "Clean",
      "--status",
      "all",
    ])) as PageThread[];
    expect(fromCli).toEqual([]);
  });

  test("] and [ walk threads in page order with detached threads last, and reveal inside closed expander", async () => {
    const initialBody = [
      "First paragraph text.",
      "",
      "Vanishing quote here.",
      "",
      "::: details Hidden section",
      "Inside closed details.",
      ":::",
    ].join("\n");
    const loaded = await docsProject({ pages: [{ name: "Order", body: initialBody }] });
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing handle");
    const pageId = pageNamed(loaded.app, "Order").id;

    // Create in reverse order: hidden (later), vanishing (will detach), first (earliest)
    await createPageThread(
      handle,
      pageId,
      [anchorFor(initialBody, "Inside closed")],
      "Third in page",
      "Ada",
    );
    await createPageThread(
      handle,
      pageId,
      [anchorFor(initialBody, "Vanishing quote")],
      "Detached note",
      "Ben",
    );
    await createPageThread(
      handle,
      pageId,
      [anchorFor(initialBody, "First paragraph")],
      "First in page",
      "Cal",
    );

    // Edit page to remove "Vanishing quote here." so its thread becomes detached
    const updatedBody = [
      "First paragraph text.",
      "",
      "::: details Hidden section",
      "Inside closed details.",
      ":::",
    ].join("\n");
    await writePageBody(handle, pageId, updatedBody);
    expect(await loaded.app.actions.refresh()).toBe(true);

    const { setup, tab, press } = await mountDocs(mount, loaded, { width: 120, height: 30 });
    await tab();

    // Closed expander text is hidden initially
    expect(setup.captureCharFrame()).not.toContain("Inside closed details.");

    // 1st ]: First in page
    let frame = await press("]");
    expect(frame).toContain("Thread 1/3");
    expect(frame).toContain("First in page");
    expect(frame).not.toContain("Text removed");

    // 2nd ]: Inside closed details -> expander opens automatically!
    frame = await press("]");
    expect(frame).toContain("Thread 2/3");
    expect(frame).toContain("Third in page");
    expect(frame).toContain("Inside closed details.");

    // 3rd ]: the detached thread is last, its status apart from the Text removed badge, with its quote
    frame = await press("]");
    expect(frame).toContain("Thread 3/3");
    expect(lineWith(frame, "Text removed")).toContain("Open · Text removed");
    expect(frame).not.toContain("Open Text removed");
    expect(frame).toContain('"Vanishing quote"');
    expect(frame).toContain("Detached note");

    // [ walks backwards to Thread 2/3
    frame = await press("[");
    expect(frame).toContain("Thread 2/3");
    expect(frame).toContain("Third in page");
  });

  test("wide layout places thread panel beside the reader; narrow layout stacks it below", async () => {
    const body = "Responsive layout test paragraph.";
    const loaded = await docsProject({ pages: [{ name: "Layout", body }] });
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing handle");
    const pageId = pageNamed(loaded.app, "Layout").id;
    await createPageThread(
      handle,
      pageId,
      [anchorFor(body, "Responsive")],
      "Side or bottom",
      "Ada",
    );
    expect(await loaded.app.actions.refresh()).toBe(true);

    // Wide DocsPage (120 cols -> 90 cols for PageView >= 80): side by side
    const wide = await mountDocs(mount, loaded, { width: 120, height: 28 });
    await wide.tab();
    const wideFrame = await wide.press("]");
    const wideReaderRow = rowOf(wideFrame, "Responsive layout test");
    const widePanelRow = rowOf(wideFrame, "Side or bottom");
    const wideReaderCol = columnOf(lines(wideFrame)[wideReaderRow] ?? "", "Responsive");
    const widePanelCol = columnOf(lines(wideFrame)[widePanelRow] ?? "", "Side or bottom");
    expect(widePanelCol).toBeGreaterThan(wideReaderCol + 20);

    // Narrow DocsPage (80 cols -> 54 cols for PageView < 80): stacked below
    await step(wide.setup, () => wide.setup.renderer.resize(80, 28));
    const narrowFrame = await step(wide.setup);
    const narrowReaderRow = rowOf(narrowFrame, "Responsive layout");
    const narrowPanelRow = rowOf(narrowFrame, "Side or bottom");
    expect(narrowPanelRow).toBeGreaterThan(narrowReaderRow + 3);
  });

  test("layered escape: composer -> active thread -> reader -> tree (Docs) or pop (DocScreen)", async () => {
    const body = "Escape layers test body.";
    const loaded = await docsProject({ pages: [{ name: "Layers", body }] });
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing handle");
    const pageId = pageNamed(loaded.app, "Layers").id;
    const thread = await createPageThread(
      handle,
      pageId,
      [anchorFor(body, "Escape layers")],
      "Initial note",
      "Ada",
    );
    expect(await loaded.app.actions.refresh()).toBe(true);

    // Part 1: DocsPage layered escape
    const docs = await mountDocs(mount, loaded, { width: 120, height: 28 });

    await docs.tab();
    await docs.press("]");
    await docs.press("r");
    expect(docs.setup.captureCharFrame()).toContain("Write a comment…");

    // 1. Escape closes reply composer, keeping active thread open
    let frame = await docs.pressEscape();
    expect(frame).not.toContain("Write a comment…");
    expect(frame).toContain("Thread 1/1");

    // 2. Escape closes active thread, keeping reader focused (v Select still in footer)
    frame = await docs.pressEscape();
    expect(frame).not.toContain("Thread 1/1");
    expect(frame).toContain("v Select");

    // 3. Escape returns focus from reader to tree (v Select gone from footer)
    frame = await docs.pressEscape();
    expect(frame).not.toContain("v Select");

    // Part 2: DocScreen with pushDoc(pageId, { threadId })
    await step(docs.setup, () => loaded.app.actions.pushDoc(pageId, { threadId: thread.id }));
    frame = await until(docs.setup, () => docs.setup.captureCharFrame().includes("Thread 1/1"));
    expect(loaded.app.getState().screens.map((s) => s.kind)).toEqual(["docs", "doc"]);

    // Open reply composer on DocScreen
    await docs.press("r");
    expect(docs.setup.captureCharFrame()).toContain("Write a comment…");

    // 1. Escape closes composer, does NOT close thread or pop DocScreen
    frame = await docs.pressEscape();
    expect(frame).not.toContain("Write a comment…");
    expect(frame).toContain("Thread 1/1");
    expect(loaded.app.getState().screens.map((s) => s.kind)).toEqual(["docs", "doc"]);

    // 2. Escape closes active thread, does NOT pop DocScreen
    frame = await docs.pressEscape();
    expect(frame).not.toContain("Thread 1/1");
    expect(loaded.app.getState().screens.map((s) => s.kind)).toEqual(["docs", "doc"]);

    // 3. Escape pops DocScreen back to DocsPage
    await docs.pressEscape();
    expect(loaded.app.getState().screens.map((s) => s.kind)).toEqual(["docs"]);
  });

  test("Docs tree shows page open-thread counts, closed folder recursive sums, and hides counts on open folders", async () => {
    const loaded = await docsProject({
      folders: ["Guides", "Guides/Deep"],
      pages: [
        { name: "Top", body: "Top text." },
        { name: "Intro", folder: "Guides", body: "Intro text." },
        { name: "Nested", folder: "Guides/Deep", body: "Nested text." },
      ],
    });
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing handle");

    const topId = pageNamed(loaded.app, "Top").id;
    const introId = pageNamed(loaded.app, "Intro").id;
    const nestedId = pageNamed(loaded.app, "Nested").id;

    // 1 open + 1 resolved on Intro; 2 open on Nested; 0 on Top
    await createPageThread(handle, introId, [anchorFor("Intro text.", "Intro")], "Open 1", "Ada");
    const resolved = await createPageThread(
      handle,
      introId,
      [anchorFor("Intro text.", "text")],
      "Resolved 1",
      "Ada",
    );
    await resolvePageThread(handle, resolved.id);
    await createPageThread(
      handle,
      nestedId,
      [anchorFor("Nested text.", "Nested")],
      "Open A",
      "Ada",
    );
    await createPageThread(handle, nestedId, [anchorFor("Nested text.", "text")], "Open B", "Ada");
    expect(await loaded.app.actions.refresh()).toBe(true);

    const { setup, arrow } = await mountDocs(mount, loaded, { width: 100, height: 24 });
    let frame = setup.captureCharFrame();

    // Open folders hide their count; pages show theirs; Top (0) shows none
    const icons = loaded.app.getState().icons;
    expect(lineWith(frame, `${icons.folderOpen} Guides`)).not.toContain("3 threads");
    expect(lineWith(frame, `${icons.folderOpen} Deep`)).not.toContain("2 threads");
    expect(lineWith(frame, `${icons.page} Intro`)).toContain("1 thread");
    expect(lineWith(frame, `${icons.page} Nested`)).toContain("2 threads");
    expect(lineWith(frame, `${icons.page} Top`)).not.toContain("thread");
    expect(topId).toBeGreaterThan(0);

    // Close Deep -> shows 2 threads; Guides still open so no count on Guides
    const deepFolder = loaded.app.getState().project?.folders.find((f) => f.name === "Deep");
    const guidesFolder = loaded.app.getState().project?.folders.find((f) => f.name === "Guides");
    if (deepFolder === undefined || guidesFolder === undefined) throw new Error("missing folders");

    await step(setup, () => loaded.app.actions.setFolderOpen(deepFolder.id, false));
    frame = setup.captureCharFrame();
    expect(lineWith(frame, `${icons.folder} Deep`)).toContain("2 threads");
    expect(lineWith(frame, `${icons.folderOpen} Guides`)).not.toContain("3 threads");

    // Close Guides -> shows recursive sum 3 threads
    await step(setup, () => loaded.app.actions.setFolderOpen(guidesFolder.id, false));
    frame = setup.captureCharFrame();
    expect(lineWith(frame, `${icons.folder} Guides`)).toContain("3 threads");

    // Reopen Guides via arrow right -> Guides hides count again
    await arrow("right");
    frame = setup.captureCharFrame();
    expect(lineWith(frame, `${icons.folderOpen} Guides`)).not.toContain("3 threads");
  });

  test("ctrl+r refresh picks up threads, replies, and resolves made outside via CLI, and respects read-only mode", async () => {
    const body = "Sync check sentence.";
    const loaded = await docsProject({ pages: [{ name: "Sync", body }] });
    const pageId = pageNamed(loaded.app, "Sync").id;

    const { setup, tab, press, refresh } = await mountDocs(mount, loaded, {
      width: 120,
      height: 28,
    });
    expect(lineWith(setup.captureCharFrame(), "≡ Sync")).not.toContain("thread");

    // Create thread outside via CLI
    const createdRes = await cliComment(
      loaded,
      ["create", "Sync", "--quote", "Sync check", "--body", "-", "--author", "CLIUser"],
      "Outside comment",
    );
    expect(createdRes.exitCode).toBe(0);
    const created = JSON.parse(createdRes.stdout) as PageThread;

    // Refresh picks up thread and tree count
    let frame = await refresh();
    expect(lineWith(frame, "≡ Sync")).toContain("1 thread");
    await tab();
    frame = await press("]");
    expect(frame).toContain("CLIUser");
    expect(frame).toContain("Outside comment");

    // Reply and resolve outside via CLI, then refresh
    const replyRes = await cliComment(
      loaded,
      ["reply", String(created.id), "--body", "-", "--author", "Reviewer"],
      "Outside reply",
    );
    expect(replyRes.exitCode).toBe(0);
    const resolveRes = await cliComment(loaded, ["resolve", String(created.id)]);
    expect(resolveRes.exitCode).toBe(0);

    frame = await refresh();
    expect(frame).toContain("Reviewer");
    expect(frame).toContain("Outside reply");
    expect(frame).toContain("Resolved");
    expect(lineWith(frame, "≡ Sync")).not.toContain("1 thread");

    // Newer schema version puts state in read-only mode and refuses thread writes
    const db = new Database(projectDatabasePath(loaded.fixture.id, loaded.fixture.env));
    try {
      db.run(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    } finally {
      db.close();
    }
    expect(
      await loaded.app.actions.createPageThread(pageId, [anchorFor(body, "sentence")], "Blocked"),
    ).toBeUndefined();
    expect(loaded.app.getState().readOnly).toBe(true);
    expect(loaded.app.getState().notice).toBe(RESTART_NOTICE);
    expect(await loaded.app.actions.reopenPageThread(created.id)).toBeUndefined();
  });

  test("tab and shift+tab move focus between the reader and the panel, on Docs and on a doc screen", async () => {
    const body = "Focus walk sentence.";
    const loaded = await docsProject({ pages: [{ name: "Walk", body }] });
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing handle");
    const pageId = pageNamed(loaded.app, "Walk").id;
    const thread = await createPageThread(
      handle,
      pageId,
      [anchorFor(body, "Focus walk")],
      "Walk note",
      "Ada",
    );
    expect(await loaded.app.actions.refresh()).toBe(true);

    const docs = await mountDocs(mount, loaded, { width: 120, height: 28 });
    const colours = loaded.app.getState().theme.colours;
    const panelFocused = () => cellOf(docs.setup, "Thread 1/1")?.fg === colours.focus;

    await docs.tab();
    let frame = await docs.press("]");
    expect(frame).toContain("v Select");
    expect(panelFocused()).toBe(false);

    await docs.tab();
    expect(panelFocused()).toBe(true);
    expect(docs.setup.captureCharFrame()).not.toContain("v Select");

    // Past the panel, tab goes on to the tree, and from there back to the reader.
    frame = await docs.tab();
    expect(panelFocused()).toBe(false);
    expect(frame).not.toContain("v Select");
    expect(frame).toContain("Thread 1/1");
    expect(await docs.tab()).toContain("v Select");
    await docs.tab();
    expect(panelFocused()).toBe(true);

    await step(docs.setup, () => docs.setup.mockInput.pressTab({ shift: true }));
    expect(panelFocused()).toBe(false);
    expect(docs.setup.captureCharFrame()).toContain("v Select");

    // Before the reader, shift+tab goes on to the tree, and from there to the panel.
    frame = await step(docs.setup, () => docs.setup.mockInput.pressTab({ shift: true }));
    expect(frame).not.toContain("v Select");
    expect(frame).toContain("Thread 1/1");
    expect(panelFocused()).toBe(false);
    await step(docs.setup, () => docs.setup.mockInput.pressTab({ shift: true }));
    expect(panelFocused()).toBe(true);

    // On a doc screen the page is the only part, so both keys wrap between reader and panel.
    await step(docs.setup, () => loaded.app.actions.pushDoc(pageId, { threadId: thread.id }));
    await until(docs.setup, () => docs.setup.captureCharFrame().includes("Thread 1/1"));
    expect(panelFocused()).toBe(false);
    await docs.tab();
    expect(panelFocused()).toBe(true);
    await docs.tab();
    expect(panelFocused()).toBe(false);
    await step(docs.setup, () => docs.setup.mockInput.pressTab({ shift: true }));
    expect(panelFocused()).toBe(true);
    await step(docs.setup, () => docs.setup.mockInput.pressTab({ shift: true }));
    expect(panelFocused()).toBe(false);
    expect(loaded.app.getState().screens.map((s) => s.kind)).toEqual(["docs", "doc"]);
  });

  test("the panel scrolls a long thread by row keys and the wheel, and a new reply lands in view", async () => {
    const body = "Long thread anchor.";
    const loaded = await docsProject({ pages: [{ name: "Long", body }] });
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing handle");
    const pageId = pageNamed(loaded.app, "Long").id;
    const thread = await createPageThread(
      handle,
      pageId,
      [anchorFor(body, "Long thread")],
      "Opening note",
      "Ada",
    );
    for (let n = 1; n <= 15; n++) {
      await replyToPageThread(handle, thread.id, `Reply number ${n}`, "Ben");
    }
    expect(await loaded.app.actions.refresh()).toBe(true);

    const { setup, tab, press, arrow, type } = await mountDocs(mount, loaded, {
      width: 120,
      height: 24,
    });
    await tab();
    await press("]");
    await tab();
    let frame = setup.captureCharFrame();
    expect(frame).toContain("Opening note");
    expect(frame).not.toContain("Reply number 15");

    // The opening comment's body is the panel's second row.
    await press("j");
    expect(setup.captureCharFrame()).toContain("Opening note");
    frame = await press("j");
    expect(frame).not.toContain("Opening note");
    await press("k");
    expect(setup.captureCharFrame()).toContain("Opening note");
    await press("k");

    await arrow("down");
    frame = await arrow("down");
    expect(frame).not.toContain("Opening note");
    await arrow("up");
    frame = await arrow("up");
    expect(frame).toContain("Opening note");

    frame = await press("END");
    expect(frame).toContain("Reply number 15");
    expect(frame).not.toContain("Opening note");
    frame = await press("HOME");
    expect(frame).toContain("Opening note");
    expect(frame).not.toContain("Reply number 15");

    const row = rowOf(frame, "Opening note");
    const column = columnOf(lines(frame)[row] ?? "", "Opening note");
    for (let n = 0; n < 3; n++)
      await step(setup, () => setup.mockMouse.scroll(column, row, "down"));
    expect(setup.captureCharFrame()).not.toContain("Opening note");
    for (let n = 0; n < 3; n++) await step(setup, () => setup.mockMouse.scroll(column, row, "up"));
    expect(setup.captureCharFrame()).toContain("Opening note");

    // Back at the top, a reply posted from the panel scrolls it to the end.
    await press("r");
    await type("Final word");
    await step(setup, () => setup.mockInput.pressKey("s", { ctrl: true }));
    await until(
      setup,
      () =>
        (loaded.app.getState().project?.pageThreads.get(pageId)?.[0]?.comments.length ?? 0) === 17,
    );
    frame = await step(setup);
    expect(frame).toContain("Final word");
    expect(frame).not.toContain("Opening note");
  });

  test("a doc screen narrower than the side panel needs stacks the panel below the reader", async () => {
    const body = "Narrow screen paragraph.";
    const loaded = await docsProject({ pages: [{ name: "Narrow", body }] });
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing handle");
    const pageId = pageNamed(loaded.app, "Narrow").id;
    const thread = await createPageThread(
      handle,
      pageId,
      [anchorFor(body, "Narrow screen")],
      "Below the page",
      "Ada",
    );
    expect(await loaded.app.actions.refresh()).toBe(true);

    const { setup } = await mountDocs(mount, loaded, { width: 70, height: 28 });
    await step(setup, () => loaded.app.actions.pushDoc(pageId, { threadId: thread.id }));
    const frame = await until(setup, () => setup.captureCharFrame().includes("Below the page"));
    const readerRow = rowOf(frame, "Narrow screen paragraph");
    const panelRow = rowOf(frame, "Below the page");
    expect(panelRow).toBeGreaterThan(readerRow + 3);
    const readerColumn = columnOf(lines(frame)[readerRow] ?? "", "Narrow screen");
    const panelColumn = columnOf(lines(frame)[panelRow] ?? "", "Below the page");
    expect(Math.abs(panelColumn - readerColumn)).toBeLessThan(5);
  });

  test("a body saved in the TUI re-anchors the page's threads with no refresh", async () => {
    const body = "Keep this part. Drop this part.";
    const loaded = await docsProject({ pages: [{ name: "Edit", body }] });
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing handle");
    const pageId = pageNamed(loaded.app, "Edit").id;
    await createPageThread(handle, pageId, [anchorFor(body, "Drop this")], "Gone soon", "Ada");
    expect(await loaded.app.actions.refresh()).toBe(true);

    const { setup, tab, press } = await mountDocs(mount, loaded, { width: 120, height: 28 });
    await tab();
    let frame = await press("]");
    expect(frame).toContain("Thread 1/1");
    expect(frame).not.toContain("Text removed");

    const etag = loaded.app.getState().project?.bodies.get(pageId)?.etag ?? "";
    await step(setup, () => loaded.app.actions.savePageBody(pageId, "Keep this part.", etag));
    frame = await until(
      setup,
      () =>
        loaded.app.getState().project?.pageThreads.get(pageId)?.[0]?.anchors[0]?.detached === true,
    );
    expect(frame).toContain("Text removed");
    expect(frame).toContain('"Drop this"');
  });

  test("a thread deleted outside is dropped from the panel and the counts when a key finds it gone", async () => {
    const body = "Outside delete sentence.";
    const loaded = await docsProject({ pages: [{ name: "Stale", body }] });
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing handle");
    const pageId = pageNamed(loaded.app, "Stale").id;
    const thread = await createPageThread(
      handle,
      pageId,
      [anchorFor(body, "Outside delete")],
      "Delete me elsewhere",
      "Ada",
    );
    expect(await loaded.app.actions.refresh()).toBe(true);

    const { setup, tab, press } = await mountDocs(mount, loaded, { width: 120, height: 28 });
    expect(lineWith(setup.captureCharFrame(), "≡ Stale")).toContain("1 thread");
    await tab();
    expect(await press("]")).toContain("Thread 1/1");

    expect((await cliComment(loaded, ["delete", String(thread.id)])).exitCode).toBe(0);

    // Two presses before the first lands: one write, and the second finds no thread to toggle.
    await step(setup, () => {
      setup.mockInput.pressKey("x");
      setup.mockInput.pressKey("x");
    });
    const frame = await until(
      setup,
      () => loaded.app.getState().project?.pageThreads.get(pageId)?.length === 0,
    );
    expect(loaded.app.getState().notice).toContain(`${thread.id}`);
    expect(loaded.app.getState().noticeKind).toBe("error");
    expect(frame).not.toContain("Thread 1/1");
    expect(lineWith(frame, "≡ Stale")).not.toContain("1 thread");
  });

  test("x pressed twice before the first write lands resolves the thread once", async () => {
    const body = "Double toggle sentence.";
    const loaded = await docsProject({ pages: [{ name: "Twice", body }] });
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing handle");
    const pageId = pageNamed(loaded.app, "Twice").id;
    await createPageThread(handle, pageId, [anchorFor(body, "Double")], "Toggle me", "Ada");
    expect(await loaded.app.actions.refresh()).toBe(true);

    const { setup, tab, press } = await mountDocs(mount, loaded, { width: 120, height: 28 });
    await tab();
    await press("]");
    await step(setup, () => {
      setup.mockInput.pressKey("x");
      setup.mockInput.pressKey("x");
    });
    await until(
      setup,
      () => loaded.app.getState().project?.pageThreads.get(pageId)?.[0]?.resolved === true,
    );
    const resolved = loaded.app.getState().project?.pageThreads.get(pageId)?.[0];
    await step(setup);
    await step(setup);
    expect(loaded.app.getState().project?.pageThreads.get(pageId)?.[0]).toBe(resolved);
    expect(loaded.app.getState().notice).toBeNull();

    // Once it has landed, x reopens.
    await press("x");
    await until(
      setup,
      () => loaded.app.getState().project?.pageThreads.get(pageId)?.[0]?.resolved === false,
    );
  });
});
