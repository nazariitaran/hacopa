import { describe, expect, test } from "bun:test";
import type { TicketRecord } from "../../../src/core/entities/ticket.ts";
import {
  blockedTickets,
  cyclePath,
  dependencyGraph,
  pickerTickets,
  rankTickets,
  unavailableReason,
} from "../../../src/tui/state/dependency-picker.ts";

function ticket(id: number, title: string, dependsOn: number[] = []): TicketRecord {
  return {
    id,
    title,
    description: null,
    status: "To do",
    category: "unstarted",
    tags: [],
    assignee: null,
    milestone: null,
    dependsOn,
    created: "2026-11-23T10:00:00.000Z",
    updated: "2026-11-23T10:00:00.000Z",
    etag: "abc123",
  };
}

const ids = (tickets: readonly TicketRecord[]) => tickets.map((each) => each.id);

describe("what the picker offers", () => {
  test("every ticket but the one being edited, in the order given", () => {
    const tickets = [ticket(3, "c"), ticket(1, "a"), ticket(2, "b")];
    expect(ids(pickerTickets(tickets, 1))).toEqual([3, 2]);
    expect(ids(pickerTickets(tickets, undefined))).toEqual([3, 1, 2]);
  });

  test("no Done ticket last changed before the cut-off, unless it is picked already", () => {
    const done = (id: number, updated: string): TicketRecord => ({
      ...ticket(id, `done ${id}`),
      status: "Done",
      category: "complete",
      updated,
    });
    const tickets = [
      done(1, "2026-10-01T00:00:00.000Z"),
      ticket(2, "b"),
      done(3, "2026-10-02T00:00:00.000Z"),
      done(4, "2026-12-01T00:00:00.000Z"),
    ];
    const before = Date.parse("2026-11-01T00:00:00.000Z");
    expect(ids(pickerTickets(tickets, undefined, before))).toEqual([2, 4]);
    expect(ids(pickerTickets(tickets, 2, before, new Set([3])))).toEqual([3, 4]);
    expect(ids(pickerTickets(tickets, undefined, null))).toEqual([1, 2, 3, 4]);
  });

  test("the graph holds each ticket's dependencies", () => {
    const tickets = [ticket(1, "a"), ticket(2, "b", [1])];
    expect(dependencyGraph(tickets).get(2)).toEqual([1]);
  });
});

describe("unavailable tickets", () => {
  const tickets = [
    ticket(1, "a"),
    ticket(2, "b", [1]),
    ticket(3, "c", [2]),
    ticket(4, "d", [3, 5]),
    ticket(5, "e"),
  ];
  const graph = dependencyGraph(tickets);

  test("are the tickets that depend on the edited one, directly or through others", () => {
    expect([...blockedTickets(graph, 1)].sort()).toEqual([2, 3, 4]);
    expect([...blockedTickets(graph, 5)]).toEqual([4]);
    expect([...blockedTickets(graph, undefined)]).toEqual([]);
  });

  test("give the reason from the cycle the check finds, with the tickets in between", () => {
    expect(unavailableReason(graph, 1, 2)).toBe("depends on #1");
    expect(unavailableReason(graph, 1, 3)).toBe("depends on #1 via #2");
    expect(unavailableReason(graph, 1, 4)).toBe("depends on #1 via #3 → #2");
    expect(unavailableReason(graph, 1, 5)).toBeUndefined();
    expect(unavailableReason(graph, undefined, 2)).toBeUndefined();
  });

  test("a cycle's path reads as ids and arrows", () => {
    expect(cyclePath([2, 1, 2])).toBe("#2 → #1 → #2");
  });
});

describe("the filter", () => {
  const tickets = [
    ticket(120, "Release 12 notes"),
    ticket(5, "Fix 12 crashes"),
    ticket(121, "Other"),
    ticket(12, "The parser"),
    ticket(7, "Board"),
  ];

  test("an exact id comes first, then ids that start with it, then titles", () => {
    expect(ids(rankTickets("12", tickets))).toEqual([12, 120, 121, 5]);
  });

  test("`#12` matches ids alone: the exact id first, then ids that start with it", () => {
    expect(ids(rankTickets("#12", tickets))).toEqual([12, 120, 121]);
    expect(ids(rankTickets(" 12 ", tickets))[0]).toBe(12);
  });

  test("`#12 parser` matches the id and the title together", () => {
    expect(ids(rankTickets("#12 parser", tickets))).toEqual([12]);
    expect(ids(rankTickets("parser #12", tickets))).toEqual([12]);
    expect(ids(rankTickets("#7 parser", tickets))).toEqual([]);
  });

  test("`#1` while ticket 1 is edited lists the other ids that hold it", () => {
    const listed = pickerTickets(
      [ticket(1, "One"), ticket(10, "Ten"), ticket(2, "Two"), ...tickets],
      1,
    );
    expect(ids(rankTickets("#1", listed))).toEqual([10, 120, 121, 12]);
  });

  test("words match titles, ignoring case; an empty filter keeps the order", () => {
    expect(ids(rankTickets("parser", tickets))).toEqual([12]);
    expect(ids(rankTickets("BOARD", tickets))).toEqual([7]);
    expect(ids(rankTickets("", tickets))).toEqual([120, 5, 121, 12, 7]);
  });

  test("an id no ticket has puts nothing first", () => {
    expect(ids(rankTickets("99", tickets))).toEqual([]);
    expect(ids(rankTickets("012", tickets))).toEqual([]);
  });
});
