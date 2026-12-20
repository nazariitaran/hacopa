import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import {
  STATUS_CATEGORIES,
  type StatusCategory,
  type StatusRecord,
} from "../../../src/core/entities/status.ts";
import type { TicketRecord } from "../../../src/core/entities/ticket.ts";
import { listStatuses } from "../../../src/service/statuses.ts";
import { deleteTicket, listTickets, moveTicket } from "../../../src/service/tickets.ts";
import {
  countsByCategory,
  countsByStatus,
  cursorTicket,
  isHiddenDone,
  rankPositions,
  selectionAfter,
  stepView,
  ticketsByStatus,
  ticketsOfCategory,
  ticketsOfStatus,
  unhiddenTickets,
  viewTickets,
} from "../../../src/tui/state/tickets.ts";
import { closeHandles, type LoadedApp, loadedApp } from "./helpers.ts";

const STATUSES: readonly StatusRecord[] = [
  ["Backlog", "backlog"],
  ["To do", "unstarted"],
  ["In progress", "started"],
  ["Done", "complete"],
  ["Won't do", "complete"],
].map(([name, category], position) => ({
  id: position + 1,
  name: name ?? "",
  category: category as StatusCategory,
  position,
  isStarting: name === "To do",
  isFixed: name === "Backlog",
}));

function ticket(id: number, status: string): TicketRecord {
  const category = STATUSES.find((each) => each.name === status)?.category ?? "unstarted";
  return {
    id,
    title: `Ticket ${id}`,
    description: null,
    status,
    category,
    tags: [],
    assignee: null,
    milestone: null,
    dependsOn: [],
    created: "2026-01-01T00:00:00.000Z",
    updated: "2026-01-01T00:00:00.000Z",
    etag: "aaaaaa",
  };
}

// Rank order is not id order.
const TICKETS: readonly TicketRecord[] = [
  ticket(5, "To do"),
  ticket(2, "Backlog"),
  ticket(9, "Done"),
  ticket(1, "To do"),
  ticket(7, "Backlog"),
  ticket(3, "In progress"),
  ticket(4, "Won't do"),
];

const ids = (tickets: readonly TicketRecord[]) => tickets.map((each) => each.id);

describe("selectors", () => {
  test("the tickets of a status, in rank order, matched ignoring case", () => {
    expect(ids(ticketsOfStatus(TICKETS, "To do"))).toEqual([5, 1]);
    expect(ids(ticketsOfStatus(TICKETS, "BACKLOG"))).toEqual([2, 7]);
    expect(ticketsOfStatus(TICKETS, "Nowhere")).toEqual([]);
  });

  test("the tickets of a category, in rank order", () => {
    expect(ids(ticketsOfCategory(TICKETS, "complete"))).toEqual([9, 4]);
    expect(ids(ticketsOfCategory(TICKETS, "backlog"))).toEqual([2, 7]);
  });

  test("by status: one group per status in status order, an empty status included", () => {
    const groups = ticketsByStatus(TICKETS, STATUSES);
    expect(groups.map((group) => [group.status.name, ids(group.tickets)])).toEqual([
      ["Backlog", [2, 7]],
      ["To do", [5, 1]],
      ["In progress", [3]],
      ["Done", [9]],
      ["Won't do", [4]],
    ]);
    expect(ticketsByStatus([], STATUSES).every((group) => group.tickets.length === 0)).toBe(true);
  });

  test("by status and the counts match a status name in another case", () => {
    const shouted = [ticket(1, "TO DO"), ticket(2, "in PROGRESS"), ticket(3, "To do")];
    const groups = ticketsByStatus(shouted, STATUSES);
    expect(groups.map((group) => ids(group.tickets))).toEqual([[], [1, 3], [2], [], []]);
    expect([...countsByStatus(shouted, STATUSES).values()]).toEqual([0, 2, 1, 0, 0]);
  });

  test("counts per status, by status id, and per category", () => {
    expect([...countsByStatus(TICKETS, STATUSES)]).toEqual([
      [1, 2],
      [2, 2],
      [3, 1],
      [4, 1],
      [5, 1],
    ]);
    expect([...countsByStatus([], STATUSES).values()]).toEqual([0, 0, 0, 0, 0]);
    expect(countsByCategory(TICKETS)).toEqual({
      backlog: 2,
      unstarted: 2,
      started: 1,
      complete: 2,
    });
  });

  test("a view's tickets: the board all but the backlog, the backlog its own, the table every one", () => {
    expect(ids(viewTickets("board", TICKETS))).toEqual([5, 9, 1, 3, 4]);
    expect(ids(viewTickets("backlog", TICKETS))).toEqual([2, 7]);
    expect(ids(viewTickets("table", TICKETS))).toEqual(ids(TICKETS));
  });

  test("next and previous view wrap at the ends", () => {
    expect(stepView("board", 1)).toBe("table");
    expect(stepView("backlog", 1)).toBe("board");
    expect(stepView("board", -1)).toBe("backlog");
    expect(stepView("table", -1)).toBe("board");
  });
});

describe("a view's cursor", () => {
  const board = viewTickets("board", TICKETS);
  const backlog = viewTickets("backlog", TICKETS);

  test("is on the selected ticket when the view's list holds it", () => {
    expect(cursorTicket(board, TICKETS, 1)).toBe(1);
  });

  test("else on the list's first ticket at or after it in rank order, else on its last", () => {
    expect(cursorTicket(board, TICKETS, 2)).toBe(9);
    expect(cursorTicket(board, TICKETS, 7)).toBe(3);
    expect(cursorTicket(backlog, TICKETS, 5)).toBe(2);
    expect(cursorTicket(backlog, TICKETS, 3)).toBe(7);
  });

  test("on the selected ticket whatever the list's order; else the next in rank order", () => {
    const reversed = [...board].reverse();
    expect(cursorTicket(reversed, TICKETS, 9)).toBe(9);
    expect(cursorTicket(reversed, TICKETS, 2)).toBe(9);
    expect(cursorTicket(reversed, TICKETS, 7)).toBe(3);
    const backwards = [...backlog].reverse();
    expect(cursorTicket(backwards, TICKETS, 7)).toBe(7);
    expect(cursorTicket(backwards, TICKETS, 3)).toBe(7);
    expect(cursorTicket(backwards, TICKETS, 5)).toBe(2);
  });

  test("with no selection, or one that is no ticket, is on the first; an empty list has none", () => {
    expect(cursorTicket(board, TICKETS, null)).toBe(5);
    expect(cursorTicket(backlog, TICKETS, 99)).toBe(2);
    expect(cursorTicket([], TICKETS, 1)).toBeUndefined();
  });
});

describe("the selection after a change", () => {
  const without = (...gone: number[]) => TICKETS.filter((each) => !gone.includes(each.id));

  test("stays on a ticket that is still there, wherever it moved", () => {
    const moved = [...without(9), ticket(9, "Done")];
    expect(selectionAfter(TICKETS, moved, 9)).toBe(9);
    expect(selectionAfter(TICKETS, TICKETS, null)).toBeNull();
  });

  test("moves to the next ticket in rank order that is still there", () => {
    expect(selectionAfter(TICKETS, without(9), 9)).toBe(1);
    expect(selectionAfter(TICKETS, without(9, 1, 7), 9)).toBe(3);
  });

  test("else to the previous one, else to none", () => {
    expect(selectionAfter(TICKETS, without(4), 4)).toBe(3);
    expect(selectionAfter(TICKETS, without(3, 4), 4)).toBe(7);
    expect(selectionAfter(TICKETS, [], 4)).toBeNull();
    expect(selectionAfter([], without(4), 4)).toBeNull();
  });
});

/** Tickets in a fixture spread evenly over the four default statuses, ranked in a shuffled order. */
const FIXTURE_TICKETS = 24;
const PER_STATUS = FIXTURE_TICKETS / 4;

describe("on a fixture ranked in a shuffled order", () => {
  let loaded: LoadedApp;
  let tickets: readonly TicketRecord[];
  let statuses: readonly StatusRecord[];

  beforeAll(async () => {
    loaded = await loadedApp(FIXTURE_TICKETS);
    tickets = loaded.app.getState().project?.tickets ?? [];
    statuses = loaded.app.getState().project?.statuses ?? [];
  });
  afterAll(closeHandles);

  /** Whether the list keeps the project's rank order. */
  function inRankOrder(list: readonly TicketRecord[]): boolean {
    const ranks = rankPositions(tickets);
    return list.every(
      (each, index) =>
        index === 0 || (ranks.get(each.id) ?? -1) > (ranks.get(list[index - 1]?.id ?? 0) ?? -1),
    );
  }

  test("the state holds the tickets in the fixture's rank order, which is not id order", () => {
    expect(ids(tickets)).toEqual([...loaded.fixture.rankOrder]);
    expect(ids(tickets)).not.toEqual(ids(tickets).toSorted((a, b) => a - b));
  });

  test("by status: each group holds its status's tickets in rank order, and together every ticket", () => {
    const groups = ticketsByStatus(tickets, statuses);
    expect(groups.map((group) => group.status.name)).toEqual(statuses.map((each) => each.name));
    for (const group of groups) {
      expect(group.tickets).toHaveLength(PER_STATUS);
      expect(group.tickets.every((each) => each.status === group.status.name)).toBe(true);
      expect(inRankOrder(group.tickets)).toBe(true);
      expect(ticketsOfStatus(tickets, group.status.name)).toEqual(group.tickets);
    }
    expect(groups.reduce((sum, group) => sum + group.tickets.length, 0)).toBe(FIXTURE_TICKETS);
  });

  test("by category and the counts agree with the groups", () => {
    const byStatus = countsByStatus(tickets, statuses);
    for (const status of statuses) expect(byStatus.get(status.id)).toBe(PER_STATUS);
    const byCategory = countsByCategory(tickets);
    for (const category of STATUS_CATEGORIES) {
      const list = ticketsOfCategory(tickets, category);
      expect(byCategory[category]).toBe(list.length);
      expect(inRankOrder(list)).toBe(true);
    }
    expect(byCategory).toEqual({
      backlog: PER_STATUS,
      unstarted: PER_STATUS,
      started: PER_STATUS,
      complete: PER_STATUS,
    });
  });

  test("the views' lists keep rank order; the board and the backlog split the tickets", () => {
    const board = viewTickets("board", tickets);
    const backlog = viewTickets("backlog", tickets);
    expect(board.length + backlog.length).toBe(FIXTURE_TICKETS);
    expect(board.some((each) => each.category === "backlog")).toBe(false);
    expect(inRankOrder(board) && inRankOrder(backlog)).toBe(true);
  });

  test("the board's cursor for a selected backlog ticket is the next board ticket in rank order", () => {
    const ranks = rankPositions(tickets);
    const board = viewTickets("board", tickets);
    for (const chosen of viewTickets("backlog", tickets)) {
      const place = ranks.get(chosen.id) ?? -1;
      const expected = tickets.slice(place).find((each) => each.category !== "backlog")?.id;
      expect(cursorTicket(board, tickets, chosen.id)).toBe(expected ?? board.at(-1)?.id);
    }
  });

  test("a refresh after a delete and a move keeps or moves the selection as the selectors say", async () => {
    const { app, handle } = loaded;
    const [first, second, third] = tickets;
    if (first === undefined || second === undefined || third === undefined) throw new Error();
    app.actions.selectTicket(second.id);
    await moveTicket(handle, first.id, "bottom");
    expect(await app.actions.refresh()).toBe(true);
    expect(app.getState().ticketsPage.selected).toBe(second.id);
    await deleteTicket(handle, second.id);
    expect(await app.actions.refresh()).toBe(true);
    expect(app.getState().ticketsPage.selected).toBe(third.id);
    expect(ids(app.getState().project?.tickets ?? [])).toEqual(ids(await listTickets(handle)));
    expect(await listStatuses(handle)).toEqual([...statuses]);
  });
});

describe("Done tickets hidden by age", () => {
  const changed = (each: TicketRecord, updated: string) => ({ ...each, updated });
  // Rank order: an old Done, a new Done, an old To do, an old Won't do.
  const tickets = [
    changed(ticket(1, "Done"), "2026-11-01T00:00:00.000Z"),
    changed(ticket(2, "Done"), "2026-12-01T00:00:00.000Z"),
    changed(ticket(3, "To do"), "2026-01-01T00:00:00.000Z"),
    changed(ticket(4, "Won't do"), "2026-11-20T00:00:00.000Z"),
  ];
  const before = Date.parse("2026-11-25T00:00:00.000Z");

  test("a ticket in any complete status last changed before the cut-off is hidden", () => {
    expect(tickets.map((each) => isHiddenDone(each, before))).toEqual([true, false, false, true]);
    expect(tickets.map((each) => isHiddenDone(each, null))).toEqual([false, false, false, false]);
    expect(isHiddenDone(changed(ticket(5, "Done"), "2026-11-25T00:00:00.000Z"), before)).toBe(
      false,
    );
  });

  test("the others keep rank order, and the list is the same array while nothing changes", () => {
    expect(ids(unhiddenTickets(tickets, before))).toEqual([2, 3]);
    expect(unhiddenTickets(tickets, before)).toBe(unhiddenTickets(tickets, before));
    expect(ids(unhiddenTickets(tickets, Date.parse("2026-01-01T00:00:00.000Z")))).toEqual([
      1, 2, 3, 4,
    ]);
    expect(unhiddenTickets(tickets, null)).toBe(tickets);
    expect(unhiddenTickets(tickets, Date.parse("2025-01-01T00:00:00.000Z"))).toBe(tickets);
  });
});

describe("the Tickets page's part of the state", () => {
  afterEach(closeHandles);

  test("a load of the open project keeps the view and the selection; another project starts afresh", async () => {
    const { app, handle } = await loadedApp(3);
    const [first] = app.getState().project?.tickets ?? [];
    app.actions.showTicketsView("backlog");
    app.actions.selectTicket(first?.id ?? -1);
    expect(await app.actions.load(handle)).toBe(true);
    expect(app.getState().ticketsPage).toEqual({ view: "backlog", selected: first?.id ?? -1 });

    const other = await loadedApp(2);
    expect(await app.actions.load(other.handle)).toBe(true);
    expect(app.getState().ticketsPage).toEqual({ view: "board", selected: null });
  });

  test("a write that reads the tickets again keeps the selected ticket that is still there", async () => {
    const { app } = await loadedApp(5);
    const ticket = app.getState().project?.tickets.find((each) => each.status === "In progress");
    app.actions.selectTicket(ticket?.id ?? -1);
    expect(await app.actions.removeStatus("In progress", "To do")).toBeDefined();
    expect(app.getState().ticketsPage.selected).toBe(ticket?.id ?? -1);
  });
});
