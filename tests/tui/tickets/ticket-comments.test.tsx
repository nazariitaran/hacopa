import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import type { TicketComment } from "../../../src/core/entities/comment.ts";
import { localDateTime } from "../../../src/core/time.ts";
import { addTicketComment } from "../../../src/service/comments.ts";
import { setUserSetting } from "../../../src/service/user-settings.ts";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import { SCHEMA_VERSION } from "../../../src/store/sqlite/database.ts";
import { RESTART_NOTICE } from "../../../src/tui/state/app-state.ts";
import { ALL_COMMANDS, run as runCli } from "../../cli/harness.ts";
import { type Mounted, mountPerTest, step, wheelBurst } from "../render.ts";
import { closeHandles, type LoadedApp, topKind } from "../state/helpers.ts";
import {
  cellColours,
  columnOf,
  focusConfirm,
  lines,
  lineWith,
  rowOf,
  strayColours,
} from "../widgets/helpers.tsx";
import { cliJson, mountTickets, ticketsProject, until } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

function topTicket(loaded: LoadedApp): number | undefined {
  return loaded.app.getState().screens.at(-1)?.ticketId;
}

/** The colours of the first cell of `text` on the first line that holds it. */
function cellOf(setup: Mounted, text: string) {
  const frame = setup.captureCharFrame();
  const row = rowOf(frame, text);
  return cellColours(setup.captureSpans(), row)[columnOf(lines(frame)[row] ?? "", text)];
}

/** Opens the detail of `id` and waits until its comments have been read into state. */
async function openDetail(loaded: LoadedApp, id: number, height = 36) {
  const mounted = await mountTickets(mount, loaded, { view: "table", height });
  const { app } = loaded;
  await step(mounted.setup, () => app.actions.selectTicket(id));
  await mounted.enter();
  expect(topTicket(loaded)).toBe(id);
  const frame = await until(
    mounted.setup,
    () => app.getState().project?.ticketComments.has(id) === true,
  );
  const pressTab = (shift = false) =>
    step(mounted.setup, () =>
      mounted.setup.mockInput.pressTab(shift ? { shift: true } : undefined),
    );
  const typeText = async (text: string) => {
    let last = mounted.setup.captureCharFrame();
    for (const ch of text) {
      last = await step(mounted.setup, () => mounted.setup.mockInput.pressKey(ch));
    }
    return last;
  };
  return { ...mounted, frame, pressTab, typeText };
}

/** How many comments of ticket `id` the state holds. */
function commentCount(loaded: LoadedApp, id: number): number {
  return loaded.app.getState().project?.ticketComments.get(id)?.length ?? 0;
}

/** `hacopa ticket comment list <id> --json`. */
async function cliComments(loaded: LoadedApp, id: number): Promise<TicketComment[]> {
  return (await cliJson(loaded, ["ticket", "comment", "list", String(id)])) as TicketComment[];
}

/** Runs a ticket comment CLI command in-process against `loaded`'s data folder. */
async function cliComment(loaded: LoadedApp, args: readonly string[], stdin?: string) {
  return runCli(["ticket", "comment", ...args, "--project", loaded.fixture.name, "--json"], {
    home: loaded.fixture.env.HACOPA_HOME,
    commands: ALL_COMMANDS,
    ...(stdin === undefined ? {} : { stdin }),
  });
}

describe("the Comments section", () => {
  test("a ticket with no comments has none", async () => {
    const loaded = await ticketsProject([{ title: "Fresh ticket" }]);
    const { frame } = await openDetail(loaded, 1);
    expect(frame).not.toContain("Comments");
  });

  /** Ticket 1 with three comments: Ada's in markdown, one with no author and escapes, then Bob's. */
  async function threeComments() {
    const loaded = await ticketsProject([{ title: "Review PR", description: "Body" }]);
    const markdown = ["# Notes", "", "**Bold** and `code`", "", "- item one", "- item two"];
    const first = await addTicketComment(loaded.handle, 1, markdown.join("\n"), "Ada");
    const second = await addTicketComment(
      loaded.handle,
      1,
      "\x1b[31mred\x1b[0m and \x1b]52;c;aGk=\x07safe",
      null,
    );
    const third = await addTicketComment(loaded.handle, 1, "Clean body", "Bob");
    const detail = await openDetail(loaded, 1, 44);
    return { ...detail, loaded, comments: [first, second, third] };
  }

  test("lists the comments oldest first, each with its author and local time", async () => {
    const { frame, setup, loaded, comments } = await threeComments();
    lineWith(frame, "Comments (3)");
    for (const comment of comments) expect(frame).toContain(localDateTime(comment.created));
    expect(rowOf(frame, "Ada")).toBeLessThan(rowOf(frame, "Anonymous"));
    expect(rowOf(frame, "Anonymous")).toBeLessThan(rowOf(frame, "Bob"));
    expect(strayColours(setup.captureSpans(), loaded.app.getState().theme)).toEqual([]);
  });

  test("a comment with no author shows as Anonymous", async () => {
    const { frame } = await threeComments();
    expect(lineWith(frame, "Anonymous")).not.toContain("null");
  });

  test("renders a comment's markdown", async () => {
    const { frame } = await threeComments();
    expect(frame).toContain("Notes");
    expect(frame).toContain("Bold and code");
    expect(frame).not.toContain("**Bold**");
    expect(frame).toContain("item one");
    expect(frame).toContain("item two");
  });

  test("strips terminal escapes from a comment", async () => {
    const { frame } = await threeComments();
    expect(frame).toContain("red and safe");
    expect(frame).not.toContain("[31m");
    expect(frame).not.toContain("52;c");
    expect(frame).not.toContain("\x1b");
  });

  test("shows a block it does not know as its text", async () => {
    const loaded = await ticketsProject([{ title: "Graph" }]);
    await addTicketComment(loaded.handle, 1, "::graph", "Ada");
    const { frame } = await openDetail(loaded, 1);
    expect(frame).toContain("::graph");
  });
});

describe("focus in the detail", () => {
  /** Ticket 2, depending on 1, with two comments: Ada's, then Ben's. */
  async function twoComments() {
    const loaded = await ticketsProject([
      { title: "Base" },
      { title: "Main", description: "Description text", dependsOn: [1] },
    ]);
    await addTicketComment(loaded.handle, 2, "First comment", "Ada");
    await addTicketComment(loaded.handle, 2, "Second comment", "Ben");
    const detail = await openDetail(loaded, 2, 40);
    const selection = loaded.app.getState().theme.colours.selection;
    const selected = (text: string) => cellOf(detail.setup, text)?.bg === selection;
    return { ...detail, selected };
  }

  test("tab goes from the description to Depends on, to the newest comment, and back", async () => {
    const { pressTab, selected } = await twoComments();
    await pressTab();
    expect(selected("#1 Base")).toBe(true);
    expect(selected("Ada")).toBe(false);
    await pressTab();
    expect(selected("#1 Base")).toBe(false);
    expect(selected("Ben")).toBe(true);
    await pressTab();
    expect(selected("Ben")).toBe(false);
    expect(selected("#1 Base")).toBe(false);
  });

  test("shift+tab goes the other way: Comments, then Depends on, then the description", async () => {
    const { pressTab, selected } = await twoComments();
    await pressTab(true);
    expect(selected("Ben")).toBe(true);
    await pressTab(true);
    expect(selected("#1 Base")).toBe(true);
    expect(selected("Ben")).toBe(false);
    await pressTab(true);
    expect(selected("#1 Base")).toBe(false);
  });

  test("down goes on from a part at its end to the next and up back, neither wrapping", async () => {
    const { arrow, selected } = await twoComments();
    await arrow("down");
    expect(selected("#1 Base")).toBe(true);
    await arrow("down");
    expect(selected("Ben")).toBe(true);
    await arrow("down");
    expect(selected("Ben")).toBe(true);
    await arrow("up");
    expect(selected("Ada")).toBe(true);
    await arrow("up");
    expect(selected("#1 Base")).toBe(true);
    await arrow("up");
    expect(selected("#1 Base")).toBe(false);
    await arrow("up");
    expect(selected("#1 Base")).toBe(false);
    expect(selected("Ada")).toBe(false);
  });

  test("up and down, and k and j, move between the comments", async () => {
    const { pressTab, arrow, press, selected } = await twoComments();
    await pressTab();
    await pressTab();
    await arrow("up");
    expect(selected("Ada")).toBe(true);
    expect(selected("Ben")).toBe(false);
    await arrow("down");
    expect(selected("Ben")).toBe(true);
    await press("k");
    expect(selected("Ada")).toBe(true);
    await press("j");
    expect(selected("Ben")).toBe(true);
  });
});

describe("the composer", () => {
  test("c opens it, and esc closes it without leaving the detail", async () => {
    const loaded = await ticketsProject([{ title: "Feature" }]);
    const { press, pressEscape } = await openDetail(loaded, 1, 40);
    expect(await press("c")).toContain("New comment");
    const frame = await pressEscape();
    expect(topTicket(loaded)).toBe(1);
    expect(frame).not.toContain("New comment");
    expect(frame).not.toContain("Comments (");
  });

  test("an empty comment is refused with a notice, and the composer stays open", async () => {
    const loaded = await ticketsProject([{ title: "Feature" }]);
    const { press } = await openDetail(loaded, 1, 40);
    await press("c");
    const frame = await press("s", { ctrl: true });
    expect(loaded.app.getState().notice).toContain("cannot be empty");
    expect(loaded.app.getState().noticeKind).toBe("error");
    expect(frame).toContain("New comment");
    expect(await cliComments(loaded, 1)).toEqual([]);
  });

  test("ctrl+s posts what was typed, command keys included, under the user's name, and focuses it", async () => {
    const loaded = await ticketsProject([{ title: "Feature" }]);
    setUserSetting(loaded.fixture.env, "name", "Linus");
    expect(await loaded.app.actions.refresh()).toBe(true);
    const { setup, press, typeText } = await openDetail(loaded, 1, 40);
    await press("c");
    await typeText("check qesjk ok");
    await step(setup, () => setup.mockInput.pressKey("s", { ctrl: true }));
    const frame = await until(setup, () => commentCount(loaded, 1) === 1);
    expect(frame).not.toContain("New comment");
    lineWith(frame, "Comments (1)");
    expect(frame).toContain("Linus");
    expect(frame).toContain("check qesjk ok");
    expect(cellOf(setup, "Linus")?.bg).toBe(loaded.app.getState().theme.colours.selection);
    expect(await cliComments(loaded, 1)).toMatchObject([
      { author: "Linus", body: "check qesjk ok" },
    ]);
  });

  test("ctrl+s pressed twice at once posts one comment", async () => {
    const loaded = await ticketsProject([{ title: "No dupes" }]);
    const { setup, press, typeText } = await openDetail(loaded, 1, 36);
    await press("c");
    await typeText("Once only");
    await step(setup, () => {
      setup.mockInput.pressKey("s", { ctrl: true });
      setup.mockInput.pressKey("s", { ctrl: true });
    });
    const frame = await until(setup, () => commentCount(loaded, 1) === 1);
    expect(frame).toContain("Once only");
    expect(commentCount(loaded, 1)).toBe(1);
    expect(await cliComments(loaded, 1)).toHaveLength(1);
  });
});

describe("deleting a comment", () => {
  /** Ticket 1 with two comments, Ada's then Ben's, its detail open. */
  async function twoNotes() {
    const loaded = await ticketsProject([{ title: "Bug" }]);
    await addTicketComment(loaded.handle, 1, "First note", "Ada");
    await addTicketComment(loaded.handle, 1, "Second note", "Ben");
    const detail = await openDetail(loaded, 1, 40);
    /** Confirms the open delete dialog, then frames until `left` comments remain. */
    const confirm = async (left: number) => {
      expect(topKind(loaded)).toBe("dialog");
      await focusConfirm(detail.setup);
      await detail.enter();
      return until(detail.setup, () => commentCount(loaded, 1) === left);
    };
    return { ...detail, loaded, confirm };
  }

  test("delete on the description asks to delete the ticket, not a comment", async () => {
    const { press, pressEscape, loaded } = await twoNotes();
    expect(await press("DELETE")).toContain("Delete #1 ");
    await pressEscape();
    expect(topTicket(loaded)).toBe(1);
    expect(commentCount(loaded, 1)).toBe(2);
  });

  test("backspace on a comment asks first, and esc keeps it", async () => {
    const { pressTab, press, pressEscape, loaded } = await twoNotes();
    await pressTab();
    const frame = await press("BACKSPACE");
    expect(topKind(loaded)).toBe("dialog");
    expect(frame).toContain("Delete comment");
    expect(frame).toContain("Delete this comment?");
    await pressEscape();
    expect(topTicket(loaded)).toBe(1);
    expect(commentCount(loaded, 1)).toBe(2);
  });

  test("confirming deletes the comment under the cursor, and the CLI agrees", async () => {
    const { pressTab, press, arrow, confirm, loaded } = await twoNotes();
    await pressTab();
    await arrow("up");
    await press("DELETE");
    const frame = await confirm(1);
    lineWith(frame, "Comments (1)");
    expect(frame).not.toContain("First note");
    expect(frame).toContain("Second note");
    expect((await cliComments(loaded, 1)).map((each) => each.body)).toEqual(["Second note"]);
  });

  test("deleting the last comment takes the Comments section away", async () => {
    const { pressTab, press, confirm, loaded } = await twoNotes();
    await pressTab();
    await press("DELETE");
    await confirm(1);
    await press("DELETE");
    const frame = await confirm(0);
    expect(frame).not.toContain("Comments (");
    expect(await cliComments(loaded, 1)).toEqual([]);
  });

  test("deleting the newest comment leaves the cursor on the one before it, even after a newer one arrives", async () => {
    const loaded = await ticketsProject([{ title: "Bug" }]);
    for (const body of ["First note", "Second note", "Third note"]) {
      await addTicketComment(loaded.handle, 1, body, "Ada");
    }
    const { setup, pressTab, press, enter, refresh } = await openDetail(loaded, 1, 40);
    const deleteFocused = async (left: number) => {
      await press("DELETE");
      expect(topKind(loaded)).toBe("dialog");
      await focusConfirm(setup);
      await enter();
      return until(setup, () => commentCount(loaded, 1) === left);
    };

    await pressTab();
    await deleteFocused(2);
    const added = await cliComment(
      loaded,
      ["add", "1", "--body", "-", "--author", "Ben"],
      "Fourth note",
    );
    expect(added.exitCode).toBe(0);
    lineWith(await refresh(), "Comments (3)");

    const frame = await deleteFocused(2);
    expect(frame).toContain("First note");
    expect(frame).not.toContain("Second note");
    expect(frame).toContain("Fourth note");
  });
});

describe("comments written elsewhere", () => {
  test("ctrl+r shows a comment added through the CLI, and not before", async () => {
    const loaded = await ticketsProject([{ title: "Sync test" }]);
    const { frame: initial, refresh } = await openDetail(loaded, 1, 40);
    expect(initial).not.toContain("Comments (");
    const added = await cliComment(
      loaded,
      ["add", "1", "--body", "-", "--author", "CLIUser"],
      "From outside",
    );
    expect(added.exitCode).toBe(0);
    expect(loaded.app.getState().project?.ticketComments.get(1)).toEqual([]);
    const frame = await refresh();
    lineWith(frame, "Comments (1)");
    expect(frame).toContain("CLIUser");
    expect(frame).toContain("From outside");
  });

  test("ctrl+r drops a comment deleted through the CLI", async () => {
    const loaded = await ticketsProject([{ title: "Sync test" }]);
    const existing = await addTicketComment(loaded.handle, 1, "From outside", "CLIUser");
    const { frame: initial, refresh } = await openDetail(loaded, 1, 40);
    expect(initial).toContain("From outside");
    const removed = await cliComment(loaded, ["delete", String(existing.id)]);
    expect(removed.exitCode).toBe(0);
    const frame = await refresh();
    expect(frame).not.toContain("Comments (");
    expect(frame).not.toContain("From outside");
  });
});

describe("a database from a newer hacopa", () => {
  /** Ticket 1 with one comment, its detail open, then the database stamped one version newer. */
  async function newerDatabase() {
    const loaded = await ticketsProject([{ title: "Read only" }]);
    await addTicketComment(loaded.handle, 1, "Keep me", "Ada");
    const detail = await openDetail(loaded, 1, 40);
    const db = new Database(projectDatabasePath(loaded.fixture.id, loaded.fixture.env));
    try {
      db.run(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    } finally {
      db.close();
    }
    return { ...detail, loaded };
  }

  test("refuses a comment posted by key, and says to restart", async () => {
    const { setup, press, typeText, loaded } = await newerDatabase();
    await press("c");
    await typeText("Blocked");
    await step(setup, () => setup.mockInput.pressKey("s", { ctrl: true }));
    await until(setup, () => loaded.app.getState().notice === RESTART_NOTICE);
    expect(loaded.app.getState().readOnly).toBe(true);
    expect(commentCount(loaded, 1)).toBe(1);
  });

  test("refuses a comment deleted by key, and keeps it", async () => {
    const { setup, pressTab, press, enter, loaded } = await newerDatabase();
    await pressTab();
    await press("DELETE");
    expect(topKind(loaded)).toBe("dialog");
    await focusConfirm(setup);
    await enter();
    const frame = await until(setup, () => loaded.app.getState().notice === RESTART_NOTICE);
    expect(loaded.app.getState().readOnly).toBe(true);
    expect(commentCount(loaded, 1)).toBe(1);
    expect(frame).toContain("Keep me");
  });
});

describe("scrolling", () => {
  test("a comment taller than the section scrolls by row, by key and by the wheel", async () => {
    const loaded = await ticketsProject([{ title: "Long discussion", description: "Short" }]);
    for (let i = 1; i <= 8; i++) {
      await addTicketComment(loaded.handle, 1, `Note number ${i}`, `User${i}`);
    }
    const tallBody = Array.from(
      { length: 14 },
      (_, i) => `- tall line ${String(i + 1).padStart(2, "0")}`,
    ).join("\n");
    await addTicketComment(loaded.handle, 1, tallBody, "TallAuthor");

    const { frame, setup, pressTab, arrow, press } = await openDetail(loaded, 1, 28);
    lineWith(frame, "Comments (9)");
    // It opens on the newest, whose header stays at the top since it is taller than the section.
    expect(frame).toContain("TallAuthor");
    expect(frame).not.toContain("User1");

    await pressTab();
    expect(await press("HOME")).toContain("User1");
    let scrolled = await press("END");
    expect(scrolled).toContain("TallAuthor");
    expect(scrolled).toContain("tall line 01");
    expect(scrolled).not.toContain("tall line 14");

    const commentRow = rowOf(scrolled, "TallAuthor");
    for (let i = 0; i < 6; i++) scrolled = await arrow("down");
    scrolled = await wheelBurst(setup, 10, commentRow, "down", 10);
    expect(scrolled).toContain("tall line 14");

    const back = await press("HOME");
    expect(back).toContain("User1");
    expect(back).not.toContain("tall line 14");
  });
});

describe("the composer at 80 columns", () => {
  /** Ticket 1 with a 30-line description, its detail at 80x24 with the composer open. */
  async function compactComposer() {
    const body = Array.from(
      { length: 30 },
      (_, i) => `- desc line ${String(i + 1).padStart(2, "0")}`,
    ).join("\n");
    const loaded = await ticketsProject([{ title: "Compact", description: body }]);
    const mounted = await mountTickets(mount, loaded, { view: "table", width: 80, height: 24 });
    await mounted.enter();
    await until(mounted.setup, () => loaded.app.getState().project?.ticketComments.has(1) === true);
    const opened = await mounted.press("c");
    return { ...mounted, loaded, opened, descRow: rowOf(opened, "desc line 01") };
  }

  test("at 80x24 the description shows beside the open composer", async () => {
    const { opened } = await compactComposer();
    expect(opened).toContain("New comment");
    expect(opened).toContain("┌─Description");
    expect(opened).toContain("desc line 01");
    expect(opened).toContain("desc line 02");
  });

  test("the wheel scrolls the description while the composer stays open", async () => {
    const { setup, opened, descRow } = await compactComposer();
    let scrolled = opened;
    for (let i = 0; i < 3; i++) {
      scrolled = await step(setup, () => setup.mockMouse.scroll(10, descRow, "down"));
    }
    expect(scrolled).toContain("New comment");
    expect(scrolled).not.toContain("desc line 01");
  });

  test("a click on the description focuses it for the keys and keeps the draft", async () => {
    const { setup, arrow, descRow } = await compactComposer();
    await step(setup, () => setup.mockMouse.click(10, descRow));
    const afterKey = await arrow("down");
    expect(afterKey).toContain("New comment");
    expect(afterKey).toContain("desc line 05");
  });

  test("tab goes from the description to the composer and from the composer back", async () => {
    const { setup, arrow, descRow } = await compactComposer();
    await step(setup, () => setup.mockMouse.click(10, descRow));
    await arrow("down");
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.typeText("draft"));
    expect(setup.captureCharFrame()).toContain("draft");
    await step(setup, () => setup.mockInput.pressTab());
    expect(await arrow("down")).toContain("desc line 06");
  });

  test("up on the composer's first line goes to the part above, keeping the draft", async () => {
    const { setup, arrow } = await compactComposer();
    await step(setup, () => setup.mockInput.typeText("draft"));
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();
    await arrow("up");
    expect(setup.renderer.currentFocusedEditor).toBeNull();
    expect(await arrow("down")).toContain("desc line 02");
    expect(setup.captureCharFrame()).toContain("draft");
  });

  test("esc on the description closes the composer and stays on the detail", async () => {
    const { setup, pressEscape, loaded, descRow } = await compactComposer();
    await step(setup, () => setup.mockMouse.click(10, descRow));
    const frame = await pressEscape();
    expect(topTicket(loaded)).toBe(1);
    expect(frame).not.toContain("New comment");
  });

  test("with dependencies and a comment, at 80x24 and 80x27, the description and the composer both show", async () => {
    const body = Array.from({ length: 10 }, (_, i) => `- line ${i + 1}`).join("\n");
    const loaded = await ticketsProject([
      { title: "Dep 1" },
      { title: "Dep 2" },
      { title: "Dep 3" },
      { title: "Main", description: body, dependsOn: [1, 2, 3] },
    ]);
    await addTicketComment(loaded.handle, 4, "Existing note", "Ada");
    for (const height of [24, 27]) {
      const mounted = await mountTickets(mount, loaded, { view: "table", width: 80, height });
      await step(mounted.setup, () => loaded.app.actions.selectTicket(4));
      await mounted.enter();
      await until(
        mounted.setup,
        () => loaded.app.getState().project?.ticketComments.has(4) === true,
      );
      const opened = await mounted.press("c");
      expect(opened).toContain("┌─Description");
      expect(opened).toContain("line 1");
      expect(opened).toContain("line 2");
      expect(opened).toContain("New comment");
      expect(opened).toContain("Write a comment…");
    }
  });

  test("at 80x16 the composer, a comment and the description all show", async () => {
    const loaded = await ticketsProject([
      { title: "Dep" },
      { title: "Main", description: "Body line", dependsOn: [1] },
    ]);
    await addTicketComment(loaded.handle, 2, "Existing note", "Ada");
    const mounted = await mountTickets(mount, loaded, { view: "table", width: 80, height: 16 });
    await step(mounted.setup, () => loaded.app.actions.selectTicket(2));
    await mounted.enter();
    await until(mounted.setup, () => loaded.app.getState().project?.ticketComments.has(2) === true);
    const opened = await mounted.press("c");
    expect(opened).toContain("Body line");
    expect(opened).toContain("Ada");
    expect(opened).toContain("Write a comment…");
  });
});
