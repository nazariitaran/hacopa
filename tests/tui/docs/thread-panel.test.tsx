import { afterEach, describe, expect, test } from "bun:test";
import type { PageThread } from "../../../src/core/entities/comment.ts";
import { localDateTime } from "../../../src/core/time.ts";
import {
  createPageThread,
  replyToPageThread,
  resolvePageThread,
} from "../../../src/service/comments.ts";
import { writePageBody } from "../../../src/service/pages.ts";
import { setUserSetting } from "../../../src/service/user-settings.ts";
import { ALL_COMMANDS, run as runCli } from "../../cli/harness.ts";
import { until } from "../frame.ts";
import { type Mounted, mountPerTest, step, wheelBurst } from "../render.ts";
import { anchorFor, closeHandles, type LoadedApp, screenKinds } from "../state/helpers.ts";
import { cliJson } from "../tickets/helpers.tsx";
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

function cellOf(setup: Mounted, text: string) {
  const frame = setup.captureCharFrame();
  const row = rowOf(frame, text);
  return cellColours(setup.captureSpans(), row)[columnOf(lines(frame)[row] ?? "", text)];
}

async function cliComment(loaded: LoadedApp, args: readonly string[], stdin?: string) {
  return runCli(["page-comment", ...args, "--project", loaded.fixture.name, "--json"], {
    home: loaded.fixture.env.HACOPA_HOME,
    commands: ALL_COMMANDS,
    ...(stdin === undefined ? {} : { stdin }),
  });
}

/** The threads the state holds for the page. */
function threadsOf(loaded: LoadedApp, pageId: number): readonly PageThread[] {
  return loaded.app.getState().project?.pageThreads.get(pageId) ?? [];
}

/** A project with the page `name` holding `body`, and one open thread on `quote`, loaded. */
async function pageWithThread(
  name: string,
  body: string,
  quote: string,
  comment = "A note",
  author: string | null = "Ada",
) {
  const loaded = await docsProject({ pages: [{ name, body }] });
  const pageId = pageNamed(loaded.app, name).id;
  const thread = await createPageThread(
    loaded.handle,
    pageId,
    [anchorFor(body, quote)],
    comment,
    author,
  );
  expect(await loaded.app.actions.refresh()).toBe(true);
  return { loaded, pageId, thread };
}

/** The Docs page with the reader focused and the page's first thread open in the panel. */
async function openFirstThread(loaded: LoadedApp, size = { width: 120, height: 28 }) {
  const docs = await mountDocs(mount, loaded, size);
  await docs.tab();
  const frame = await docs.press("]");
  const save = () => step(docs.setup, () => docs.setup.mockInput.pressKey("s", { ctrl: true }));
  return { ...docs, frame, save };
}

describe("a new thread", () => {
  const BODY = "Alpha beta gamma paragraph.";

  /** The Docs page with a composer open on the first word of the page `Spec`. */
  async function composer() {
    const loaded = await docsProject({ pages: [{ name: "Spec", body: BODY }] });
    setUserSetting(loaded.fixture.env, "name", "Ada");
    expect(await loaded.app.actions.refresh()).toBe(true);
    const docs = await mountDocs(mount, loaded, { width: 120, height: 30 });
    await docs.tab();
    await docs.press("v");
    const frame = await docs.press("c");
    const save = () => step(docs.setup, () => docs.setup.mockInput.pressKey("s", { ctrl: true }));
    return { ...docs, loaded, frame, save, pageId: pageNamed(loaded.app, "Spec").id };
  }

  test("v then c opens a composer quoting the word at the caret", async () => {
    const { frame } = await composer();
    expect(frame).toContain("New thread");
    expect(frame).toContain('"Alpha"');
    expect(frame).toContain("New comment");
  });

  test("an empty comment is refused with an error notice, and the composer stays", async () => {
    const { loaded, save, pageId } = await composer();
    const frame = await save();
    expect(loaded.app.getState().notice).toContain("cannot be empty");
    expect(loaded.app.getState().noticeKind).toBe("error");
    expect(frame).toContain("New thread");
    expect(threadsOf(loaded, pageId)).toHaveLength(0);
  });

  test("ctrl+s pressed twice posts one thread, its command letters typed as text", async () => {
    const { loaded, setup, type, pageId } = await composer();
    await type("Check rx][qe ok");
    await step(setup, () => {
      setup.mockInput.pressKey("s", { ctrl: true });
      setup.mockInput.pressKey("s", { ctrl: true });
    });
    await until(setup, () => threadsOf(loaded, pageId).length === 1);
    const frame = await step(setup);
    expect(threadsOf(loaded, pageId)).toHaveLength(1);

    expect(frame).toContain("Thread 1/1");
    expect(frame).toContain('"Alpha"');
    expect(frame).toContain("Ada");
    expect(frame).toContain("Check rx][qe ok");
    expect(lineWith(frame, "≡ Spec")).toContain("(1)");
    // The status sits one cell in from the panel's left border.
    expect(lineWith(frame, "Open")).toContain("│ Open ");

    const fromCli = (await cliJson(loaded, [
      "page-comment",
      "list",
      "--page",
      "Spec",
    ])) as PageThread[];
    expect(fromCli).toHaveLength(1);
    expect(fromCli[0]?.comments[0]?.author).toBe("Ada");
    expect(fromCli[0]?.comments[0]?.body).toBe("Check rx][qe ok");
  });

  test("the open thread's text is drawn in commentActive, and in commentHighlight once escape closes it", async () => {
    const { loaded } = await pageWithThread("Spec", BODY, "Alpha");
    const { setup, pressEscape } = await openFirstThread(loaded);
    const colours = loaded.app.getState().theme.colours;
    expect(cellOf(setup, "Alpha beta")?.bg).toBe(colours.commentActive);

    await pressEscape();
    expect(setup.captureCharFrame()).not.toContain("Thread 1/1");
    expect(cellOf(setup, "Alpha beta")?.bg).toBe(colours.commentHighlight);
  });
});

describe("a thread's comments", () => {
  const BODY = "Important sentence to review.";

  /** A thread opened anonymously in markdown, with a reply by Ben holding escape sequences. */
  async function commentedThread() {
    const made = await pageWithThread(
      "Notes",
      BODY,
      "Important",
      "**Bold** and `code`\n\n- bullet one",
      null,
    );
    await replyToPageThread(
      made.loaded.handle,
      made.thread.id,
      "\x1b[31mred\x1b[0m and \x1b]52;c;aGk=\x07safe",
      "Ben",
    );
    expect(await made.loaded.app.actions.refresh()).toBe(true);
    return { ...made, docs: await openFirstThread(made.loaded, { width: 120, height: 32 }) };
  }

  test("show each author, or Anonymous, the time and the markdown drawn", async () => {
    const { thread, docs } = await commentedThread();
    const { frame } = docs;
    expect(frame).toContain("Thread 1/1");
    expect(frame).toContain("Anonymous");
    expect(frame).toContain(localDateTime(thread.comments[0]?.created ?? ""));
    expect(frame).toContain("Bold and code");
    expect(frame).not.toContain("**Bold**");
    expect(frame).toContain("bullet one");
    expect(frame).toContain("Ben");
  });

  test("draw escape sequences as plain characters", async () => {
    const { loaded, docs } = await commentedThread();
    const { frame, setup } = docs;
    expect(frame).toContain("red and safe");
    expect(frame).not.toContain("[31m");
    expect(frame).not.toContain("52;c");
    expect(frame).not.toContain("\x1b");
    expect(strayColours(setup.captureSpans(), loaded.app.getState().theme)).toEqual([]);
  });

  test("r posts a reply, and an empty one is refused", async () => {
    const { loaded, pageId } = await pageWithThread("Notes", BODY, "Important");
    const { press, type, save, setup } = await openFirstThread(loaded);
    expect(await press("r")).toContain("Reply");
    await save();
    expect(loaded.app.getState().notice).toContain("cannot be empty");
    expect(threadsOf(loaded, pageId)[0]?.comments).toHaveLength(1);

    await type("Looks good");
    await save();
    const frame = await until(setup, () => threadsOf(loaded, pageId)[0]?.comments.length === 2);
    expect(frame).toContain("Looks good");
  });
});

describe("resolving and deleting a thread", () => {
  test("x resolves an open thread, dropping its highlight and tree count, and x again reopens it", async () => {
    const { loaded, pageId } = await pageWithThread("Guide", "Target phrase here.", "Target");
    const { setup, press, frame: opened } = await openFirstThread(loaded);
    const colours = loaded.app.getState().theme.colours;
    expect(lineWith(opened, "≡ Guide")).toContain("(1)");
    expect(opened).toContain("Open");
    expect(cellOf(setup, "Target phrase")?.bg).toBe(colours.commentActive);

    await press("x");
    let frame = await until(setup, () => threadsOf(loaded, pageId)[0]?.resolved === true);
    expect(frame).toContain("Resolved");
    expect(lineWith(frame, "≡ Guide")).not.toContain("(1)");
    expect(cellOf(setup, "Target phrase")?.bg).not.toBe(colours.commentActive);
    expect(cellOf(setup, "Target phrase")?.bg).not.toBe(colours.commentHighlight);

    await press("x");
    frame = await until(setup, () => threadsOf(loaded, pageId)[0]?.resolved === false);
    expect(frame).toContain("Open");
    expect(lineWith(frame, "≡ Guide")).toContain("(1)");
    expect(cellOf(setup, "Target phrase")?.bg).toBe(colours.commentActive);
  });

  test("x pressed twice before the first write lands resolves the thread once", async () => {
    const { loaded, pageId } = await pageWithThread("Twice", "Double toggle sentence.", "Double");
    let resolveCalls = 0;
    const originalResolve = loaded.app.actions.resolvePageThread;
    loaded.app.actions.resolvePageThread = (threadId) => {
      resolveCalls += 1;
      return originalResolve(threadId);
    };

    const { setup, press } = await openFirstThread(loaded);
    await step(setup, () => {
      setup.mockInput.pressKey("x");
      setup.mockInput.pressKey("x");
    });
    await until(setup, () => threadsOf(loaded, pageId)[0]?.resolved === true);
    await step(setup);
    await step(setup);
    expect(resolveCalls).toBe(1);
    expect(threadsOf(loaded, pageId)[0]?.resolved).toBe(true);
    expect(loaded.app.getState().notice).toBeNull();

    // Once it has landed, x reopens.
    await press("x");
    await until(setup, () => threadsOf(loaded, pageId)[0]?.resolved === false);
  });

  test("delete asks first, and cancelling keeps the thread", async () => {
    const { loaded, pageId } = await pageWithThread("Clean", "Delete me quote.", "Delete me");
    const { press, pressEscape, frame: opened } = await openFirstThread(loaded);
    expect(opened).toContain("Thread 1/1");
    const frame = await press("BACKSPACE");
    expect(screenKinds(loaded).at(-1)).toBe("dialog");
    expect(frame).toContain("Delete thread");
    expect(frame).toContain("Delete this comment thread?");
    await pressEscape();
    expect(threadsOf(loaded, pageId)).toHaveLength(1);
  });

  test("a confirmed delete takes the thread from the panel, the tree count and the CLI's list", async () => {
    const { loaded, pageId } = await pageWithThread("Clean", "Delete me quote.", "Delete me");
    const { setup, press, enter } = await openFirstThread(loaded);
    await press("DELETE");
    expect(screenKinds(loaded).at(-1)).toBe("dialog");
    await focusConfirm(setup);
    await enter();
    const frame = await until(setup, () => threadsOf(loaded, pageId).length === 0);
    expect(frame).not.toContain("Thread 1/1");
    expect(lineWith(frame, "Clean")).not.toContain("(1)");
    const args = ["page-comment", "list", "--page", "Clean", "--status", "all"];
    expect(await cliJson(loaded, args)).toEqual([]);
  });

  test("a thread deleted elsewhere is dropped from the panel and the counts when a key finds it gone", async () => {
    const { loaded, pageId, thread } = await pageWithThread(
      "Stale",
      "Outside delete sentence.",
      "Outside delete",
    );
    const { setup, frame: opened } = await openFirstThread(loaded);
    expect(lineWith(opened, "≡ Stale")).toContain("(1)");
    expect(opened).toContain("Thread 1/1");

    expect((await cliComment(loaded, ["delete", String(thread.id)])).exitCode).toBe(0);

    // Two presses before the first lands: one write, and the second finds no thread to toggle.
    await step(setup, () => {
      setup.mockInput.pressKey("x");
      setup.mockInput.pressKey("x");
    });
    const frame = await until(setup, () => threadsOf(loaded, pageId).length === 0);
    expect(loaded.app.getState().notice).toContain(`${thread.id}`);
    expect(loaded.app.getState().noticeKind).toBe("error");
    expect(frame).not.toContain("Thread 1/1");
    expect(lineWith(frame, "≡ Stale")).not.toContain("(1)");
  });
});

describe("walking threads", () => {
  /**
   * Threads made last to first in page order: one inside a closed expander, one on text a later
   * edit removes, one on the first paragraph.
   */
  async function threeThreads() {
    const body = [
      "First paragraph text.",
      "",
      "Vanishing quote here.",
      "",
      "::: details Hidden section",
      "Inside closed details.",
      ":::",
    ].join("\n");
    const loaded = await docsProject({ pages: [{ name: "Order", body }] });
    const { handle } = loaded;
    const pageId = pageNamed(loaded.app, "Order").id;
    const thread = (quote: string, comment: string) =>
      createPageThread(handle, pageId, [anchorFor(body, quote)], comment, "Ada");
    await thread("Inside closed", "Third in page");
    await thread("Vanishing quote", "Detached note");
    await thread("First paragraph", "First in page");
    await writePageBody(handle, pageId, body.replace("Vanishing quote here.\n\n", ""));
    expect(await loaded.app.actions.refresh()).toBe(true);
    const docs = await mountDocs(mount, loaded, { width: 120, height: 30 });
    await docs.tab();
    return docs;
  }

  test("] walks the threads in page order, a detached one last, and [ walks back", async () => {
    const { press } = await threeThreads();
    let frame = await press("]");
    expect(frame).toContain("Thread 1/3");
    expect(frame).toContain("First in page");
    expect(frame).not.toContain("Text removed");

    frame = await press("]");
    expect(frame).toContain("Thread 2/3");
    expect(frame).toContain("Third in page");

    frame = await press("]");
    expect(frame).toContain("Thread 3/3");
    expect(frame).toContain("Text removed");
    expect(frame).toContain('"Vanishing quote"');
    expect(frame).toContain("Detached note");

    frame = await press("[");
    expect(frame).toContain("Thread 2/3");
    expect(frame).toContain("Third in page");
  });

  test("] onto a thread inside a closed expander opens it", async () => {
    const { press, setup } = await threeThreads();
    expect(setup.captureCharFrame()).not.toContain("Inside closed details.");
    await press("]");
    const frame = await press("]");
    expect(frame).toContain("Third in page");
    expect(frame).toContain("Inside closed details.");
  });
});

describe("the panel's layout", () => {
  test("sits beside the reader on a wide Docs page, and below it on a narrow one", async () => {
    const { loaded } = await pageWithThread(
      "Layout",
      "Responsive layout test paragraph.",
      "Responsive",
      "Side or bottom",
    );
    const { setup, frame: wide } = await openFirstThread(loaded);
    const readerColumn = columnOf(lineWith(wide, "Responsive layout test"), "Responsive");
    const panelColumn = columnOf(lineWith(wide, "Side or bottom"), "Side or bottom");
    expect(panelColumn).toBeGreaterThan(readerColumn + 20);

    await step(setup, () => setup.renderer.resize(80, 28));
    const narrow = await step(setup);
    expect(rowOf(narrow, "Side or bottom")).toBeGreaterThan(rowOf(narrow, "Responsive layout") + 3);
  });

  test("a doc screen narrower than the side panel needs stacks the panel below the reader", async () => {
    const { loaded, pageId, thread } = await pageWithThread(
      "Narrow",
      "Narrow screen paragraph.",
      "Narrow screen",
      "Below the page",
    );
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
});

describe("escape", () => {
  const BODY = "Escape layers test body.";

  test("on the Docs page closes the composer, then the thread, then gives focus back to the tree", async () => {
    const { loaded } = await pageWithThread("Layers", BODY, "Escape layers");
    const docs = await openFirstThread(loaded);
    expect(await docs.press("r")).toContain("Write a comment…");

    let frame = await docs.pressEscape();
    expect(frame).not.toContain("Write a comment…");
    expect(frame).toContain("Thread 1/1");

    // The reader keeps focus, so its v Select hint stays.
    frame = await docs.pressEscape();
    expect(frame).not.toContain("Thread 1/1");
    expect(frame).toContain("v Select");

    frame = await docs.pressEscape();
    expect(frame).not.toContain("v Select");
    expect(screenKinds(loaded)).toEqual(["docs"]);
  });

  test("on a doc screen closes the composer, then the thread, then the screen", async () => {
    const { loaded, pageId, thread } = await pageWithThread("Layers", BODY, "Escape layers");
    const docs = await mountDocs(mount, loaded, { width: 120, height: 28 });
    await step(docs.setup, () => loaded.app.actions.pushDoc(pageId, { threadId: thread.id }));
    await until(docs.setup, () => docs.setup.captureCharFrame().includes("Thread 1/1"));
    expect(await docs.press("r")).toContain("Write a comment…");

    let frame = await docs.pressEscape();
    expect(frame).not.toContain("Write a comment…");
    expect(frame).toContain("Thread 1/1");
    expect(screenKinds(loaded)).toEqual(["docs", "doc"]);

    frame = await docs.pressEscape();
    expect(frame).not.toContain("Thread 1/1");
    expect(screenKinds(loaded)).toEqual(["docs", "doc"]);

    await docs.pressEscape();
    expect(screenKinds(loaded)).toEqual(["docs"]);
  });
});

describe("focus", () => {
  const BODY = "Focus walk sentence.";

  test("tab and shift+tab go round the reader, the panel and the tree on the Docs page", async () => {
    const { loaded } = await pageWithThread("Walk", BODY, "Focus walk");
    const docs = await openFirstThread(loaded);
    const colours = loaded.app.getState().theme.colours;
    const panelFocused = () => cellOf(docs.setup, "Thread 1/1")?.fg === colours.focus;
    const shiftTab = () => step(docs.setup, () => docs.setup.mockInput.pressTab({ shift: true }));
    expect(docs.frame).toContain("v Select");
    expect(panelFocused()).toBe(false);

    await docs.tab();
    expect(panelFocused()).toBe(true);
    expect(docs.setup.captureCharFrame()).not.toContain("v Select");

    // Past the panel, tab goes on to the tree, and from there back to the reader.
    let frame = await docs.tab();
    expect(panelFocused()).toBe(false);
    expect(frame).not.toContain("v Select");
    expect(frame).toContain("Thread 1/1");
    expect(await docs.tab()).toContain("v Select");
    await docs.tab();
    expect(panelFocused()).toBe(true);

    expect(await shiftTab()).toContain("v Select");
    expect(panelFocused()).toBe(false);

    // Before the reader, shift+tab goes on to the tree, and from there to the panel.
    frame = await shiftTab();
    expect(frame).not.toContain("v Select");
    expect(frame).toContain("Thread 1/1");
    expect(panelFocused()).toBe(false);
    await shiftTab();
    expect(panelFocused()).toBe(true);
  });

  test("right moves from the reader to the panel, left back to the reader and on to the tree", async () => {
    const { loaded } = await pageWithThread("Walk", BODY, "Focus walk");
    const docs = await openFirstThread(loaded);
    const colours = loaded.app.getState().theme.colours;
    const panelFocused = () => cellOf(docs.setup, "Thread 1/1")?.fg === colours.focus;
    const arrow = (to: "left" | "right") =>
      step(docs.setup, () => docs.setup.mockInput.pressArrow(to));
    await arrow("right");
    expect(panelFocused()).toBe(true);
    await arrow("right");
    expect(panelFocused()).toBe(true);
    expect(await arrow("left")).toContain("v Select");
    expect(panelFocused()).toBe(false);
    const frame = await arrow("left");
    expect(frame).not.toContain("v Select");
    expect(panelFocused()).toBe(false);
    expect(await arrow("right")).toContain("v Select");
  });

  test("with the panel under the page, down from the page's end goes to it and up back", async () => {
    const { loaded, pageId, thread } = await pageWithThread("Walk", BODY, "Focus walk");
    const docs = await mountDocs(mount, loaded, { width: 70, height: 30 });
    const colours = loaded.app.getState().theme.colours;
    const panelFocused = () => cellOf(docs.setup, "Thread 1/1")?.fg === colours.focus;
    const arrow = (to: "up" | "down" | "right") =>
      step(docs.setup, () => docs.setup.mockInput.pressArrow(to));
    await step(docs.setup, () => loaded.app.actions.pushDoc(pageId, { threadId: thread.id }));
    await until(docs.setup, () => docs.setup.captureCharFrame().includes("Thread 1/1"));
    await arrow("right");
    expect(panelFocused()).toBe(false);
    await arrow("down");
    expect(panelFocused()).toBe(true);
    await arrow("up");
    expect(panelFocused()).toBe(false);
  });

  test("tab and shift+tab move between the reader and the panel on a doc screen", async () => {
    const { loaded, pageId, thread } = await pageWithThread("Walk", BODY, "Focus walk");
    const docs = await mountDocs(mount, loaded, { width: 120, height: 28 });
    const colours = loaded.app.getState().theme.colours;
    const panelFocused = () => cellOf(docs.setup, "Thread 1/1")?.fg === colours.focus;
    const shiftTab = () => step(docs.setup, () => docs.setup.mockInput.pressTab({ shift: true }));
    await step(docs.setup, () => loaded.app.actions.pushDoc(pageId, { threadId: thread.id }));
    await until(docs.setup, () => docs.setup.captureCharFrame().includes("Thread 1/1"));
    expect(panelFocused()).toBe(false);
    await docs.tab();
    expect(panelFocused()).toBe(true);
    await docs.tab();
    expect(panelFocused()).toBe(false);
    await shiftTab();
    expect(panelFocused()).toBe(true);
    await shiftTab();
    expect(panelFocused()).toBe(false);
    expect(screenKinds(loaded)).toEqual(["docs", "doc"]);
  });
});

describe("the Docs tree's thread counts", () => {
  test("a page shows its open threads, a closed folder the sum under it, an open folder none", async () => {
    const loaded = await docsProject({
      folders: ["Guides", "Guides/Deep"],
      pages: [
        { name: "Top", body: "Top text." },
        { name: "Intro", folder: "Guides", body: "Intro text." },
        { name: "Nested", folder: "Guides/Deep", body: "Nested text." },
      ],
    });
    const { handle } = loaded;
    const introId = pageNamed(loaded.app, "Intro").id;
    const nestedId = pageNamed(loaded.app, "Nested").id;
    const thread = (pageId: number, body: string, quote: string) =>
      createPageThread(handle, pageId, [anchorFor(body, quote)], "A note", "Ada");

    // Intro: one open, one resolved. Nested: two open. Top: none.
    await thread(introId, "Intro text.", "Intro");
    await resolvePageThread(handle, (await thread(introId, "Intro text.", "text")).id);
    await thread(nestedId, "Nested text.", "Nested");
    await thread(nestedId, "Nested text.", "text");
    expect(await loaded.app.actions.refresh()).toBe(true);

    const { setup, arrow } = await mountDocs(mount, loaded, { width: 100, height: 24 });
    let frame = setup.captureCharFrame();
    const icons = loaded.app.getState().icons;
    expect(lineWith(frame, `${icons.folderOpen} Guides`)).not.toContain("(3)");
    expect(lineWith(frame, `${icons.folderOpen} Deep`)).not.toContain("(2)");
    expect(lineWith(frame, `${icons.page} Intro`)).toContain("(1)");
    expect(lineWith(frame, `${icons.page} Nested`)).toContain("(2)");
    expect(lineWith(frame, `${icons.page} Top`)).not.toMatch(/\(\d+\)/);

    const folder = (name: string) => {
      const found = loaded.app.getState().project?.folders.find((each) => each.name === name);
      if (found === undefined) throw new Error(`no folder ${name}`);
      return found.id;
    };
    await step(setup, () => loaded.app.actions.setFolderOpen(folder("Deep"), false));
    frame = setup.captureCharFrame();
    expect(lineWith(frame, `${icons.folder} Deep`)).toContain("(2)");
    expect(lineWith(frame, `${icons.folderOpen} Guides`)).not.toContain("(3)");

    await step(setup, () => loaded.app.actions.setFolderOpen(folder("Guides"), false));
    frame = setup.captureCharFrame();
    expect(lineWith(frame, `${icons.folder} Guides`)).toContain("(3)");

    frame = await arrow("right");
    expect(lineWith(frame, `${icons.folderOpen} Guides`)).not.toContain("(3)");
  });
});

describe("scrolling a long thread", () => {
  /** A thread of an opening note and 15 replies, the panel focused at its top. */
  async function longThread() {
    const made = await pageWithThread("Long", "Long thread anchor.", "Long thread", "Opening note");
    for (let n = 1; n <= 15; n++) {
      await replyToPageThread(made.loaded.handle, made.thread.id, `Reply number ${n}`, "Ben");
    }
    expect(await made.loaded.app.actions.refresh()).toBe(true);
    const docs = await openFirstThread(made.loaded, { width: 120, height: 24 });
    await docs.tab();
    const frame = docs.setup.captureCharFrame();
    expect(frame).toContain("Opening note");
    expect(frame).not.toContain("Reply number 15");
    return { ...made, docs };
  }

  test("j and k, the arrows, home and end and the wheel scroll the panel", async () => {
    const { docs } = await longThread();
    const { setup, press, arrow } = docs;
    // The opening comment's body is the panel's second row.
    expect(await press("j")).toContain("Opening note");
    expect(await press("j")).not.toContain("Opening note");
    await press("k");
    expect(await press("k")).toContain("Opening note");

    await arrow("down");
    expect(await arrow("down")).not.toContain("Opening note");
    await arrow("up");
    expect(await arrow("up")).toContain("Opening note");

    let frame = await press("END");
    expect(frame).toContain("Reply number 15");
    expect(frame).not.toContain("Opening note");
    frame = await press("HOME");
    expect(frame).toContain("Opening note");
    expect(frame).not.toContain("Reply number 15");

    const row = rowOf(frame, "Opening note");
    const column = columnOf(lines(frame)[row] ?? "", "Opening note");
    expect(await wheelBurst(setup, column, row, "down", 3)).not.toContain("Opening note");
    expect(await wheelBurst(setup, column, row, "up", 3)).toContain("Opening note");
  });

  test("a reply posted from the panel scrolls it to the end", async () => {
    const { loaded, pageId, docs } = await longThread();
    await docs.press("r");
    await docs.type("Final word");
    await docs.save();
    await until(docs.setup, () => threadsOf(loaded, pageId)[0]?.comments.length === 17);
    const frame = await step(docs.setup);
    expect(frame).toContain("Final word");
    expect(frame).not.toContain("Opening note");
  });
});

describe("changes made elsewhere", () => {
  const BODY = "Sync check sentence.";

  test("ctrl+r shows a thread created elsewhere, and its tree count", async () => {
    const loaded = await docsProject({ pages: [{ name: "Sync", body: BODY }] });
    const { setup, tab, press, refresh } = await mountDocs(mount, loaded, {
      width: 120,
      height: 28,
    });
    expect(lineWith(setup.captureCharFrame(), "≡ Sync")).not.toMatch(/\(\d+\)/);

    const created = await cliComment(
      loaded,
      ["create", "Sync", "--quote", "Sync check", "--body", "-", "--author", "CLIUser"],
      "Outside comment",
    );
    expect(created.exitCode).toBe(0);

    expect(lineWith(await refresh(), "≡ Sync")).toContain("(1)");
    await tab();
    const frame = await press("]");
    expect(frame).toContain("CLIUser");
    expect(frame).toContain("Outside comment");
  });

  test("ctrl+r shows a reply and a resolve made elsewhere", async () => {
    const { loaded, thread } = await pageWithThread("Sync", BODY, "Sync check");
    const { refresh, frame: opened } = await openFirstThread(loaded);
    expect(opened).toContain("Thread 1/1");
    const replied = await cliComment(
      loaded,
      ["reply", String(thread.id), "--body", "-", "--author", "Reviewer"],
      "Outside reply",
    );
    expect(replied.exitCode).toBe(0);
    expect((await cliComment(loaded, ["resolve", String(thread.id)])).exitCode).toBe(0);

    const frame = await refresh();
    expect(frame).toContain("Reviewer");
    expect(frame).toContain("Outside reply");
    expect(frame).toContain("Resolved");
    expect(lineWith(frame, "≡ Sync")).not.toContain("(1)");
  });

  test("a body saved in the TUI re-anchors the page's threads with no refresh", async () => {
    const body = "Keep this part. Drop this part.";
    const { loaded, pageId } = await pageWithThread("Edit", body, "Drop this", "Gone soon");
    const { setup, frame: opened } = await openFirstThread(loaded);
    expect(opened).toContain("Thread 1/1");
    expect(opened).not.toContain("Text removed");

    const etag = loaded.app.getState().project?.bodies.get(pageId)?.etag ?? "";
    await step(setup, () => loaded.app.actions.savePageBody(pageId, "Keep this part.", etag));
    const frame = await until(
      setup,
      () => threadsOf(loaded, pageId)[0]?.anchors[0]?.detached === true,
    );
    // The badge stands apart from the status.
    expect(lineWith(frame, "Text removed")).toContain("Open · Text removed");
    expect(frame).toContain('"Drop this"');
  });
});

describe("the quit guard", () => {
  /** Opens a new-thread composer on the page, types `draft`, then clicks out to the page tree. */
  async function composeThenLeave(draft: string) {
    const loaded = await docsProject({ pages: [{ name: "Guard", body: "Alpha beta gamma." }] });
    const mounted = await mountDocs(mount, loaded, { width: 120, height: 28 });
    await mounted.tab();
    await mounted.press("v");
    await mounted.press("c");
    await mounted.type(draft);
    await mounted.click("Guard", 4);
    expect(mounted.setup.renderer.currentFocusedEditor).toBeNull();
    return { ...mounted, loaded };
  }

  test("q with an unsaved comment draft asks first, and Keep editing keeps the draft", async () => {
    const { press, enter, ran, loaded } = await composeThenLeave("Draft");
    expect(await press("q")).toContain("Quit hacopa?");
    expect(ran).toEqual([]);
    const kept = await enter();
    expect(screenKinds(loaded).at(-1)).toBe("docs");
    expect(kept).toContain("Draft");
  });

  test("q with an open composer holding only spaces quits at once", async () => {
    const { press, ran } = await composeThenLeave("  ");
    await press("q");
    expect(ran).toEqual(["quit"]);
  });
});
