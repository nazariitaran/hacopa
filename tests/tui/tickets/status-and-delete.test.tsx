import { afterEach, describe, expect, test } from "bun:test";
import type { NewTicket, TicketRecord } from "../../../src/core/ticket.ts";
import type { TicketView } from "../../../src/tui/state/tickets.ts";
import { BACKLOG_EMPTY } from "../../../src/tui/tickets/backlog-view.tsx";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, databaseHash, type LoadedApp } from "../state/helpers.ts";
import { columnOf, focusedButton, lines, lineWith, rowOf } from "../widgets/helpers.tsx";
import {
  cliJson,
  cliRankOrder,
  mountTickets,
  rankOrder,
  selectedId,
  spread,
  ticketsProject,
  until,
} from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

/** The default statuses, in order: the picker lists them so. */
const STATUSES = ["Backlog", "To do", "In progress", "Done"];

/** The ids on the cards under each named board header, top to bottom. */
function columnsOf(frame: string, names: readonly string[]): number[][] {
  const all = lines(frame);
  const row = all.findIndex((line) => names.every((name) => line.includes(` ${name}`)));
  const header = all[row] ?? "";
  const starts = names.map((name) => columnOf(header, ` ${name}`) - 1);
  return names.map((_, index) =>
    all.slice(row + 1).flatMap((line) => {
      const cells = [...line].slice(starts[index], starts[index + 1]).join("");
      return [...cells.matchAll(/#(\d+)/g)].map((match) => Number(match[1]));
    }),
  );
}

/** The id on the board card under the cursor. */
function boardCursor(frame: string): number {
  return Number(/› #(\d+)/.exec(lineWith(frame, "› #"))?.[1]);
}

async function cliTicket(loaded: LoadedApp, id: number): Promise<TicketRecord> {
  return (await cliJson(loaded, ["ticket", "show", String(id)])) as TicketRecord;
}

async function ticketsPage(
  tickets: readonly NewTicket[],
  options: { view?: TicketView; height?: number } = {},
) {
  const loaded = await ticketsProject(tickets);
  const page = await mountTickets(mount, loaded, { width: 120, height: 40, ...options });
  const { app } = loaded;
  const { setup } = page;
  const held = (id: number) => app.getState().project?.tickets.find((each) => each.id === id);
  /** Frames until the state's tickets are new: a service call ends after the key that starts it. */
  const written = (run: () => Promise<unknown>) => async () => {
    const before = app.getState().project?.tickets;
    await run();
    return until(setup, () => app.getState().project?.tickets !== before);
  };
  /** Opens the picker on `id` with `s`, moves to `status` and chooses it with `enter`. */
  const changeStatus = async (id: number, status: string) => {
    const frame = await page.press("s");
    expect(lineWith(frame, `#${id} `)).toBeDefined();
    const from = STATUSES.indexOf(held(id)?.status ?? "");
    const to = STATUSES.indexOf(status);
    for (let at = from; at < to; at++) await page.arrow("down");
    for (let at = from; at > to; at--) await page.arrow("up");
    return written(page.enter)();
  };
  const pressDelete = (key: "DELETE" | "BACKSPACE" = "DELETE") =>
    step(setup, () => setup.mockInput.pressKey(key));
  /** The delete dialog's own `Delete` button, focused as it opens. */
  const confirmDelete = written(async () => {
    expect(focusedButton(setup)).toBe("[ Delete ]");
    await page.enter();
  });
  return { ...loaded, ...page, held, changeStatus, pressDelete, confirmDelete };
}

describe("change status", () => {
  test("on the board: the ticket is in its new column, still under the cursor, and the CLI agrees", async () => {
    const page = await ticketsPage(spread(3, ["To do"]));
    const { ids, arrow, changeStatus } = page;
    const [first = -1, id = -1, third = -1] = ids;
    await arrow("down");
    const frame = await changeStatus(id, "In progress");
    expect(columnsOf(frame, ["To do", "In progress"])).toEqual([[first, third], [id]]);
    expect(boardCursor(frame)).toBe(id);
    expect(selectedId(page.app)).toBe(id);
    expect((await cliTicket(page, id)).status).toBe("In progress");
    expect(frame).toContain(`ticket ${id} is now in In progress`);
  });

  test("on the table sorted by status: the row moves with its new status, the cursor on it, and the CLI agrees", async () => {
    const page = await ticketsPage(spread(3, ["To do"]), { view: "table" });
    const { ids, press, changeStatus, app } = page;
    const id = ids[0] ?? -1;
    // From rank order, `o` sorts by id, then title, then status.
    for (let turn = 0; turn < 3; turn++) await press("o");
    expect(app.getState().ticketTable.sort).toEqual({ column: "status", direction: "ascending" });
    const rowsOf = (frame: string) =>
      ["Ticket 1", "Ticket 2", "Ticket 3"].map((title) => rowOf(frame, title));
    const [first = 0, second = 0, third = 0] = rowsOf(page.setup.captureCharFrame());
    expect(first).toBeLessThan(second);
    expect(lineWith(page.setup.captureCharFrame(), "›")).toContain("Ticket 1");
    const frame = await changeStatus(id, "Done");
    expect(rowsOf(frame)).toEqual([third, first, second]);
    expect(lineWith(frame, "Ticket 1")).toContain("Done");
    expect(lineWith(frame, "›")).toContain("Ticket 1");
    expect(selectedId(app)).toBe(id);
    expect((await cliTicket(page, id)).status).toBe("Done");
  });

  test("on the backlog: the ticket leaves the list, the next one is selected, and the CLI agrees", async () => {
    const page = await ticketsPage(spread(4, ["Backlog", "To do", "Backlog", "Backlog"]), {
      view: "backlog",
    });
    const { ids, changeStatus, app } = page;
    const [first = -1, , third = -1] = ids;
    const frame = await changeStatus(first, "To do");
    expect(frame).not.toContain("Ticket 1 ");
    expect(selectedId(app)).toBe(third);
    expect(lineWith(frame, "›")).toContain("Ticket 3");
    expect((await cliTicket(page, first)).status).toBe("To do");
  });

  test("on the backlog: the last ticket hands the selection to the previous one, the only one to none", async () => {
    const page = await ticketsPage(spread(3, ["Backlog", "To do", "Backlog"]), {
      view: "backlog",
    });
    const { ids, arrow, changeStatus, app } = page;
    const [first = -1, , third = -1] = ids;
    await arrow("down");
    await changeStatus(third, "Done");
    expect(selectedId(app)).toBe(first);
    const frame = await changeStatus(first, "To do");
    expect(selectedId(app)).toBeNull();
    expect(frame).toContain(BACKLOG_EMPTY);
  });

  test("on the detail: the detail shows the new status and stays open, and the CLI agrees", async () => {
    const page = await ticketsPage(spread(2, ["To do"]), { view: "table" });
    const { ids, enter, changeStatus, app } = page;
    const id = ids[0] ?? -1;
    await enter();
    expect(app.getState().screens.at(-1)?.ticketId).toBe(id);
    const frame = await changeStatus(id, "Done");
    expect(app.getState().screens.at(-1)?.ticketId).toBe(id);
    expect(frame).toContain("● Done");
    expect((await cliTicket(page, id)).status).toBe("Done");
  });

  test("the picker lists the statuses in order, each with its icon, the current one marked", async () => {
    const page = await ticketsPage(spread(1, ["In progress"]));
    const frame = await page.press("s");
    // The dialog's lines: the board's headers are above it.
    const dialog = lines(frame).slice(rowOf(frame, "Change status"));
    const rows = STATUSES.map((status) => dialog.findIndex((line) => line.includes(status)));
    expect(rows.every((row) => row > 0)).toBe(true);
    expect(rows).toEqual([...rows].sort((a, b) => a - b));
    expect(lineWith(frame, "In progress (current)")).toContain("› ◐ In progress (current)");
    expect(dialog.join("\n")).toContain("◌ Backlog");
    expect(dialog.filter((line) => line.includes("(current)"))).toHaveLength(1);
  });

  test("cancelling the picker, or choosing the current status, leaves the database file as it was", async () => {
    const page = await ticketsPage(spread(2, ["To do"]));
    const path = page.fixture.databasePath;
    const hash = databaseHash(path);
    await page.press("s");
    await page.pressEscape();
    expect(page.app.getState().screens.at(-1)?.kind).toBe("tickets");
    await page.press("s");
    await page.enter();
    await step(page.setup, () => page.app.actions.refresh());
    expect(databaseHash(path)).toBe(hash);
    expect(page.held(page.ids[0] ?? -1)?.status).toBe("To do");
  });
});

describe("delete", () => {
  // Ids start at 1 in a new project, so a ticket can name an earlier one.
  const WITH_DEPENDENTS: readonly NewTicket[] = [
    { title: "Fix the login", status: "To do" },
    { title: "Ship the release", status: "To do", dependsOn: [1] },
    { title: "Unrelated", status: "Done" },
    { title: "Write the notes", status: "Backlog", dependsOn: [1, 3] },
  ];

  test("a ticket two others depend on: the dialog lists them, and after it no ticket names it", async () => {
    const page = await ticketsPage(WITH_DEPENDENTS, { view: "table" });
    const { ids, pressDelete, confirmDelete, app } = page;
    expect(ids).toEqual([1, 2, 3, 4]);
    const dialog = await pressDelete();
    expect(dialog).toContain("Delete ticket 1, Fix the login?");
    expect(dialog).toContain("These tickets depend on it:");
    expect(dialog).toContain("#2 Ship the release");
    expect(dialog).toContain("#4 Write the notes");
    expect(dialog).not.toContain("#3 Unrelated");
    const frame = await confirmDelete();
    expect(rankOrder(app)).toEqual([2, 3, 4]);
    expect(await cliRankOrder(page)).toEqual([2, 3, 4]);
    expect((await cliTicket(page, 2)).dependsOn).toEqual([]);
    expect((await cliTicket(page, 4)).dependsOn).toEqual([3]);
    expect(frame).toContain("ticket 1 deleted; 2 tickets lost a dependency");
    expect(frame).not.toContain("Fix the login");
    expect(selectedId(app)).toBe(2);
  });

  test("cancelling the dialog leaves the database file as it was", async () => {
    const page = await ticketsPage(WITH_DEPENDENTS);
    const path = page.fixture.databasePath;
    const hash = databaseHash(path);
    await page.pressDelete();
    await page.pressEscape();
    await page.pressDelete();
    await step(page.setup, () => page.setup.mockInput.pressTab());
    expect(focusedButton(page.setup)).toBe("[ Cancel ]");
    await page.enter();
    await step(page.setup, () => page.app.actions.refresh());
    expect(databaseHash(path)).toBe(hash);
    expect(page.app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
    expect(rankOrder(page.app)).toEqual([1, 2, 3, 4]);
  });

  test("a long list of dependents is cut to fit, the rest counted", async () => {
    const dependents = Array.from({ length: 10 }, (_, index) => ({
      title: `Dependent ${index + 1} ${"with a long title ".repeat(4)}`,
      dependsOn: [1],
    }));
    const page = await ticketsPage([{ title: "Shared", status: "To do" }, ...dependents], {
      height: 50,
    });
    const dialog = await page.pressDelete();
    // The board's cards show beside the dialog, so its own lines start at its border.
    expect(lineWith(dialog, "│ #2 Dependent 1")).toContain("with a long …");
    expect(dialog).toContain("│ #9 Dependent 8");
    expect(dialog).not.toContain("│ #10 Dependent 9");
    expect(dialog).toContain("│ and 2 more");
  });

  test("the only ticket of a column on the board: the next card is selected", async () => {
    const page = await ticketsPage(spread(3, ["To do", "In progress", "Done"]));
    const { ids, arrow, pressDelete, confirmDelete, app } = page;
    const [first = -1, only = -1, last = -1] = ids;
    await arrow("right");
    expect(selectedId(app)).toBe(only);
    await pressDelete();
    const frame = await confirmDelete();
    expect(columnsOf(frame, ["To do", "In progress", "Done"])).toEqual([[first], [], [last]]);
    expect(selectedId(app)).toBe(last);
    expect(boardCursor(frame)).toBe(last);
  });

  test("the only ticket of the board: no ticket is selected", async () => {
    const page = await ticketsPage(spread(1, ["To do"]));
    await page.pressDelete();
    const frame = await page.confirmDelete();
    expect(selectedId(page.app)).toBeNull();
    expect(frame).not.toContain("› #");
    expect(await cliRankOrder(page)).toEqual([]);
  });

  // The view's first two tickets: the second is selected once the first is deleted.
  const FIRST_TWO = { board: [2, 4], table: [1, 2], backlog: [1, 3] } as const;

  test.each(["board", "table", "backlog"] as const)(
    "from the %s view, the delete key and backspace each delete the ticket under the cursor",
    async (view) => {
      const page = await ticketsPage(spread(4, ["Backlog", "To do"]), { view });
      const { pressDelete, confirmDelete, app } = page;
      const [first, second] = FIRST_TWO[view];
      expect(await pressDelete()).toContain(`Delete ticket ${first},`);
      await confirmDelete();
      expect(selectedId(app)).toBe(second);
      expect(await pressDelete("BACKSPACE")).toContain(`Delete ticket ${second},`);
      await confirmDelete();
      const left = [1, 2, 3, 4].filter((id) => id !== first && id !== second);
      expect(rankOrder(app)).toEqual(left);
      expect(await cliRankOrder(page)).toEqual(left);
    },
  );

  test("from the detail: every detail of the ticket closes, with the delete's notice", async () => {
    const page = await ticketsPage(WITH_DEPENDENTS, { view: "table" });
    const { app, pressDelete, confirmDelete, setup } = page;
    await step(setup, () => app.actions.pushTicket(1));
    await step(setup, () => app.actions.pushTicket(4));
    await step(setup, () => app.actions.pushTicket(1));
    expect(app.getState().screens.map((screen) => screen.ticketId)).toEqual([undefined, 1, 4, 1]);
    expect(await pressDelete()).toContain("Delete ticket 1, Fix the login?");
    const frame = await confirmDelete();
    expect(app.getState().screens.map((screen) => screen.ticketId)).toEqual([undefined, 4]);
    expect(frame).toContain("ticket 1 deleted; 2 tickets lost a dependency");
    expect(frame).not.toContain("was deleted");
    expect((await cliTicket(page, 4)).dependsOn).toEqual([3]);
  });

  test("in the table's filter field, s and backspace are typed, not commands", async () => {
    const page = await ticketsPage(spread(2, ["To do"]), { view: "table" });
    await page.press("/");
    await page.press("s");
    const frame = await page.pressDelete("BACKSPACE");
    expect(page.app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
    expect(page.app.getState().ticketTable.filter).toBe("");
    expect(frame).not.toContain("Delete ticket");
  });

  test("help on a view lists both commands with their keys", async () => {
    const page = await ticketsPage(spread(1, ["To do"]), { height: 60 });
    const help = await page.press("?");
    expect(lineWith(help, "Change status")).toContain("s");
    expect(lineWith(help, "Delete ticket")).toContain("delete, backspace");
  });

  test("with no ticket under the cursor neither command opens a dialog, and help lists neither", async () => {
    const page = await ticketsPage(spread(1, ["To do"]), { view: "backlog", height: 60 });
    await page.press("s");
    await page.pressDelete();
    expect(page.app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
    const help = await page.press("?");
    expect(help).toContain("Help");
    expect(help).toContain("Backlog view");
    expect(help).not.toContain("Change status");
    expect(help).not.toContain("Delete ticket");
  });
});
