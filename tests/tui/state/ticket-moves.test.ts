import { describe, expect, test } from "bun:test";
import type { TicketRecord } from "../../../src/core/entities/ticket.ts";
import { placeInList, placeTicket } from "../../../src/tui/state/ticket-moves.ts";

function ticket(id: number): TicketRecord {
  return {
    id,
    title: `Ticket ${id}`,
    description: null,
    status: "Backlog",
    category: "backlog",
    tags: [],
    assignee: null,
    milestone: null,
    dependsOn: [],
    created: "2026-01-01T00:00:00.000Z",
    updated: "2026-01-01T00:00:00.000Z",
    etag: `etag-${id}`,
  };
}

const ids = (tickets: readonly TicketRecord[]) => tickets.map((each) => each.id);

/** A list of four, as the backlog's part of a longer rank order. */
const LIST = [3, 5, 6, 9].map(ticket);

describe("placeInList", () => {
  test("up goes before the ticket above it, down after the one below it", () => {
    expect(placeInList(LIST, 6, "up")).toEqual({ before: 5 });
    expect(placeInList(LIST, 6, "down")).toEqual({ after: 9 });
  });

  test("top goes before the list's first, bottom after its last", () => {
    expect(placeInList(LIST, 6, "top")).toEqual({ before: 3 });
    expect(placeInList(LIST, 5, "bottom")).toEqual({ after: 9 });
  });

  test("a ticket at that end, or not in the list, has no place to go", () => {
    expect(placeInList(LIST, 3, "up")).toBeUndefined();
    expect(placeInList(LIST, 3, "top")).toBeUndefined();
    expect(placeInList(LIST, 9, "down")).toBeUndefined();
    expect(placeInList(LIST, 9, "bottom")).toBeUndefined();
    expect(placeInList(LIST, 4, "down")).toBeUndefined();
    expect(placeInList([], 1, "up")).toBeUndefined();
  });
});

describe("placeTicket", () => {
  const all = [1, 2, 3, 4, 5].map(ticket);

  test("takes the ticket next to its anchor and leaves every other ticket where it was", () => {
    expect(ids(placeTicket(all, ticket(4), { before: 2 }))).toEqual([1, 4, 2, 3, 5]);
    expect(ids(placeTicket(all, ticket(1), { after: 3 }))).toEqual([2, 3, 1, 4, 5]);
    expect(ids(placeTicket(all, ticket(3), "top"))).toEqual([3, 1, 2, 4, 5]);
    expect(ids(placeTicket(all, ticket(3), "bottom"))).toEqual([1, 2, 4, 5, 3]);
  });

  test("puts the record the store gave back in place of the one held", () => {
    const moved = { ...ticket(2), title: "Renamed elsewhere" };
    const placed = placeTicket(all, moved, { after: 5 });
    expect(placed.at(-1)).toBe(moved);
    expect(placed).toHaveLength(5);
  });
});
