import { describe, expect, test } from "bun:test";
import type { StatusCategory, StatusRecord } from "../../../src/core/entities/status.ts";
import type { TicketRecord } from "../../../src/core/entities/ticket.ts";
import {
  type ShownTickets,
  selectionAfterChange,
  viewOrder,
} from "../../../src/tui/state/ticket-selection.ts";
import { TICKET_TABLE_START } from "../../../src/tui/state/ticket-table.ts";

const STATUSES: readonly StatusRecord[] = [
  ["Backlog", "backlog"],
  ["To do", "unstarted"],
  ["In progress", "started"],
  ["Done", "complete"],
].map(([name, category], position) => ({
  id: position + 1,
  name: name ?? "",
  category: category as StatusCategory,
  position,
  isStarting: name === "To do",
  isFixed: name === "Backlog",
}));

function ticket(id: number, status: string, title = `Ticket ${id}`): TicketRecord {
  const category = STATUSES.find((each) => each.name === status)?.category ?? "unstarted";
  return {
    id,
    title,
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

function shown(tickets: readonly TicketRecord[]): ShownTickets {
  return { tickets, statuses: STATUSES, milestones: [] };
}

/** The tickets with `id` in another status. */
function withStatus(tickets: readonly TicketRecord[], id: number, status: string): ShownTickets {
  return shown(tickets.map((each) => (each.id === id ? ticket(id, status, each.title) : each)));
}

function without(tickets: readonly TicketRecord[], id: number): ShownTickets {
  return shown(tickets.filter((each) => each.id !== id));
}

// Rank order is not id order.
const TICKETS: readonly TicketRecord[] = [
  ticket(5, "Backlog"),
  ticket(2, "To do"),
  ticket(7, "Backlog"),
  ticket(1, "Done"),
  ticket(4, "Backlog"),
  ticket(3, "To do"),
];

const ids = (tickets: readonly TicketRecord[]) => tickets.map((each) => each.id);

describe("viewOrder", () => {
  test("the board column by column in status order, each in rank order, without the backlog", () => {
    expect(ids(viewOrder("board", shown(TICKETS), TICKET_TABLE_START))).toEqual([2, 3, 1]);
  });

  test("the backlog in rank order", () => {
    expect(ids(viewOrder("backlog", shown(TICKETS), TICKET_TABLE_START))).toEqual([5, 7, 4]);
  });

  test("the backlog under its own sort, which the table's leaves alone", () => {
    const sort = { column: "id", direction: "ascending" } as const;
    const backlogSorted = { ...TICKET_TABLE_START, backlogSort: sort };
    expect(ids(viewOrder("backlog", shown(TICKETS), backlogSorted))).toEqual([4, 5, 7]);
    const tableSorted = {
      ...TICKET_TABLE_START,
      sort: { ...sort, direction: "descending" },
    } as const;
    expect(ids(viewOrder("backlog", shown(TICKETS), tableSorted))).toEqual([5, 7, 4]);
  });

  test("the backlog's filtered rows under its sort, the same after the unfiltered rows in between", () => {
    const sort = { column: "id", direction: "descending" } as const;
    const filtered = { ...TICKET_TABLE_START, backlogSort: sort, filter: "ticket" };
    const narrowed = { ...filtered, filter: "4" };
    expect(ids(viewOrder("backlog", shown(TICKETS), filtered))).toEqual([7, 5, 4]);
    const first = viewOrder("backlog", shown(TICKETS), narrowed);
    expect(ids(first)).toEqual([4]);
    expect(ids(viewOrder("backlog", shown(TICKETS), { ...narrowed, filter: "" }))).toEqual([
      7, 5, 4,
    ]);
    expect(viewOrder("backlog", shown(TICKETS), narrowed)).toBe(first);
  });

  test("the table under its sort and filter", () => {
    const table = {
      sort: { column: "id", direction: "descending" },
      backlogSort: null,
      filter: "",
    } as const;
    expect(ids(viewOrder("table", shown(TICKETS), table))).toEqual([7, 5, 4, 3, 2, 1]);
  });
});

describe("selectionAfterChange", () => {
  const before = shown(TICKETS);
  const change = (view: "board" | "table" | "backlog", after: ShownTickets, id: number) =>
    selectionAfterChange(view, TICKET_TABLE_START, before, after, id);

  test("a ticket the view still lists stays selected, in whatever column it now is", () => {
    expect(change("board", withStatus(TICKETS, 2, "Done"), 2)).toBe(2);
    expect(change("table", withStatus(TICKETS, 2, "Backlog"), 2)).toBe(2);
    expect(change("backlog", withStatus(TICKETS, 5, "Backlog"), 5)).toBe(5);
  });

  test("a ticket that leaves the backlog hands the selection to the next one in the backlog", () => {
    expect(change("backlog", withStatus(TICKETS, 5, "To do"), 5)).toBe(7);
    expect(change("backlog", withStatus(TICKETS, 7, "Done"), 7)).toBe(4);
  });

  test("the last one hands it to the previous one, and the only one to none", () => {
    expect(change("backlog", withStatus(TICKETS, 4, "To do"), 4)).toBe(7);
    const one = [ticket(5, "Backlog"), ticket(2, "To do")];
    expect(
      selectionAfterChange(
        "backlog",
        TICKET_TABLE_START,
        shown(one),
        withStatus(one, 5, "To do"),
        5,
      ),
    ).toBeNull();
  });

  test("on the board, next means the next card as the columns read, not in rank order", () => {
    // 3 is the last To do card; the next card is the first of Done, 1.
    expect(change("board", without(TICKETS, 3), 3)).toBe(1);
    expect(change("board", withStatus(TICKETS, 3, "Backlog"), 3)).toBe(1);
    // 1 is the last card of the board, so the previous one takes it.
    expect(change("board", without(TICKETS, 1), 1)).toBe(3);
  });

  test("on the table, next is the next row under its sort", () => {
    const table = {
      sort: { column: "id", direction: "descending" },
      backlogSort: null,
      filter: "",
    } as const;
    expect(selectionAfterChange("table", table, before, without(TICKETS, 4), 4)).toBe(3);
  });

  test("on a sorted backlog, next is the next row under the backlog's sort", () => {
    const table = {
      ...TICKET_TABLE_START,
      backlogSort: { column: "id", direction: "descending" },
    } as const;
    // Under the sort 4 is the last row, so 5 before it takes it; rank order would give 7.
    expect(selectionAfterChange("backlog", table, before, without(TICKETS, 4), 4)).toBe(5);
  });

  test("a deleted ticket the view did not list hands on in rank order", () => {
    // 7 is in the backlog, which the board leaves out; 1 follows it in rank order.
    expect(change("board", without(TICKETS, 7), 7)).toBe(1);
  });

  test("with every ticket gone, none", () => {
    const one = [ticket(5, "To do")];
    expect(selectionAfterChange("board", TICKET_TABLE_START, shown(one), shown([]), 5)).toBeNull();
  });
});
