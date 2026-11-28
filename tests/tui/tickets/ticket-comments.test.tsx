import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import type { TicketComment } from "../../../src/core/comment.ts";
import { localDateTime } from "../../../src/core/local-time.ts";
import { addTicketComment } from "../../../src/service/comments.ts";
import { setUserSetting } from "../../../src/service/user-settings.ts";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import { SCHEMA_VERSION } from "../../../src/store/sqlite/database.ts";
import { RESTART_NOTICE } from "../../../src/tui/state/app-state.ts";
import { ALL_COMMANDS, run as runCli } from "../../cli/harness.ts";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { closeHandles, type LoadedApp } from "../state/helpers.ts";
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

function topKind(loaded: LoadedApp): string | undefined {
  return loaded.app.getState().screens.at(-1)?.kind;
}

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

/** Runs a ticket comment CLI command in-process against `loaded`'s data folder. */
async function cliComment(loaded: LoadedApp, args: readonly string[], stdin?: string) {
  return runCli(["ticket", "comment", ...args, "--project", loaded.fixture.name, "--json"], {
    home: loaded.fixture.env.HACOPA_HOME,
    commands: ALL_COMMANDS,
    ...(stdin === undefined ? {} : { stdin }),
  });
}

describe("ticket comments in Ticket Detail", () => {
  test("a ticket with no comments has no Comments section", async () => {
    const loaded = await ticketsProject([{ title: "Fresh ticket" }]);
    const { frame } = await openDetail(loaded, 1);
    expect(frame).not.toContain("Comments");
  });

  test("renders chronological markdown comments with author, Anonymous fallback, local time, and escape sanitization", async () => {
    const loaded = await ticketsProject([{ title: "Review PR", description: "Body" }]);
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing project handle");
    const first = await addTicketComment(
      handle,
      1,
      ["# Notes", "", "**Bold** and `code`", "", "- item one", "- item two"].join("\n"),
      "Ada",
    );
    const second = await addTicketComment(
      handle,
      1,
      "\x1b[31mred\x1b[0m and \x1b]52;c;aGk=\x07safe",
      null,
    );
    const third = await addTicketComment(handle, 1, "Clean body", "Bob");

    const { frame, setup } = await openDetail(loaded, 1, 44);
    expect(lineWith(frame, "Comments (3)")).toBeDefined();
    expect(frame).toContain("Ada");
    expect(frame).toContain(localDateTime(first.created));
    expect(frame).toContain("Notes");
    expect(frame).toContain("Bold and code");
    expect(frame).not.toContain("**Bold**");
    expect(frame).toContain("item one");
    expect(frame).toContain("item two");

    expect(frame).toContain("Anonymous");
    expect(frame).toContain(localDateTime(second.created));
    expect(frame).toContain("red and safe");
    expect(frame).not.toContain("[31m");
    expect(frame).not.toContain("52;c");
    expect(frame).not.toContain("\x1b");

    expect(frame).toContain("Bob");
    expect(frame).toContain(localDateTime(third.created));
    expect(rowOf(frame, "Ada")).toBeLessThan(rowOf(frame, "Anonymous"));
    expect(rowOf(frame, "Anonymous")).toBeLessThan(rowOf(frame, "Bob"));

    const theme = loaded.app.getState().theme;
    expect(strayColours(setup.captureSpans(), theme)).toEqual([]);
  });

  test("tab and shift+tab cycle cleanly across Description, Depends on, and Comments, and arrows / j / k move focus", async () => {
    const loaded = await ticketsProject([
      { title: "Base" },
      { title: "Main", description: "Description text", dependsOn: [1] },
    ]);
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing project handle");
    await addTicketComment(handle, 2, "First comment", "Ada");
    await addTicketComment(handle, 2, "Second comment", "Ben");

    const { setup, pressTab, arrow, press } = await openDetail(loaded, 2, 40);
    const selection = loaded.app.getState().theme.colours.selection;

    // Description -> Depends on
    await pressTab();
    expect(cellOf(setup, "#1 Base")?.bg).toBe(selection);
    expect(cellOf(setup, "Ada")?.bg).not.toBe(selection);

    // Depends on -> Comments, which opens on the newest
    await pressTab();
    expect(cellOf(setup, "#1 Base")?.bg).not.toBe(selection);
    expect(cellOf(setup, "Ben")?.bg).toBe(selection);

    // Navigate comments with down/up and j/k
    await arrow("up");
    expect(cellOf(setup, "Ada")?.bg).toBe(selection);
    expect(cellOf(setup, "Ben")?.bg).not.toBe(selection);
    await arrow("down");
    expect(cellOf(setup, "Ben")?.bg).toBe(selection);
    await press("k");
    expect(cellOf(setup, "Ada")?.bg).toBe(selection);
    await press("j");
    expect(cellOf(setup, "Ben")?.bg).toBe(selection);
    await press("k");

    // Comments -> Description
    await pressTab();
    expect(cellOf(setup, "Ada")?.bg).not.toBe(selection);

    // shift+tab: Description -> Comments -> Depends on -> Description
    await pressTab(true);
    expect(cellOf(setup, "Ada")?.bg).toBe(selection);
    await pressTab(true);
    expect(cellOf(setup, "#1 Base")?.bg).toBe(selection);
    await pressTab(true);
    expect(cellOf(setup, "#1 Base")?.bg).not.toBe(selection);
  });

  test("c opens inline composer, letters type into body, empty body is refused, ctrl+s posts with user name, esc cancels without popping", async () => {
    const loaded = await ticketsProject([{ title: "Feature" }]);
    setUserSetting(loaded.fixture.env, "name", "Linus");
    expect(await loaded.app.actions.refresh()).toBe(true);

    const { setup, press, pressEscape, typeText } = await openDetail(loaded, 1, 40);

    // Open composer with c
    let frame = await press("c");
    expect(frame).toContain("New comment");

    // Empty submit is refused with a notice
    frame = await step(setup, () => setup.mockInput.pressKey("s", { ctrl: true }));
    expect(loaded.app.getState().notice).toContain("cannot be empty");
    expect(loaded.app.getState().noticeKind).toBe("error");
    expect(frame).toContain("New comment");

    // Cancel with escape does NOT pop Ticket Detail
    frame = await pressEscape();
    expect(topTicket(loaded)).toBe(1);
    expect(frame).not.toContain("New comment");
    expect(frame).not.toContain("Comments (");

    // Re-open, type letters including command keys (c, q, e, s, j, k), and submit with ctrl+s
    await press("c");
    await typeText("check qesjk ok");
    await step(setup, () => setup.mockInput.pressKey("s", { ctrl: true }));
    frame = await until(
      setup,
      () => (loaded.app.getState().project?.ticketComments.get(1)?.length ?? 0) === 1,
    );
    expect(frame).not.toContain("New comment");
    expect(lineWith(frame, "Comments (1)")).toBeDefined();
    expect(frame).toContain("Linus");
    expect(frame).toContain("check qesjk ok");

    // Focus moved to the newly created comment
    const selection = loaded.app.getState().theme.colours.selection;
    expect(cellOf(setup, "Linus")?.bg).toBe(selection);

    // CLI agrees
    const fromCli = (await cliJson(loaded, ["ticket", "comment", "list", "1"])) as TicketComment[];
    expect(fromCli).toHaveLength(1);
    expect(fromCli[0]?.author).toBe("Linus");
    expect(fromCli[0]?.body).toBe("check qesjk ok");
  });

  test("delete and backspace on a focused comment ask confirmation; cancel keeps it and confirm deletes it", async () => {
    const loaded = await ticketsProject([{ title: "Bug" }]);
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing project handle");
    await addTicketComment(handle, 1, "First note", "Ada");
    await addTicketComment(handle, 1, "Second note", "Ben");

    const { setup, pressTab, press, pressEscape, enter, arrow } = await openDetail(loaded, 1, 40);

    // While Description is focused, delete asks to delete the ticket, not a comment
    let frame = await press("DELETE");
    expect(frame).toContain("Delete #1 ");
    await pressEscape();
    expect(topTicket(loaded)).toBe(1);

    // Move focus to Comments
    await pressTab();

    // Cancel comment deletion via escape
    frame = await press("BACKSPACE");
    expect(topKind(loaded)).toBe("dialog");
    expect(frame).toContain("Delete comment");
    expect(frame).toContain("Delete this comment?");
    await pressEscape();
    expect(topTicket(loaded)).toBe(1);
    expect(loaded.app.getState().project?.ticketComments.get(1)).toHaveLength(2);

    // Confirm deletion of first comment
    await arrow("up");
    await press("DELETE");
    expect(topKind(loaded)).toBe("dialog");
    await focusConfirm(setup);
    await enter();
    frame = await until(
      setup,
      () => (loaded.app.getState().project?.ticketComments.get(1)?.length ?? 0) === 1,
    );
    expect(lineWith(frame, "Comments (1)")).toBeDefined();
    expect(frame).not.toContain("First note");
    expect(frame).toContain("Second note");

    // Delete last remaining comment -> returns to empty state
    await press("DELETE");
    await focusConfirm(setup);
    await enter();
    frame = await until(
      setup,
      () => (loaded.app.getState().project?.ticketComments.get(1)?.length ?? 0) === 0,
    );
    expect(frame).not.toContain("Comments (");

    // CLI agrees
    const fromCli = (await cliJson(loaded, ["ticket", "comment", "list", "1"])) as TicketComment[];
    expect(fromCli).toEqual([]);
  });

  test("ctrl+r refresh picks up comments added and deleted outside via CLI", async () => {
    const loaded = await ticketsProject([{ title: "Sync test" }]);
    const { frame: initial, refresh } = await openDetail(loaded, 1, 40);
    expect(initial).not.toContain("Comments (");

    // Add comment outside via CLI
    const added = await cliComment(
      loaded,
      ["add", "1", "--body", "-", "--author", "CLIUser"],
      "From outside",
    );
    expect(added.exitCode).toBe(0);
    const created = JSON.parse(added.stdout) as TicketComment;

    // Not shown before refresh
    expect(loaded.app.getState().project?.ticketComments.get(1)).toEqual([]);

    // Refresh picks it up
    const afterAdd = await refresh();
    expect(lineWith(afterAdd, "Comments (1)")).toBeDefined();
    expect(afterAdd).toContain("CLIUser");
    expect(afterAdd).toContain("From outside");

    // Delete outside via CLI and refresh
    const removed = await cliComment(loaded, ["delete", String(created.id)]);
    expect(removed.exitCode).toBe(0);
    const afterDelete = await refresh();
    expect(afterDelete).not.toContain("Comments (");
    expect(afterDelete).not.toContain("From outside");
  });

  test("respects read-only mode when database schema version is newer", async () => {
    const loaded = await ticketsProject([{ title: "Read only" }]);
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing project handle");
    const existing = await addTicketComment(handle, 1, "Keep me", "Ada");
    await openDetail(loaded, 1, 40);

    // Bump database user_version to simulate a newer hacopa
    const db = new Database(projectDatabasePath(loaded.fixture.id, loaded.fixture.env));
    try {
      db.run(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    } finally {
      db.close();
    }

    expect(await loaded.app.actions.addTicketComment(1, "Blocked")).toBeUndefined();
    expect(loaded.app.getState().readOnly).toBe(true);
    expect(loaded.app.getState().notice).toBe(RESTART_NOTICE);
    expect(await loaded.app.actions.deleteTicketComment(1, existing.id)).toBeUndefined();
    expect(loaded.app.getState().project?.ticketComments.get(1)).toHaveLength(1);
  });

  test("scrolls by terminal row for overflowing comment lists and tall multi-line comments, and renders unknown one-line blocks", async () => {
    const loaded = await ticketsProject([{ title: "Long discussion", description: "Short" }]);
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing project handle");
    for (let i = 1; i <= 8; i++) {
      await addTicketComment(handle, 1, `Note number ${i}`, `User${i}`);
    }
    const tallBody = [
      "::graph",
      ...Array.from({ length: 14 }, (_, i) => `- tall line ${String(i + 1).padStart(2, "0")}`),
    ].join("\n");
    await addTicketComment(handle, 1, tallBody, "TallAuthor");

    const { frame, setup, pressTab, arrow, press } = await openDetail(loaded, 1, 28);
    expect(lineWith(frame, "Comments (9)")).toBeDefined();
    // It opens on the newest, whose header stays at the top since it is taller than the section.
    expect(frame).toContain("TallAuthor");
    expect(frame).not.toContain("User1");

    // Focus Comments, go to the first and back to the last (tall) comment
    await pressTab();
    expect(await press("HOME")).toContain("User1");
    let scrolled = await press("END");
    expect(scrolled).toContain("TallAuthor");
    expect(scrolled).toContain("::graph");
    expect(scrolled).toContain("tall line 01");
    expect(scrolled).not.toContain("tall line 14");

    // Scroll down within the tall comment via arrow down and mouse wheel to reveal its bottom lines
    const commentRow = rowOf(scrolled, "TallAuthor");
    for (let i = 0; i < 6; i++) {
      scrolled = await arrow("down");
    }
    for (let i = 0; i < 10; i++) {
      scrolled = await step(setup, () => setup.mockMouse.scroll(10, commentRow, "down"));
    }
    expect(scrolled).toContain("tall line 14");

    // Jump back to the top comment
    const back = await press("HOME");
    expect(back).toContain("User1");
    expect(back).not.toContain("tall line 14");
  });

  test("at 80x24 with the composer open, the description stays visible and scrollable", async () => {
    const body = Array.from(
      { length: 30 },
      (_, i) => `- desc line ${String(i + 1).padStart(2, "0")}`,
    ).join("\n");
    const loaded = await ticketsProject([{ title: "Compact", description: body }]);
    const mounted = await mountTickets(mount, loaded, { view: "table", width: 80, height: 24 });
    const { setup, press, arrow } = mounted;
    await mounted.enter();
    await until(setup, () => loaded.app.getState().project?.ticketComments.has(1) === true);

    const opened = await press("c");
    expect(opened).toContain("New comment");
    expect(opened).toContain("┌─Description");
    expect(opened).toContain("desc line 01");
    expect(opened).toContain("desc line 02");

    // Mouse wheel scrolls the description while the composer stays open.
    const descRow = rowOf(opened, "desc line 01");
    let scrolled = opened;
    for (let i = 0; i < 3; i++) {
      scrolled = await step(setup, () => setup.mockMouse.scroll(10, descRow, "down"));
    }
    expect(scrolled).toContain("New comment");
    expect(scrolled).not.toContain("desc line 01");

    // Clicking the description focuses it for keyboard scrolling without discarding the draft.
    await step(setup, () => setup.mockMouse.click(10, descRow));
    const afterKey = await arrow("down");
    expect(afterKey).toContain("New comment");
    expect(afterKey).toContain("desc line 05");

    // Tab cycles back to the composer, and tab from inside the composer leaves it to Description.
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.typeText("draft"));
    expect(setup.captureCharFrame()).toContain("draft");
    await step(setup, () => setup.mockInput.pressTab());
    expect(await arrow("down")).toContain("desc line 06");

    // Escape while on Description with the composer open cancels the composer without popping detail.
    const afterEsc = await mounted.pressEscape();
    expect(topTicket(loaded)).toBe(1);
    expect(afterEsc).not.toContain("New comment");
  });

  test("at 80x24 and 80x27 with dependencies and existing comments, opening the composer keeps both description and composer visible", async () => {
    const body = Array.from({ length: 10 }, (_, i) => `- line ${i + 1}`).join("\n");
    const loaded = await ticketsProject([
      { title: "Dep 1" },
      { title: "Dep 2" },
      { title: "Dep 3" },
      { title: "Main", description: body, dependsOn: [1, 2, 3] },
    ]);
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing project handle");
    await addTicketComment(handle, 4, "Existing note", "Ada");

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

  test("on a short screen the composer, a comment and the description all show", async () => {
    const loaded = await ticketsProject([
      { title: "Dep" },
      { title: "Main", description: "Body line", dependsOn: [1] },
    ]);
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing project handle");
    await addTicketComment(handle, 2, "Existing note", "Ada");
    const mounted = await mountTickets(mount, loaded, { view: "table", width: 80, height: 16 });
    await step(mounted.setup, () => loaded.app.actions.selectTicket(2));
    await mounted.enter();
    await until(mounted.setup, () => loaded.app.getState().project?.ticketComments.has(2) === true);
    const opened = await mounted.press("c");
    expect(opened).toContain("Body line");
    expect(opened).toContain("Ada");
    expect(opened).toContain("Write a comment…");
  });

  test("rapid double ctrl+s posts only one comment", async () => {
    const loaded = await ticketsProject([{ title: "No dupes" }]);
    const { setup, press, typeText } = await openDetail(loaded, 1, 36);
    await press("c");
    await typeText("Once only");
    await step(setup, () => {
      setup.mockInput.pressKey("s", { ctrl: true });
      setup.mockInput.pressKey("s", { ctrl: true });
    });
    const frame = await until(
      setup,
      () => (loaded.app.getState().project?.ticketComments.get(1)?.length ?? 0) === 1,
    );
    expect(frame).toContain("Once only");
    expect(loaded.app.getState().project?.ticketComments.get(1)).toHaveLength(1);
    const fromCli = (await cliJson(loaded, ["ticket", "comment", "list", "1"])) as TicketComment[];
    expect(fromCli).toHaveLength(1);
  });
});
