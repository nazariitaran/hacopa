import { afterEach, describe, expect, test } from "bun:test";
import { act } from "react";
import type { NewTicket, TicketRecord } from "../../../src/core/entities/ticket.ts";
import { SCHEMA_VERSION } from "../../../src/store/sqlite/database.ts";
import type { AppStore } from "../../../src/tui/state/app-state.ts";
import { placeInList, type TicketMove } from "../../../src/tui/state/ticket-moves.ts";
import { viewTickets } from "../../../src/tui/state/tickets.ts";
import { generator } from "../../fixtures/tickets.ts";
import { footerOf } from "../commands/harness.tsx";
import { cursorLine, unmark } from "../frame.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, databaseHash, stampDatabase } from "../state/helpers.ts";
import { lines, lineWith, rowOf } from "../widgets/helpers.tsx";
import {
  cliJson,
  cliRankOrder,
  mountTickets,
  rankOrder,
  runElsewhere,
  selectedId,
  spread,
  ticketsProject,
  until,
} from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

/** Eight tickets, five of them in Backlog, the others between and after them. */
const MIXED = spread(8, [
  "Backlog",
  "To do",
  "Backlog",
  "Backlog",
  "Done",
  "Backlog",
  "Backlog",
  "In progress",
]);

const KEYS: Record<TicketMove, { key: "ARROW_UP" | "ARROW_DOWN" | "HOME" | "END" }> = {
  up: { key: "ARROW_UP" },
  down: { key: "ARROW_DOWN" },
  top: { key: "HOME" },
  bottom: { key: "END" },
};

/** The ids of the tickets the frame lists, top to bottom, read from their titles. */
function listedIds(frame: string, ids: readonly number[]): number[] {
  return lines(frame).flatMap((line) => {
    const found = /\bTicket (\d+)\b/.exec(line);
    return found === null ? [] : [ids[Number(found[1]) - 1] ?? -1];
  });
}

function backlogOrder(app: AppStore): number[] {
  return viewTickets("backlog", app.getState().project?.tickets ?? []).map((each) => each.id);
}

/** `hacopa ticket list --status Backlog --json`: the backlog's order as the CLI prints it. */
async function cliBacklog(loaded: Parameters<typeof cliJson>[0]): Promise<number[]> {
  const listed = (await cliJson(loaded, [
    "ticket",
    "list",
    "--status",
    "Backlog",
  ])) as TicketRecord[];
  return listed.map((each) => each.id);
}

async function backlogPage(tickets: readonly NewTicket[], options = {}) {
  const loaded = await ticketsProject(tickets);
  const page = await mountTickets(mount, loaded, { view: "backlog", ...options });
  /** Presses the move's key with `shift`, then draws frames until the state's order has changed. */
  const move = async (to: TicketMove) => {
    const before = loaded.app.getState().project?.tickets;
    await page.press(KEYS[to].key, { shift: true });
    return until(page.setup, () => loaded.app.getState().project?.tickets !== before);
  };
  /** Draws a frame once every service call sent so far has run: a move of no ticket queues last. */
  const settled = () => step(page.setup, () => loaded.app.actions.moveTicket(-1, "up"));
  return { ...loaded, ...page, move, settled };
}

describe("the backlog view", () => {
  test("lists the Backlog tickets in rank order, each with its id, title, tags, assignee and update date", async () => {
    const tickets: NewTicket[] = [
      { title: "Ticket 1", status: "Backlog", tags: ["tui", "perf"], assignee: "ada" },
      { title: "Ticket 2", status: "To do" },
      { title: "Ticket 3", status: "Backlog" },
    ];
    const { ids, setup } = await backlogPage(tickets);
    const frame = setup.captureCharFrame();
    expect(listedIds(frame, ids)).toEqual([ids[0] ?? -1, ids[2] ?? -1]);
    expect(cursorLine(frame)).toContain("Ticket 1");
    expect(unmark(lineWith(frame, "Ticket 1"))).toMatch(
      new RegExp(`^\\s+${ids[0]} Ticket 1 +perf, tui +ada +\\d{4}-\\d{2}-\\d{2}$`),
    );
    expect(lineWith(frame, "Title")).toMatch(/# Title +Tags +Assignee +Updated/);
  });

  test("an empty backlog says so", async () => {
    const { setup } = await backlogPage(spread(2, ["To do"]));
    expect(setup.captureCharFrame()).toContain("No tickets in the backlog");
  });

  test("move a ticket down twice: the list's order equals the CLI's, the cursor on the ticket", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, ids, move } = loaded;
    const first = ids[0] ?? -1;
    await move("down");
    const frame = await move("down");
    const expected = [2, 3, 0, 5, 6].map((at) => ids[at] ?? -1);
    expect(listedIds(frame, ids)).toEqual(expected);
    expect(backlogOrder(app)).toEqual(expected);
    expect(await cliBacklog(loaded)).toEqual(expected);
    expect(rankOrder(app)).toEqual(await cliRankOrder(loaded));
    expect(selectedId(app)).toBe(first);
    expect(cursorLine(frame)).toContain("Ticket 1");
  });

  test("20 random moves, each one service call, with the CLI's order after each", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, ids, move, arrow, setup } = loaded;
    const random = generator(7);
    const moves: readonly TicketMove[] = ["up", "down", "top", "bottom"];
    const inBacklog = new Set(backlogOrder(app));
    const others = (order: readonly number[]) => order.filter((id) => !inBacklog.has(id));
    const outside = others(rankOrder(app));
    let written = 0;
    while (written < 20) {
      const steps = Math.floor(random() * 3);
      for (let turn = 0; turn < steps; turn++) await arrow(random() < 0.5 ? "up" : "down");
      const to = moves[Math.floor(random() * moves.length)] ?? "down";
      const backlog = viewTickets("backlog", app.getState().project?.tickets ?? []);
      const cursor = selectedId(app) ?? backlog[0]?.id ?? -1;
      if (placeInList(backlog, cursor, to) === undefined) {
        const hash = databaseHash(loaded.fixture.databasePath);
        await loaded.press(KEYS[to].key, { shift: true });
        await step(setup);
        expect(databaseHash(loaded.fixture.databasePath)).toBe(hash);
        continue;
      }
      const frame = await move(to);
      written++;
      const order = await cliBacklog(loaded);
      expect(listedIds(frame, ids)).toEqual(order);
      expect(backlogOrder(app)).toEqual(order);
      expect(selectedId(app)).toBe(cursor);
      // The tickets of other statuses keep their places.
      expect(others(await cliRankOrder(loaded))).toEqual(outside);
    }
  });

  test("top and bottom go to the ends of the backlog, and tickets of other statuses stay", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, ids, move, arrow } = loaded;
    await arrow("down");
    await move("bottom");
    const all = (at: readonly number[]) => at.map((index) => ids[index] ?? -1);
    expect(await cliRankOrder(loaded)).toEqual(all([0, 1, 3, 4, 5, 6, 2, 7]));
    await move("top");
    expect(await cliRankOrder(loaded)).toEqual(all([2, 0, 1, 3, 4, 5, 6, 7]));
    expect(rankOrder(app)).toEqual(await cliRankOrder(loaded));
  });

  test("move up at the top, or down at the bottom: nothing is written", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, ids, press, setup } = loaded;
    const path = loaded.fixture.databasePath;
    const hash = databaseHash(path);
    const before = rankOrder(app);
    await press("ARROW_UP", { shift: true });
    await press("HOME", { shift: true });
    await press("END");
    await press("ARROW_DOWN", { shift: true });
    await press("END", { shift: true });
    // A refresh queues behind any write the keys started, so one would have landed by now.
    await step(setup, () => app.actions.refresh());
    expect(databaseHash(path)).toBe(hash);
    expect(rankOrder(app)).toEqual(before);
    expect(selectedId(app)).toBe(ids[6] ?? -1);
  });

  test("two moves sent at once each see the one before", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, ids, setup } = loaded;
    await step(setup, () => {
      setup.mockInput.pressArrow("down", { shift: true });
      setup.mockInput.pressArrow("down", { shift: true });
    });
    const expected = [2, 3, 0, 5, 6].map((at) => ids[at] ?? -1);
    await until(setup, () => backlogOrder(app).join() === expected.join());
    expect(await cliBacklog(loaded)).toEqual(expected);
  });

  test("with the selection outside the backlog, a move takes the ticket under the cursor and selects it", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, ids, setup, move } = loaded;
    // Ticket 2 is in To do: the cursor is on the next backlog ticket in rank order, Ticket 3.
    const shown = await step(setup, () => app.actions.selectTicket(ids[1] ?? -1));
    expect(cursorLine(shown)).toContain("Ticket 3");
    const frame = await move("down");
    expect(selectedId(app)).toBe(ids[2] ?? -1);
    expect(cursorLine(frame)).toContain("Ticket 3");
    expect(await cliBacklog(loaded)).toEqual([0, 3, 2, 5, 6].map((at) => ids[at] ?? -1));
  });

  test("another process moves a ticket: after a refresh the order is the new one, the same ticket selected", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, ids, arrow, refresh } = loaded;
    await arrow("down");
    const chosen = ids[2] ?? -1;
    expect(selectedId(app)).toBe(chosen);
    await runElsewhere(loaded, ["ticket", "move", String(ids[6]), "--top"]);
    const frame = await refresh();
    const expected = [6, 0, 2, 3, 5].map((at) => ids[at] ?? -1);
    expect(listedIds(frame, ids)).toEqual(expected);
    expect(await cliBacklog(loaded)).toEqual(expected);
    expect(selectedId(app)).toBe(chosen);
    expect(cursorLine(frame)).toContain("Ticket 3");

    const after = await loaded.move("bottom");
    const moved = [6, 0, 3, 5, 2].map((at) => ids[at] ?? -1);
    expect(listedIds(after, ids)).toEqual(moved);
    expect(await cliBacklog(loaded)).toEqual(moved);
    expect(rankOrder(app)).toEqual(await cliRankOrder(loaded));
  });

  test("a move the service refuses shows why and leaves the list as it was", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, ids, press, setup } = loaded;
    await runElsewhere(loaded, ["ticket", "delete", String(ids[2])]);
    const before = backlogOrder(app);
    await press("ARROW_DOWN", { shift: true });
    const frame = await until(setup, () => app.getState().notice !== null);
    expect(app.getState().noticeKind).toBe("error");
    expect(frame).toContain(`ticket ${ids[2]} does not exist`);
    expect(backlogOrder(app)).toEqual(before);
  });

  test("an opposite move sent at once after a move from the top is not dropped", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, ids, setup, settled } = loaded;
    const start = backlogOrder(app);
    await step(setup, () => {
      setup.mockInput.pressArrow("down", { shift: true });
      setup.mockInput.pressArrow("up", { shift: true });
    });
    await settled();
    expect(backlogOrder(app)).toEqual(start);
    expect(await cliBacklog(loaded)).toEqual(start);
    expect(selectedId(app)).toBe(ids[0] ?? -1);
  });

  test("an opposite move sent at once after a move from the bottom is not dropped", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, ids, press, setup, settled } = loaded;
    await press("END");
    const start = backlogOrder(app);
    await step(setup, () => {
      setup.mockInput.pressArrow("up", { shift: true });
      setup.mockInput.pressArrow("down", { shift: true });
    });
    await settled();
    expect(backlogOrder(app)).toEqual(start);
    expect(await cliBacklog(loaded)).toEqual(start);
    expect(selectedId(app)).toBe(ids[6] ?? -1);
  });

  test("a move with nothing to do changes no state", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, ids, setup } = loaded;
    await step(setup, () => app.actions.selectTicket(ids[0] ?? -1));
    let changes = 0;
    const stop = app.subscribe(() => changes++);
    const result = await app.actions.moveTicket(ids[0] ?? -1, "up", (tickets) =>
      viewTickets("backlog", tickets),
    );
    stop();
    expect(result?.id).toBe(ids[0] ?? -1);
    expect(changes).toBe(0);
  });

  test("read-only, a move is refused and the selection stays; one with nothing to do shows no notice", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, ids, press, setup } = loaded;
    // Ticket 2 is in To do: the backlog's cursor is on Ticket 3.
    await step(setup, () => app.actions.selectTicket(ids[1] ?? -1));
    stampDatabase(loaded.fixture.databasePath, SCHEMA_VERSION + 1);
    await press("ARROW_DOWN", { shift: true });
    await until(setup, () => app.getState().readOnly);
    expect(selectedId(app)).toBe(ids[1] ?? -1);
    expect(backlogOrder(app)).toEqual([0, 2, 3, 5, 6].map((at) => ids[at] ?? -1));

    await step(setup, () => app.actions.clearNotice());
    const result = await act(() =>
      app.actions.moveTicket(ids[0] ?? -1, "top", (tickets) => viewTickets("backlog", tickets)),
    );
    expect(result?.id).toBe(ids[0] ?? -1);
    expect(app.getState().notice).toBeNull();
  });

  test("a move refused for an anchor deleted elsewhere leaves the selection outside the backlog alone", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, ids, press, setup } = loaded;
    await step(setup, () => app.actions.selectTicket(ids[1] ?? -1));
    await runElsewhere(loaded, ["ticket", "delete", String(ids[3])]);
    await press("ARROW_DOWN", { shift: true });
    await until(setup, () => app.getState().notice !== null);
    expect(app.getState().noticeKind).toBe("error");
    expect(selectedId(app)).toBe(ids[1] ?? -1);
  });

  test("a move reads no tickets again: a title changed elsewhere stays old, the order is new", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, ids, move } = loaded;
    await runElsewhere(loaded, ["ticket", "update", String(ids[5]), "--title", "Renamed"]);
    await move("down");
    const expected = [2, 0, 3, 5, 6].map((at) => ids[at] ?? -1);
    expect(backlogOrder(app)).toEqual(expected);
    expect(await cliBacklog(loaded)).toEqual(expected);
    const held = app.getState().project?.tickets.find((each) => each.id === ids[5]);
    expect(held?.title).toBe("Ticket 6");
  });

  test("down then enter before a frame opens the ticket the cursor moved to", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, ids, setup } = loaded;
    await step(setup, () => {
      setup.mockInput.pressArrow("down");
      setup.mockInput.pressEnter();
    });
    expect(selectedId(app)).toBe(ids[2] ?? -1);
    expect(app.getState().screens.at(-1)?.ticketId).toBe(ids[2] ?? -1);
  });

  test("enter opens the ticket under the cursor; on an empty backlog it does nothing", async () => {
    const loaded = await backlogPage(MIXED);
    await loaded.arrow("down");
    const frame = await loaded.enter();
    expect(frame).toContain(`#${loaded.ids[2]} Ticket 3`);
    expect(loaded.app.getState().screens.at(-1)?.ticketId).toBe(loaded.ids[2] ?? -1);

    const empty = await backlogPage(spread(2, ["To do"]));
    await empty.enter();
    expect(empty.app.getState().notice).toBeNull();
    expect(selectedId(empty.app)).toBeNull();
    expect(empty.app.getState().screens).toHaveLength(1);
  });

  test("a backlog of one ticket: no move writes anything", async () => {
    const loaded = await backlogPage(spread(3, ["To do", "Backlog", "Done"]));
    const { app, ids, press, settled } = loaded;
    const path = loaded.fixture.databasePath;
    const hash = databaseHash(path);
    const before = app.getState().project;
    for (const to of ["up", "down", "top", "bottom"] as const) {
      await press(KEYS[to].key, { shift: true });
    }
    await settled();
    expect(databaseHash(path)).toBe(hash);
    expect(app.getState().project).toBe(before);
    expect(listedIds(await settled(), ids)).toEqual([ids[1] ?? -1]);
  });

  test("a ticket moved out of Backlog elsewhere: the move places it by rank, with no crash", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, ids, move } = loaded;
    await runElsewhere(loaded, ["ticket", "update", String(ids[0]), "--status", "To do"]);
    const frame = await move("down");
    expect(app.getState().notice).toBeNull();
    expect(rankOrder(app)).toEqual(await cliRankOrder(loaded));
    expect(listedIds(frame, ids)).toEqual(await cliBacklog(loaded));
    expect(backlogOrder(app)).not.toContain(ids[0] ?? -1);
  });
});

describe("the backlog's sort", () => {
  const backlogIds = (ids: readonly number[]) => [0, 2, 3, 5, 6].map((index) => ids[index] ?? -1);
  const header = (frame: string) => lineWith(frame, " Title ");

  test("the sort key steps through the columns and back to rank order, and the table's sort stays", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, ids, press } = loaded;
    const inBacklog = backlogIds(ids);

    const byId = await press("o");
    expect(app.getState().ticketTable.backlogSort).toEqual({
      column: "id",
      direction: "ascending",
    });
    expect(listedIds(byId, ids)).toEqual([...inBacklog].sort((a, b) => a - b));
    expect(header(byId)).toMatch(/# ↑ Title/);
    const reversed = await press("o", { shift: true });
    expect(listedIds(reversed, ids)).toEqual([...inBacklog].sort((a, b) => b - a));
    expect(header(reversed)).toMatch(/# ↓ Title/);

    for (const column of ["title", "tags", "assignee", "updated"] as const) {
      await press("o");
      expect(app.getState().ticketTable.backlogSort?.column).toBe(column);
    }
    const rank = await press("o");
    expect(app.getState().ticketTable.backlogSort).toBeNull();
    expect(listedIds(rank, ids)).toEqual(backlogOrder(app));
    expect(header(rank)).not.toMatch(/[↑↓]/);
    expect(app.getState().ticketTable.sort).toBeNull();
  });

  test("at 60 columns the text columns give up cells and Updated keeps its date", async () => {
    const tickets: NewTicket[] = [
      {
        title: "A long title for a narrow screen",
        status: "Backlog",
        tags: ["tui", "perf"],
        assignee: "ada",
      },
    ];
    const { setup } = await backlogPage(tickets, { width: 60 });
    const frame = setup.captureCharFrame();
    expect(header(frame)).toMatch(/Updated\s*$/);
    expect(unmark(lineWith(frame, "A long"))).toMatch(/\d{4}-\d{2}-\d{2}$/);
  });

  test("a click on Updated puts the latest change first", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, ids, click } = loaded;
    // Edited one after another, so each is the latest change in turn.
    for (const index of [5, 0, 3]) {
      await Bun.sleep(2);
      await app.actions.updateTicket(ids[index] ?? -1, { assignee: "linus" });
    }
    const frame = await click("Updated", rowOf(loaded.setup.captureCharFrame(), " Title "));
    expect(app.getState().ticketTable.backlogSort).toEqual({
      column: "updated",
      direction: "descending",
    });
    expect(listedIds(frame, ids).slice(0, 3)).toEqual([3, 0, 5].map((index) => ids[index] ?? -1));
    expect(header(frame)).toMatch(/Updated +↓/);
  });

  test("a sorted backlog offers no reorder and writes nothing on a move key; rank order offers it again", async () => {
    const loaded = await backlogPage(MIXED);
    const { app, press, setup, move } = loaded;
    const path = loaded.fixture.databasePath;
    const hash = databaseHash(path);
    const before = rankOrder(app);
    const sorted = await press("o");
    expect(footerOf(sorted)).not.toContain("Reorder");
    for (const to of ["up", "down", "top", "bottom"] as const) {
      await press(KEYS[to].key, { shift: true });
    }
    await step(setup, () => app.actions.refresh());
    expect(databaseHash(path)).toBe(hash);
    expect(rankOrder(app)).toEqual(before);

    for (let turn = 0; turn < 5; turn++) await press("o");
    expect(app.getState().ticketTable.backlogSort).toBeNull();
    expect(footerOf(setup.captureCharFrame())).toContain("Reorder");
    await press("HOME");
    await move("down");
    expect(rankOrder(app)).not.toEqual(before);
  });
});
