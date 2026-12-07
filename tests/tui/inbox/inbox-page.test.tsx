import { afterEach, describe, expect, test } from "bun:test";
import type { PageThread } from "../../../src/core/comment.ts";
import {
  createPageThread,
  replyToPageThread,
  resolvePageThread,
} from "../../../src/service/comments.ts";
import { writePageBody } from "../../../src/service/pages.ts";
import { shortLocalDate } from "../../../src/tui/state/ticket-table.ts";
import { ALL_COMMANDS, run as runCli } from "../../cli/harness.ts";
import { footerOf } from "../commands/harness.tsx";
import { docsProject, mountDocs, pageNamed } from "../docs/helpers.tsx";
import { cursorLine, cursorRow, until } from "../frame.ts";
import { mountPerTest, step } from "../render.ts";
import { anchorFor, closeHandles, type LoadedApp, screenKinds } from "../state/helpers.ts";
import { columnOf, lines, lineWith, rowOf } from "../widgets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

async function cliComment(loaded: LoadedApp, args: readonly string[], stdin?: string) {
  const result = await runCli(["comment", ...args, "--project", loaded.fixture.name, "--json"], {
    home: loaded.fixture.env.HACOPA_HOME,
    commands: ALL_COMMANDS,
    ...(stdin === undefined ? {} : { stdin }),
  });
  expect(result.exitCode).toBe(0);
  return JSON.parse(result.stdout) as PageThread;
}

async function mountInbox(loaded: LoadedApp, size: { width: number; height: number }) {
  const mounted = await mountDocs(mount, loaded, size);
  await step(mounted.setup, () => loaded.app.actions.showPage("inbox"));
  await until(mounted.setup, () => loaded.app.getState().project?.inboxThreads !== undefined);
  return { ...mounted, frame: await step(mounted.setup) };
}

describe("the Inbox page", () => {
  /**
   * Alpha with a thread by Ada that Ben replied to over two lines; Beta, in a folder, with an open
   * thread of no author on text since removed, and a thread by Cal that is resolved.
   */
  async function threeThreads() {
    const alphaBody = "Alpha first line.";
    const betaBody = "Beta gone soon.\n\nBeta stays.";
    const loaded = await docsProject({
      folders: ["Guides"],
      pages: [
        { name: "Alpha", body: alphaBody },
        { name: "Beta", folder: "Guides", body: betaBody },
      ],
    });
    const { handle } = loaded;
    const alpha = pageNamed(loaded.app, "Alpha").id;
    const beta = pageNamed(loaded.app, "Beta").id;
    const first = await createPageThread(
      handle,
      alpha,
      [anchorFor(alphaBody, "Alpha first")],
      "One",
      "Ada",
    );
    await createPageThread(
      handle,
      beta,
      [anchorFor(betaBody, "gone soon")],
      "Two\nSecond line",
      null,
    );
    const resolved = await createPageThread(
      handle,
      beta,
      [anchorFor(betaBody, "stays")],
      "Three",
      "Cal",
    );
    await resolvePageThread(handle, resolved.id);
    const replied = await replyToPageThread(handle, first.id, "A reply\nMore detail", "Ben");
    await writePageBody(handle, beta, "Beta stays.");
    const mounted = await mountInbox(loaded, { width: 120, height: 24 });
    return { ...mounted, loaded, replied };
  }

  test("the Inbox tab counts the open threads before the Inbox is first shown", async () => {
    const body = "Alpha first line.\n\nAlpha second line.";
    const loaded = await docsProject({ pages: [{ name: "Alpha", body }] });
    const alpha = pageNamed(loaded.app, "Alpha").id;
    await createPageThread(loaded.handle, alpha, [anchorFor(body, "first")], "One", null);
    await createPageThread(loaded.handle, alpha, [anchorFor(body, "second")], "Two", null);
    const resolved = await createPageThread(
      loaded.handle,
      alpha,
      [anchorFor(body, "Alpha second")],
      "Three",
      null,
    );
    await resolvePageThread(loaded.handle, resolved.id);
    await loaded.app.actions.refresh();
    const { setup } = await mountDocs(mount, loaded, { width: 120, height: 24 });
    expect(loaded.app.getState().project?.inboxThreads).toBeUndefined();
    expect(lineWith(setup.captureCharFrame(), "Inbox")).toContain("Inbox 2");
  });

  test("opens on the open threads of every page, with no Status column", async () => {
    const { frame, loaded } = await threeThreads();
    expect(screenKinds(loaded)).toEqual(["inbox"]);
    expect(frame).toContain("Inbox");
    expect(loaded.app.getState().inboxPage.filter).toBe("open");
    expect(lineWith(frame, "Page")).not.toContain("Status");
    lineWith(frame, "A reply");
    lineWith(frame, "Two");
    expect(frame).not.toContain('"stays"');
  });

  test("a row shows its page, the latest comment's first line, the quote, its author, the replies and the date", async () => {
    const { frame, replied } = await threeThreads();
    const row = lineWith(frame, "A reply");
    expect(row).toContain("Alpha");
    expect(row).toContain('"Alpha first"');
    expect(row).toMatch(/ Ben +1 /);
    expect(row).toContain(shortLocalDate(replied.updated));
    expect(row).not.toContain("More detail");
  });

  test("a thread on removed text says so beside its quote, and one with no author shows Anonymous", async () => {
    const { frame } = await threeThreads();
    const row = lineWith(frame, "Two");
    expect(row).toContain("Beta");
    expect(row).toContain('Text removed "gone soon"');
    expect(row).toMatch(/ Anonymous +0 /);
  });

  test("Resolved shows the resolved threads only, with no Status column", async () => {
    const { press, loaded } = await threeThreads();
    const shown = await press("]");
    expect(loaded.app.getState().inboxPage.filter).toBe("resolved");
    expect(lineWith(shown, "Page")).not.toContain("Status");
    expect(lineWith(shown, "Three")).toContain('"stays"');
    expect(shown).not.toContain("A reply");
  });

  test("All shows every thread with a Status column saying Open or Resolved", async () => {
    const { press, loaded } = await threeThreads();
    const shown = await press("[");
    expect(loaded.app.getState().inboxPage.filter).toBe("all");
    expect(lineWith(shown, "Page")).toContain("Status");
    expect(lineWith(shown, "Three")).toContain("Resolved");
    expect(lineWith(shown, "A reply")).toContain("Open");
    expect(shown).toContain('"stays"');
    expect(shown).toContain('"Alpha first"');
    expect(shown).toContain('"gone soon"');
  });

  test("] and [ step through Open, Resolved and All, wrapping; the number keys do nothing", async () => {
    const { press, setup, loaded } = await threeThreads();
    const filter = () => loaded.app.getState().inboxPage.filter;
    await press("]");
    expect(filter()).toBe("resolved");
    await press("]");
    expect(filter()).toBe("all");
    const open = await press("]");
    expect(filter()).toBe("open");
    expect(lineWith(open, "Page")).not.toContain("Status");
    expect(open).not.toContain('"stays"');
    await press("[");
    expect(filter()).toBe("all");
    for (const key of ["1", "2"]) await press(key);
    expect(filter()).toBe("all");
    await press("]");
    for (const key of ["2", "3"]) await press(key);
    expect(filter()).toBe("open");
    expect(setup.captureCharFrame()).toContain("A reply");
  });

  test("at 80 columns two detached threads on the same long page show distinct comments, and at 160 the page name is not cut", async () => {
    const pageName = "Notes for the implementation team";
    const body = "The first anchor.\n\nThe second anchor.";
    const loaded = await docsProject({ pages: [{ name: pageName, body }] });
    const { handle } = loaded;
    const pageId = pageNamed(loaded.app, pageName).id;
    await createPageThread(
      handle,
      pageId,
      [anchorFor(body, "The first anchor.")],
      "Clarify the timeout budget",
      "Ada",
    );
    await createPageThread(
      handle,
      pageId,
      [anchorFor(body, "The second anchor.")],
      "Rename this flag before release",
      "Ada",
    );
    await writePageBody(handle, pageId, "Rewritten page.");

    const narrow = await mountInbox(loaded, { width: 80, height: 24 });
    expect(lineWith(narrow.frame, "Page")).not.toContain("Quote");
    expect(lineWith(narrow.frame, "Page")).not.toContain("Status");
    const firstRow = lineWith(narrow.frame, "Clarify the");
    const secondRow = lineWith(narrow.frame, "Rename this");
    expect(firstRow).not.toBe(secondRow);
    expect(narrow.frame).not.toContain('Text removed "T…');

    const wide = await mountInbox(loaded, { width: 160, height: 24 });
    expect(lineWith(wide.frame, "Page")).toContain("Quote");
    expect(lineWith(wide.frame, "Clarify the timeout budget")).toContain(pageName);
    expect(lineWith(wide.frame, "Rename this flag before release")).toContain(pageName);
  });

  test("/ filters the rows by page, comment, quote and author, with a count; escape leaves the field, then clears it", async () => {
    const { press, pressEscape, setup, loaded } = await threeThreads();
    const type = (text: string) => step(setup, () => setup.mockInput.typeText(text));
    expect(lineWith(setup.captureCharFrame(), "Filter")).toContain("2 threads");
    await press("/");
    await until(setup, () => setup.renderer.currentFocusedEditor !== null);
    const two = await type("two");
    expect(loaded.app.getState().inboxPage.query).toBe("two");
    expect(lineWith(two, "Filter")).toContain("1 of 2 threads");
    lineWith(two, "Two");
    expect(two).not.toContain("A reply");

    await press("BACKSPACE");
    await press("BACKSPACE");
    await press("BACKSPACE");
    // The author of a reply, and words of the quote.
    expect(lineWith(await type("ben"), "Filter")).toContain("1 of 2 threads");
    await press("BACKSPACE");
    await press("BACKSPACE");
    await press("BACKSPACE");
    const quoted = await type("gone soon");
    lineWith(quoted, "Two");
    expect(quoted).not.toContain("A reply");
    const none = await type("x");
    expect(none).toContain("No thread matches the filter");

    await pressEscape();
    expect(loaded.app.getState().inboxPage.query).toBe("gone soonx");
    // The table has focus again: a letter is a command, not text.
    await press("o");
    expect(loaded.app.getState().inboxPage.query).toBe("gone soonx");
    expect(loaded.app.getState().inboxPage.sort?.column).toBe("page");
    const cleared = await pressEscape();
    expect(loaded.app.getState().inboxPage.query).toBe("");
    lineWith(cleared, "A reply");
    lineWith(cleared, "Two");
  });

  test("up and down in the filter field move the table's cursor", async () => {
    const { press, setup, loaded } = await threeThreads();
    const first = cursorRow(setup.captureCharFrame());
    await press("/");
    await until(setup, () => setup.renderer.currentFocusedEditor !== null);
    expect(cursorRow(await press("ARROW_DOWN"))).toBe(first + 1);
    expect(cursorRow(await press("ARROW_DOWN"))).toBe(first + 1);
    expect(cursorRow(await press("ARROW_UP"))).toBe(first);
    expect(loaded.app.getState().inboxPage.query).toBe("");
  });

  test("o steps the sort through the columns shown and back to the latest first; O and a header click turn it round", async () => {
    const { press, click, loaded } = await threeThreads();
    const sort = () => loaded.app.getState().inboxPage.sort;
    const order = (frame: string) => [rowOf(frame, "A reply"), rowOf(frame, "Two")];
    const byPage = await press("o");
    expect(sort()).toEqual({ column: "page", direction: "ascending" });
    expect(lineWith(byPage, "Comment")).toMatch(/Page +↑/);
    const [alpha, beta] = order(byPage);
    expect(alpha).toBeLessThan(beta ?? -1);
    const reversed = await press("O");
    expect(sort()).toEqual({ column: "page", direction: "descending" });
    const [alphaAfter, betaAfter] = order(reversed);
    expect(alphaAfter).toBeGreaterThan(betaAfter ?? -1);

    for (const column of ["comment", "quote", "author", "replies", "updated"] as const) {
      await press("o");
      expect(sort()?.column).toBe(column);
    }
    const latest = await press("o");
    expect(sort()).toBeNull();
    expect(lineWith(latest, "Comment")).not.toMatch(/[↑↓]/);

    const byReplies = await click("Replies", rowOf(latest, "Comment"));
    expect(sort()).toEqual({ column: "replies", direction: "descending" });
    const [most, fewest] = order(byReplies);
    expect(most).toBeLessThan(fewest ?? -1);
    await click("Replies", rowOf(byReplies, "Comment"));
    expect(sort()).toEqual({ column: "replies", direction: "ascending" });
  });

  test("a click on a filter's tab in the header shows it", async () => {
    const { setup, loaded } = await threeThreads();
    const filter = () => loaded.app.getState().inboxPage.filter;
    for (const [tab, shown] of [
      ["Resolved", "resolved"],
      ["All", "all"],
      ["Open", "open"],
    ] as const) {
      const header = lines(setup.captureCharFrame())[0] ?? "";
      const at = columnOf(header, tab, columnOf(header, "Inbox") + "Inbox".length);
      await step(setup, () => setup.mockMouse.click(at, 0));
      expect(filter()).toBe(shown);
    }
  });

  test("the footer and help step the filters as views, with no number keys", async () => {
    const loaded = await docsProject({ pages: [{ name: "Quiet", body: "Nothing here." }] });
    const { frame, press } = await mountInbox(loaded, { width: 160, height: 60 });
    const footer = footerOf(frame);
    expect(footer).toContain("[] View");
    for (const gone of ["[] Filter", "1 Open", "2 Resolved", "3 All"]) {
      expect(footer).not.toContain(gone);
    }
    const help = await press("?");
    for (const title of ["Next view", "Previous view"]) expect(help).toContain(title);
    for (const gone of [
      "Next filter",
      "Previous filter",
      "Open threads",
      "Resolved threads",
      "All threads",
    ]) {
      expect(help).not.toContain(gone);
    }
  });

  test("a filter that hides the selected thread puts the cursor on the first row; enter goes back to the table", async () => {
    const { press, setup, loaded } = await threeThreads();
    const type = (text: string) => step(setup, () => setup.mockInput.typeText(text));
    await press("[");
    // By comment, Z to A: Two, Three, A reply.
    await press("o");
    await press("o");
    await press("O");
    const last = await press("END");
    expect(cursorLine(last)).toContain("A reply");
    await press("/");
    await until(setup, () => setup.renderer.currentFocusedEditor !== null);
    const matching = await type("beta");
    expect(cursorRow(matching)).toBe(rowOf(matching, "Comment") + 1);
    expect(cursorLine(matching)).toContain("Two");
    expect(matching).toContain("Three");
    await press("RETURN");
    await until(setup, () => setup.renderer.currentFocusedEditor === null);
    await press("o");
    expect(loaded.app.getState().inboxPage.sort?.column).toBe("quote");
    expect(loaded.app.getState().inboxPage.query).toBe("beta");
  });

  test("at 80 columns the sort skips the Quote it does not show", async () => {
    const { loaded } = await threeThreads();
    const narrow = await mountInbox(loaded, { width: 80, height: 24 });
    expect(lineWith(narrow.frame, "Comment")).not.toContain("Quote");
    for (const column of ["page", "comment", "author"] as const) {
      await narrow.press("o");
      expect(loaded.app.getState().inboxPage.sort?.column).toBe(column);
    }
  });

  test("a sort by Status keeps its column on the Open tab", async () => {
    const { press, loaded } = await threeThreads();
    await press("[");
    for (let turn = 0; turn < 6; turn++) await press("o");
    expect(loaded.app.getState().inboxPage.sort?.column).toBe("status");
    expect(lineWith(await press("]"), "Comment")).toMatch(/Status +↑/);
  });

  test("on All the sort steps through Status too, open threads first", async () => {
    const { press, setup, loaded } = await threeThreads();
    await press("[");
    for (let turn = 0; turn < 6; turn++) await press("o");
    expect(loaded.app.getState().inboxPage.sort).toEqual({
      column: "status",
      direction: "ascending",
    });
    const frame = setup.captureCharFrame();
    expect(rowOf(frame, "Three")).toBeGreaterThan(rowOf(frame, "Two"));
    expect(rowOf(frame, "Three")).toBeGreaterThan(rowOf(frame, "A reply"));
  });

  test("an empty inbox says so for each filter", async () => {
    const loaded = await docsProject({ pages: [{ name: "Quiet", body: "Nothing here." }] });
    const { frame, press } = await mountInbox(loaded, { width: 100, height: 20 });
    expect(frame).toContain("No open threads");
    expect(await press("]")).toContain("No resolved threads");
    expect(await press("]")).toContain("No threads");
    // Nothing under the cursor: enter opens nothing.
    await press("return");
    expect(screenKinds(loaded)).toEqual(["inbox"]);
  });

  test("enter opens the page with the thread active inside a closed expander, and escape comes back to the same row", async () => {
    const lines = ["Intro paragraph."];
    for (let n = 1; n <= 30; n++) lines.push("", `Line number ${n} here.`);
    lines.push("", "::: details Hidden section", "Inside closed details.", ":::");
    const body = lines.join("\n");
    const loaded = await docsProject({ pages: [{ name: "Big", body }] });
    const { handle } = loaded;
    const pageId = pageNamed(loaded.app, "Big").id;
    const hidden = await createPageThread(
      handle,
      pageId,
      [anchorFor(body, "Inside closed")],
      "Hidden note",
      "Ada",
    );
    for (let n = 1; n <= 30; n++) {
      await createPageThread(
        handle,
        pageId,
        [anchorFor(body, `number ${n} here`)],
        `Note ${n}`,
        "Ada",
      );
    }

    const { setup, press, arrow, enter, pressEscape } = await mountInbox(loaded, {
      width: 120,
      height: 16,
    });
    // The hidden thread is the oldest, so the last row: end goes there and the table scrolls.
    let frame = await press("END");
    expect(cursorLine(frame)).toContain('"Inside closed"');
    expect(frame).not.toContain('"number 30 here"');
    frame = await arrow("up");
    expect(cursorLine(frame)).toContain('"number 1 here"');
    frame = await arrow("down");
    expect(cursorLine(frame)).toContain('"Inside closed"');
    const before = frame;

    frame = await enter();
    frame = await until(setup, () => setup.captureCharFrame().includes("Hidden note"));
    expect(screenKinds(loaded)).toEqual(["inbox", "doc"]);
    expect(frame).toContain("Inside closed details.");
    expect(frame).toContain("Thread 31/31");
    expect(loaded.app.getState().inboxPage.selected).toBe(hidden.id);

    // The first escape closes the thread, the next leaves the page.
    await pressEscape();
    frame = await pressEscape();
    expect(screenKinds(loaded)).toEqual(["inbox"]);
    expect(frame).toBe(before);
  });

  test("ctrl+r picks up threads made, replied to and resolved outside", async () => {
    const body = "Outside world sentence.";
    const loaded = await docsProject({ pages: [{ name: "Sync", body }] });
    const { frame, refresh } = await mountInbox(loaded, { width: 120, height: 20 });
    expect(frame).toContain("No open threads");

    const created = await cliComment(
      loaded,
      ["create", "Sync", "--quote", "Outside world", "--body", "-", "--author", "Cli"],
      "From the CLI",
    );
    let shown = await refresh();
    expect(lineWith(shown, "From the CLI")).toContain("Cli");
    expect(lineWith(shown, "From the CLI")).toMatch(/ Cli +0 /);

    await cliComment(loaded, ["reply", String(created.id), "--body", "-"], "Reply");
    shown = await refresh();
    expect(lineWith(shown, "Reply")).toMatch(/ Anonymous +1 /);

    await cliComment(loaded, ["resolve", String(created.id)]);
    shown = await refresh();
    expect(shown).toContain("No open threads");
  });

  test("a thread resolved on the page opened from the Inbox leaves the open list", async () => {
    const body = "Resolve me here. Keep me too.";
    const loaded = await docsProject({ pages: [{ name: "Flow", body }] });
    const { handle } = loaded;
    const pageId = pageNamed(loaded.app, "Flow").id;
    await createPageThread(handle, pageId, [anchorFor(body, "Keep me")], "Stays open", "Ada");
    await createPageThread(handle, pageId, [anchorFor(body, "Resolve me")], "Will close", "Ada");

    const { setup, frame, enter, press, pressEscape } = await mountInbox(loaded, {
      width: 120,
      height: 24,
    });
    expect(cursorLine(frame)).toContain('"Resolve me"');
    await enter();
    await until(setup, () => setup.captureCharFrame().includes("Will close"));
    await press("x");
    await until(
      setup,
      () =>
        loaded.app
          .getState()
          .project?.inboxThreads?.find((thread) => thread.pageId === pageId && thread.resolved) !==
        undefined,
    );
    await pressEscape();
    const shown = await pressEscape();
    expect(screenKinds(loaded)).toEqual(["inbox"]);
    expect(shown).not.toContain('"Resolve me"');
    expect(cursorLine(shown)).toContain('"Keep me"');
  });

  test("rows come latest first", async () => {
    const body = "Older one. Newer one.";
    const loaded = await docsProject({ pages: [{ name: "Order", body }] });
    const { handle } = loaded;
    const pageId = pageNamed(loaded.app, "Order").id;
    const older = await createPageThread(handle, pageId, [anchorFor(body, "Older")], "A", "Ada");
    await Bun.sleep(5);
    await createPageThread(handle, pageId, [anchorFor(body, "Newer")], "B", "Ada");
    const { frame, refresh } = await mountInbox(loaded, { width: 120, height: 20 });
    expect(rowOf(frame, '"Newer"')).toBeLessThan(rowOf(frame, '"Older"'));
    await Bun.sleep(5);
    await replyToPageThread(handle, older.id, "Bump", "Ben");
    const shown = await refresh();
    expect(rowOf(shown, '"Older"')).toBeLessThan(rowOf(shown, '"Newer"'));
  });

  test("the cursor keeps its row through another page when its thread is filtered out", async () => {
    const body = "One two three four.";
    const loaded = await docsProject({ pages: [{ name: "Rows", body }] });
    const { handle } = loaded;
    const pageId = pageNamed(loaded.app, "Rows").id;
    for (const word of ["One", "two", "three", "four"]) {
      await createPageThread(handle, pageId, [anchorFor(body, word)], word, "Ada");
    }
    const { setup, arrow, press } = await mountInbox(loaded, { width: 120, height: 20 });
    await arrow("down");
    await arrow("down");
    const selected = loaded.app.getState().inboxPage.selected;
    if (selected === null) throw new Error("no selection");
    await resolvePageThread(handle, selected);
    await press("r", { ctrl: true });
    let frame = await until(
      setup,
      () => loaded.app.getState().project?.inboxThreads?.some((each) => each.resolved) === true,
    );
    const row = cursorRow(frame);
    await step(setup, () => loaded.app.actions.showPage("tickets"));
    await step(setup, () => loaded.app.actions.showPage("inbox"));
    frame = await until(setup, () => loaded.app.getState().project?.inboxThreads !== undefined);
    frame = await step(setup);
    expect(cursorRow(frame)).toBe(row);
  });

  test("a page deleted while the Inbox is on the stack takes its threads off it", async () => {
    const loaded = await docsProject({
      pages: [
        { name: "Keep", body: "Kept text." },
        { name: "Drop", body: "Dropped text." },
      ],
    });
    const { handle } = loaded;
    const keep = pageNamed(loaded.app, "Keep").id;
    const drop = pageNamed(loaded.app, "Drop").id;
    await createPageThread(handle, keep, [anchorFor("Kept text.", "Kept")], "K", "Ada");
    await createPageThread(handle, drop, [anchorFor("Dropped text.", "Dropped")], "D", "Ada");
    const { setup, frame } = await mountInbox(loaded, { width: 120, height: 20 });
    expect(frame).toContain('"Dropped"');
    await step(setup, () => loaded.app.actions.deletePage(drop));
    const shown = await until(
      setup,
      () => loaded.app.getState().project?.inboxThreads?.length === 1,
    );
    expect(shown).not.toContain('"Dropped"');
    expect(shown).toContain('"Kept"');
  });

  test("a thread deleted outside leaves the Inbox when the page opened from it finds it gone", async () => {
    const body = "Vanishing thread text.";
    const loaded = await docsProject({ pages: [{ name: "Gone", body }] });
    const { handle } = loaded;
    const pageId = pageNamed(loaded.app, "Gone").id;
    const thread = await createPageThread(
      handle,
      pageId,
      [anchorFor(body, "Vanishing")],
      "V",
      "Ada",
    );
    const { setup, enter, press, pressEscape } = await mountInbox(loaded, {
      width: 120,
      height: 20,
    });
    await enter();
    await until(setup, () => setup.captureCharFrame().includes("Thread 1/1"));
    await cliComment(loaded, ["delete", String(thread.id)]);
    await press("x");
    await until(setup, () => loaded.app.getState().project?.inboxThreads?.length === 0);
    const frame = await pressEscape();
    expect(screenKinds(loaded)).toEqual(["inbox"]);
    expect(frame).toContain("No open threads");
  });

  test("a thread made on a page opened from the Inbox is listed on the way back", async () => {
    const body = "Existing note. Fresh note.";
    const loaded = await docsProject({ pages: [{ name: "Make", body }] });
    const { handle } = loaded;
    const pageId = pageNamed(loaded.app, "Make").id;
    await createPageThread(handle, pageId, [anchorFor(body, "Existing")], "E", "Ada");
    const { setup, enter, pressEscape } = await mountInbox(loaded, { width: 120, height: 20 });
    await enter();
    await until(setup, () => setup.captureCharFrame().includes("Thread 1/1"));
    await step(setup, () =>
      loaded.app.actions.createPageThread(pageId, [anchorFor(body, "Fresh")], "New"),
    );
    await until(setup, () => loaded.app.getState().project?.inboxThreads?.length === 2);
    await pressEscape();
    const frame = await pressEscape();
    expect(screenKinds(loaded)).toEqual(["inbox"]);
    expect(frame).toContain('"Fresh"');
  });

  test("showing the Inbox over a page opened from it closes the page and reads the list again", async () => {
    const body = "Reread text.";
    const loaded = await docsProject({ pages: [{ name: "Again", body }] });
    const { handle } = loaded;
    const pageId = pageNamed(loaded.app, "Again").id;
    await createPageThread(handle, pageId, [anchorFor(body, "Reread")], "R", "Ada");
    const { setup, enter } = await mountInbox(loaded, { width: 120, height: 20 });
    await enter();
    await until(setup, () => setup.captureCharFrame().includes("Thread 1/1"));
    await cliComment(loaded, ["create", "Again", "--quote", "text", "--body", "-"], "Outside");
    await step(setup, () => loaded.app.actions.showPage("inbox"));
    const frame = await until(
      setup,
      () => loaded.app.getState().project?.inboxThreads?.length === 2,
    );
    expect(screenKinds(loaded)).toEqual(["inbox"]);
    expect(frame).toContain('"text"');
  });
});
