import { afterEach, describe, expect, test } from "bun:test";
import type { PageThread } from "../../../src/core/comment.ts";
import { matchQuote } from "../../../src/core/markdown/anchors.ts";
import { parsePage, segmentsOf } from "../../../src/core/markdown/segments.ts";
import {
  createPageThread,
  replyToPageThread,
  resolvePageThread,
} from "../../../src/service/comments.ts";
import type { ProjectHandle } from "../../../src/service/handle.ts";
import { writePageBody } from "../../../src/service/pages.ts";
import { shortLocalDate } from "../../../src/tui/state/ticket-table.ts";
import { ALL_COMMANDS, run as runCli } from "../../cli/harness.ts";
import { docsProject, mountDocs, pageNamed } from "../docs/helpers.tsx";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, type LoadedApp } from "../state/helpers.ts";
import { until } from "../tickets/helpers.tsx";
import { lineWith, rowOf } from "../widgets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

function anchorFor(body: string, quote: string) {
  const match = matchQuote(segmentsOf(parsePage(body)), quote);
  if (match.kind !== "matched") throw new Error(`quote not matched: ${quote} (${match.kind})`);
  return match.occurrence.anchor;
}

function handleOf(loaded: LoadedApp): ProjectHandle {
  const handle = loaded.app.getState().project?.handle;
  if (handle === undefined) throw new Error("missing handle");
  return handle;
}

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

function cursorLine(frame: string): string {
  return frame.split("\n").find((line) => line.includes("›")) ?? "";
}

describe("the Inbox page", () => {
  test("lists the threads of every page, latest first, with page, latest comment, quote where room, author, replies, status under All only, and date", async () => {
    const alphaBody = "Alpha first line.";
    const betaBody = "Beta gone soon.\n\nBeta stays.";
    const loaded = await docsProject({
      folders: ["Guides"],
      pages: [
        { name: "Alpha", body: alphaBody },
        { name: "Beta", folder: "Guides", body: betaBody },
      ],
    });
    const handle = handleOf(loaded);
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

    const { setup, frame, press } = await mountInbox(loaded, { width: 120, height: 24 });
    expect(loaded.app.getState().screens.map((screen) => screen.kind)).toEqual(["inbox"]);
    expect(frame).toContain("Inbox");
    // Open filter hides the redundant Status column.
    expect(lineWith(frame, "Page")).not.toContain("Status");
    // The resolved thread is filtered out; rows show the latest comment's first line and author.
    const alphaRow = lineWith(frame, "A reply");
    expect(alphaRow).toContain("Alpha");
    expect(alphaRow).toContain('"Alpha first"');
    expect(alphaRow).toContain("Ben");
    expect(alphaRow).toMatch(/ Ben +1 /);
    expect(alphaRow).toContain(shortLocalDate(replied.updated));
    expect(alphaRow).not.toContain("More detail");
    const detachedRow = lineWith(frame, "Two");
    expect(detachedRow).toContain("Beta");
    expect(detachedRow).toContain('Text removed "gone soon"');
    expect(detachedRow).toContain("Anonymous");
    expect(detachedRow).toMatch(/ Anonymous +0 /);
    expect(frame).not.toContain('"stays"');

    let shown = await press("2");
    expect(loaded.app.getState().inboxPage.filter).toBe("resolved");
    expect(lineWith(shown, "Page")).not.toContain("Status");
    expect(lineWith(shown, "Three")).toContain('"stays"');
    expect(shown).not.toContain("A reply");

    shown = await press("]");
    expect(loaded.app.getState().inboxPage.filter).toBe("all");
    // Status column appears only under the All filter.
    expect(lineWith(shown, "Page")).toContain("Status");
    expect(lineWith(shown, "Three")).toContain("Resolved");
    expect(lineWith(shown, "A reply")).toContain("Open");
    expect(shown).toContain('"stays"');
    expect(shown).toContain('"Alpha first"');
    expect(shown).toContain('"gone soon"');

    shown = await press("]");
    expect(loaded.app.getState().inboxPage.filter).toBe("open");
    expect(lineWith(shown, "Page")).not.toContain("Status");
    expect(shown).not.toContain('"stays"');
    shown = await press("[");
    expect(loaded.app.getState().inboxPage.filter).toBe("all");
    await press("1");
    expect(loaded.app.getState().inboxPage.filter).toBe("open");
    expect(setup.captureCharFrame()).toContain("A reply");
  });

  test("at 80 columns two detached threads on the same long page show distinct comments, and at 160 the page name is not cut", async () => {
    const pageName = "Notes for implementation";
    const body = "The first anchor.\n\nThe second anchor.";
    const loaded = await docsProject({ pages: [{ name: pageName, body }] });
    const handle = handleOf(loaded);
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

  test("an empty inbox says so for each filter", async () => {
    const loaded = await docsProject({ pages: [{ name: "Quiet", body: "Nothing here." }] });
    const { frame, press } = await mountInbox(loaded, { width: 100, height: 20 });
    expect(frame).toContain("No open threads");
    expect(await press("2")).toContain("No resolved threads");
    expect(await press("3")).toContain("No threads");
    // Nothing under the cursor: enter opens nothing.
    await press("return");
    expect(loaded.app.getState().screens.map((screen) => screen.kind)).toEqual(["inbox"]);
  });

  test("enter opens the page with the thread active inside a closed expander, and escape comes back to the same row", async () => {
    const lines = ["Intro paragraph."];
    for (let n = 1; n <= 30; n++) lines.push("", `Line number ${n} here.`);
    lines.push("", "::: details Hidden section", "Inside closed details.", ":::");
    const body = lines.join("\n");
    const loaded = await docsProject({ pages: [{ name: "Big", body }] });
    const handle = handleOf(loaded);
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
    expect(loaded.app.getState().screens.map((screen) => screen.kind)).toEqual(["inbox", "doc"]);
    expect(frame).toContain("Inside closed details.");
    expect(frame).toContain("Thread 31/31");
    expect(loaded.app.getState().inboxPage.selected).toBe(hidden.id);

    // The first escape closes the thread, the next leaves the page.
    await pressEscape();
    frame = await pressEscape();
    expect(loaded.app.getState().screens.map((screen) => screen.kind)).toEqual(["inbox"]);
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
    const handle = handleOf(loaded);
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
    expect(loaded.app.getState().screens.map((screen) => screen.kind)).toEqual(["inbox"]);
    expect(shown).not.toContain('"Resolve me"');
    expect(cursorLine(shown)).toContain('"Keep me"');
  });

  test("rows come latest first", async () => {
    const body = "Older one. Newer one.";
    const loaded = await docsProject({ pages: [{ name: "Order", body }] });
    const handle = handleOf(loaded);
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
    const handle = handleOf(loaded);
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
    const row = rowOf(frame, "›");
    await step(setup, () => loaded.app.actions.showPage("tickets"));
    await step(setup, () => loaded.app.actions.showPage("inbox"));
    frame = await until(setup, () => loaded.app.getState().project?.inboxThreads !== undefined);
    frame = await step(setup);
    expect(rowOf(frame, "›")).toBe(row);
  });

  test("a page deleted while the Inbox is on the stack takes its threads off it", async () => {
    const loaded = await docsProject({
      pages: [
        { name: "Keep", body: "Kept text." },
        { name: "Drop", body: "Dropped text." },
      ],
    });
    const handle = handleOf(loaded);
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
    const handle = handleOf(loaded);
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
    expect(loaded.app.getState().screens.map((screen) => screen.kind)).toEqual(["inbox"]);
    expect(frame).toContain("No open threads");
  });

  test("a thread made on a page opened from the Inbox is listed on the way back", async () => {
    const body = "Existing note. Fresh note.";
    const loaded = await docsProject({ pages: [{ name: "Make", body }] });
    const handle = handleOf(loaded);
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
    expect(loaded.app.getState().screens.map((screen) => screen.kind)).toEqual(["inbox"]);
    expect(frame).toContain('"Fresh"');
  });

  test("showing the Inbox over a page opened from it closes the page and reads the list again", async () => {
    const body = "Reread text.";
    const loaded = await docsProject({ pages: [{ name: "Again", body }] });
    const handle = handleOf(loaded);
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
    expect(loaded.app.getState().screens.map((screen) => screen.kind)).toEqual(["inbox"]);
    expect(frame).toContain('"text"');
  });
});
