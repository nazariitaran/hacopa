import { describe, expect, spyOn, test } from "bun:test";
import * as planGeometry from "../../../src/core/plan/geometry.ts";
import type { PlanRecord } from "../../../src/core/plan/record.ts";
import type { TicketRecord } from "../../../src/core/ticket.ts";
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
  removesLastInclude,
  routesOf,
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
    include: { tickets: [], milestones: [] },
    exclude: { tickets: [], milestones: [] },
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
  test("one included by id leaves the include list only", () => {
    const change = removalChange(plan({ include: { tickets: [1, 2], milestones: [] } }), ticket(2));
    expect(change).toEqual({ include: { tickets: [1] } });
  });

  test("one in by its milestone joins the exclude list", () => {
    const filters = plan({
      include: { tickets: [], milestones: ["Alpha"] },
      exclude: { tickets: [7], milestones: [] },
    });
    expect(removalChange(filters, ticket(2, { milestone: "alpha" }))).toEqual({
      exclude: { tickets: [7, 2] },
    });
  });

  test("one included by id and by its milestone leaves the one list and joins the other", () => {
    const filters = plan({ include: { tickets: [2], milestones: ["Alpha"] } });
    expect(removalChange(filters, ticket(2, { milestone: "Alpha" }))).toEqual({
      include: { tickets: [] },
      exclude: { tickets: [2] },
    });
  });

  test("in a plan with no filters, it joins the exclude list", () => {
    expect(removalChange(plan(), ticket(3))).toEqual({ exclude: { tickets: [3] } });
  });

  test("the last ticket a plan includes, with no milestone included, is refused", () => {
    const one = plan({ include: { tickets: [3], milestones: [] } });
    expect(removesLastInclude(one, 3)).toBe(true);
    expect(removesLastInclude(one, 4)).toBe(false);
    expect(removesLastInclude(plan({ include: { tickets: [3, 4], milestones: [] } }), 3)).toBe(
      false,
    );
    expect(removesLastInclude(plan({ include: { tickets: [3], milestones: ["Alpha"] } }), 3)).toBe(
      false,
    );
    // A plan that includes nothing holds every ticket already; taking one out excludes it.
    expect(removesLastInclude(plan(), 3)).toBe(false);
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
  test("lays out, measures and routes once per input, so a move routes nothing", () => {
    const graph = planGraphOf(TICKETS, PLAN);
    expect(planGraphOf(TICKETS, PLAN)).toBe(graph);
    const start = sizedView();
    const geometry = geometryOf(graph, "normal");
    const routes = routesOf(geometry, graph);
    const first = moveCard(graph, start, "right");
    expect(first.selected).toBe(1);
    const moved = moveCard(graph, first, "right");
    expect(moved.selected).toBe(2);
    expect(geometryOf(graph, "normal")).toBe(geometry);
    expect(routesOf(geometry, graph)).toBe(routes);
    expect(traceShown(graph, start)).toBeNull();
    expect(traceShown(graph, moved)).not.toBe(traceShown(graph, first));
    expect(traceShown(graph, moved)).toBe(traceShown(graph, moved));
  });

  test("fitting the view measures each density once, and drawing the fitted one measures nothing", () => {
    const measured = spyOn(planGeometry, "cellGeometry");
    try {
      const graph = planGraphOf([...TICKETS], PLAN);
      const view = sized(graph, planViewStart(), { width: 20, height: 5 });
      const densities = measured.mock.calls.map(([, density]) => density);
      expect(new Set(densities).size).toBe(densities.length);
      expect(densities).toContain("compact");
      expect(geometryOf(graph, densityOf(graph, view))).toBe(geometryOf(graph, "compact"));
      expect(measured).toHaveBeenCalledTimes(densities.length);
    } finally {
      measured.mockRestore();
    }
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
    expect(view.wheelY).toBeCloseTo(0.25);
    view = wheeled(graph, view, "down", false);
    expect(view).toMatchObject({ top: 3, wheelY: 0 });
    view = wheeled(graph, view, "up", true);
    expect(view).toMatchObject({ left: 0, wheelX: 0 });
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
