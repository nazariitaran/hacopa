import { describe, expect, test } from "bun:test";
import type { PlanRecord } from "../../../src/core/entities/plan.ts";
import type { TicketRecord } from "../../../src/core/entities/ticket.ts";
import {
  cardAfter,
  cardUnder,
  densityOf,
  geometryOf,
  moveCard,
  type PlanViewState,
  panned,
  planGraphOf,
  planViewStart,
  removalChange,
  sized,
  traceShown,
  wheeled,
} from "../../../src/tui/state/plan-view.ts";

function plan(fields: Partial<PlanRecord> = {}): PlanRecord {
  return {
    id: 1,
    name: "P",
    description: null,
    lanes: "none",
    filter: null,
    missing: [],
    tickets: 0,
    complete: 0,
    etag: "abcdef",
    ...fields,
  };
}

function ticket(id: number, fields: Partial<TicketRecord> = {}): TicketRecord {
  return {
    id,
    title: `Ticket ${id}`,
    description: null,
    status: "To do",
    category: "unstarted",
    tags: [],
    assignee: null,
    milestone: null,
    dependsOn: [],
    created: "",
    updated: "",
    etag: "abcdef",
    ...fields,
  };
}

describe("taking a ticket out of a plan", () => {
  test("a plan with no filter gets one that excludes the ticket", () => {
    expect(removalChange(plan(), 3)).toEqual({ filter: "id != 3" });
  });

  test("a filter gets the ticket's exclusion added, an `or` in parentheses", () => {
    expect(removalChange(plan({ filter: 'milestone = "Alpha"' }), 2)).toEqual({
      filter: 'milestone = "Alpha" and id != 2',
    });
    expect(removalChange(plan({ filter: "id = 1 or id = 2" }), 2)).toEqual({
      filter: "(id = 1 or id = 2) and id != 2",
    });
  });

  test("a last exclusion by id takes the ticket's id", () => {
    expect(removalChange(plan({ filter: 'milestone = "Alpha" and id != 7' }), 2)).toEqual({
      filter: 'milestone = "Alpha" and id not in (7, 2)',
    });
    expect(removalChange(plan({ filter: "id not in (7, 8)" }), 2)).toEqual({
      filter: "id not in (7, 8, 2)",
    });
  });

  test("the last ticket a plan names by id can be taken out", () => {
    expect(removalChange(plan({ filter: "id = 3" }), 3)).toEqual({ filter: "id = 3 and id != 3" });
  });
});

/** 1 ← 2 ← 3, with 4 standing alone. */
const TICKETS = [
  ticket(1),
  ticket(2, { dependsOn: [1] }),
  ticket(3, { dependsOn: [2] }),
  ticket(4),
];

function sizedView(width = 200, height = 40): PlanViewState {
  const graph = planGraphOf(TICKETS, PLAN);
  return sized(graph, planViewStart(), { width, height });
}

const PLAN = plan();

describe("the plan view's state", () => {
  test("a move selects the next card, and the trace follows the selection", () => {
    const graph = planGraphOf(TICKETS, PLAN);
    const start = sizedView();
    const first = moveCard(graph, start, "right");
    expect(first.selected).toBe(1);
    const moved = moveCard(graph, first, "right");
    expect(moved.selected).toBe(2);
    expect(traceShown(graph, start)).toBeNull();
    expect(traceShown(graph, moved)).not.toEqual(traceShown(graph, first));
  });

  test("a view too small for the plan fits it at the compact density", () => {
    const graph = planGraphOf([...TICKETS], PLAN);
    const view = sized(graph, planViewStart(), { width: 20, height: 5 });
    expect(densityOf(graph, view)).toBe("compact");
  });

  test("a new view selects nothing and traces nothing, at the density that fits", () => {
    const view = planViewStart();
    expect(view).toMatchObject({ selected: null, traced: false, density: null, left: 0, top: 0 });
  });

  test("the wheel sums its parts of a cell and pans by the whole ones", () => {
    const graph = planGraphOf(TICKETS, PLAN);
    // A view smaller than the plan, which is 4 rows high at the smallest density.
    let view = sizedView(10, 1);
    for (let i = 0; i < 3; i++) view = wheeled(graph, view, "down", false);
    expect(view.top).toBe(2);
    view = wheeled(graph, view, "down", false);
    expect(view.top).toBe(3);
    view = wheeled(graph, view, "up", true);
    expect(view.left).toBe(0);
    view = wheeled(graph, view, "right", false);
    expect(view.left).toBe(2);
  });

  test("a pan stays inside the plan", () => {
    const graph = planGraphOf(TICKETS, PLAN);
    const view = sizedView(10, 3);
    const geometry = geometryOf(graph, "compact");
    const far = panned(graph, view, 1000, 1000);
    expect(far.left).toBe(geometry.width - 10);
    expect(far.top).toBe(geometry.height - 3);
    expect(panned(graph, far, -5000, -5000)).toMatchObject({ left: 0, top: 0 });
  });

  test("a pan kept for a larger plan is clamped to the plan as drawn now", () => {
    const graph = planGraphOf(TICKETS, PLAN);
    const geometry = geometryOf(graph, "compact");
    // The view is as wide as the plan and two rows shorter than it.
    const size = { width: geometry.width, height: geometry.height - 2 };
    // A pan far past the plan, as one kept from before the plan shrank.
    const stale = { ...sizedView(size.width, size.height), left: 500, top: 500 };
    expect(sized(graph, stale, size)).toMatchObject({ left: 0, top: 2 });
    // The first step pans from the pan as drawn.
    expect(panned(graph, stale, 0, -1)).toMatchObject({ left: 0, top: 1 });
    // A click lands on the card drawn there: 4, below 1 in the first step.
    const p = geometry.positions.get(4);
    if (p === undefined) throw new Error("card 4 is not laid out");
    expect(cardUnder(graph, stale, p.x + 1, p.y - 2)).toBe(4);
  });

  test("the card after one that leaves is the next in layout order, else the one before", () => {
    const graph = planGraphOf(TICKETS, PLAN);
    const order = graph.layout.nodes.map((node) => node.ticket);
    expect(cardAfter(graph, order[0] ?? -1)).toBe(order[1] ?? -1);
    expect(cardAfter(graph, order.at(-1) ?? -1)).toBe(order.at(-2) ?? -1);
  });
});
