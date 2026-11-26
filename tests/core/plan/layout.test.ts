import { describe, expect, test } from "bun:test";
import { HacopaError } from "../../../src/core/errors.ts";
import { cellGeometry, neighbourOf } from "../../../src/core/plan/geometry.ts";
import {
  compareLaneNames,
  LANE_KINDS,
  type LaneKind,
  type PlanTicket,
} from "../../../src/core/plan/lanes.ts";
import { layoutPlan, type PlanGraph, planInput } from "../../../src/core/plan/layout.ts";
import type { PlanFilters } from "../../../src/core/plan/record.ts";
import { planText } from "../../../src/core/plan/text.ts";
import { traceOf } from "../../../src/core/plan/trace.ts";
import { planTicket } from "../../fixtures/plans.ts";

const NO_FILTERS: PlanFilters = {
  include: { tickets: [], milestones: [] },
  exclude: { tickets: [], milestones: [] },
};

function lay(tickets: readonly PlanTicket[], lanes: LaneKind = LANE_KINDS.assignee): PlanGraph {
  return layoutPlan({ tickets, outside: new Map(), lanes });
}

const stepOf = (graph: PlanGraph, id: number) => graph.nodes.get(id)?.step;

describe("plan layout", () => {
  // 1 ← 2, 1 ← 3, then 4 waits for 2 and 3.
  const tickets = [
    planTicket(1, { title: "Item a", assignee: "infra", category: "complete" }),
    planTicket(2, { title: "Item b", assignee: "backend", dependsOn: [1] }),
    planTicket(3, { title: "Item c", assignee: "backend", category: "started", dependsOn: [1] }),
    planTicket(4, { title: "Item d", assignee: "frontend", dependsOn: [2, 3] }),
  ];

  test("a column is one past the deepest dependency, a lane is the assignee", () => {
    const graph = lay(tickets);
    expect(graph.layout.lanes.map((lane) => lane.name)).toEqual(["backend", "frontend", "infra"]);
    expect([1, 2, 3, 4].map((id) => stepOf(graph, id))).toEqual([0, 1, 1, 2]);
    expect(graph.layout.steps).toBe(3);
    // 2 and 3 share a lane and a step, so the lane grows a row.
    expect(graph.laneRows[0]).toBe(2);
  });

  test("readiness: ready when everything waited for is complete, blocked otherwise", () => {
    const readiness = Object.fromEntries(
      lay(tickets).layout.nodes.map((node) => [node.ticket, node.readiness]),
    );
    expect(readiness).toEqual({ 1: "done", 2: "ready", 3: "in-progress", 4: "blocked" });
  });

  test("a cycle or a missing ticket is reported, not fatal", () => {
    const graph = lay(
      [
        planTicket(1, { dependsOn: [2] }),
        planTicket(2, { dependsOn: [1] }),
        planTicket(3, { dependsOn: [99] }),
      ],
      LANE_KINDS.none,
    );
    expect(graph.layout.nodes).toHaveLength(3);
    expect(graph.layout.problems).toEqual([
      { rule: "unknown-dependency", ticket: 3 },
      { rule: "cycle", ticket: 1 },
    ]);
    expect(graph.layout.lanes).toEqual([{ key: null, name: null }]);
  });

  test("the text version writes dependencies as ticket ids", () => {
    const text = planText(lay(tickets));
    expect(text).toContain("⊘ #4 Item d");
    expect(text).toContain("← #2, #3");
  });

  test("the layout is the plan show JSON: lanes, steps, nodes and problems", () => {
    const graph = lay(tickets.slice(0, 2));
    expect(JSON.parse(JSON.stringify(graph.layout))).toEqual({
      lanes: [
        { key: "assignee:backend", name: "backend" },
        { key: "assignee:infra", name: "infra" },
      ],
      steps: 2,
      nodes: [
        { ticket: 2, lane: 0, step: 1, slot: 0, readiness: "ready", outside: false },
        { ticket: 1, lane: 1, step: 0, slot: 0, readiness: "done", outside: false },
      ],
      problems: [],
    });
  });

  test("inside a lane and a step, cards keep the rank order they come in", () => {
    const graph = lay([planTicket(5), planTicket(2), planTicket(9)], LANE_KINDS.none);
    expect(graph.layout.nodes.map((node) => [node.ticket, node.slot])).toEqual([
      [5, 0],
      [2, 1],
      [9, 2],
    ]);
  });

  test("an empty plan has no nodes, one lane when lanes are off, and says so as text", () => {
    const off = lay([], LANE_KINDS.none);
    expect(off.layout).toEqual({
      lanes: [{ key: null, name: null }],
      steps: 0,
      nodes: [],
      problems: [],
    });
    expect(lay([]).layout.lanes).toEqual([]);
    expect(planText(off)).toBe("the plan holds no tickets");
    expect(cellGeometry(off, "normal").positions.size).toBe(0);
  });

  test("a long chain lays out without running out of stack", () => {
    const chain = Array.from({ length: 20_000 }, (_, i) =>
      planTicket(i + 1, { dependsOn: i === 0 ? [] : [i] }),
    );
    const graph = lay(chain.reverse(), LANE_KINDS.none);
    expect(graph.layout.steps).toBe(20_000);
    expect(stepOf(graph, 20_000)).toBe(19_999);
  });
});

describe("plan trace", () => {
  // 1 ← 2 ← 4, 1 ← 3 ← 4, and 5 on its own.
  const graph = lay([
    planTicket(1, { title: "Item a", assignee: "infra", category: "complete" }),
    planTicket(2, { title: "Item b", assignee: "backend", dependsOn: [1] }),
    planTicket(3, { title: "Item c", assignee: "backend", category: "started", dependsOn: [1] }),
    planTicket(4, { title: "Item d", assignee: "frontend", dependsOn: [2, 3] }),
    planTicket(5, { title: "Item e", assignee: "qa" }),
  ]);

  test("needs and unblocks follow every path, in layout order", () => {
    expect(traceOf(graph, 2)).toEqual({ origin: 2, needs: [1], unblocks: [4] });
    expect(traceOf(graph, 1)).toEqual({ origin: 1, needs: [], unblocks: [2, 3, 4] });
    expect(traceOf(graph, 4)).toEqual({ origin: 4, needs: [2, 3, 1], unblocks: [] });
    expect(traceOf(graph, 5)).toEqual({ origin: 5, needs: [], unblocks: [] });
  });

  test("arrows move to the nearest card in that direction, on the cell geometry", () => {
    for (const density of ["mini", "compact", "normal"] as const) {
      const geometry = cellGeometry(graph, density);
      expect(stepOf(graph, neighbourOf(geometry, 1, "right") ?? 0)).toBeGreaterThan(0);
      expect([2, 3]).toContain(neighbourOf(geometry, 4, "left") ?? 0);
      expect(neighbourOf(geometry, 1, "left")).toBeNull();
      expect(neighbourOf(geometry, 3, "up")).toBe(2);
      expect(neighbourOf(geometry, 2, "down")).toBe(3);
      expect(neighbourOf(geometry, 5, "down")).toBeNull();
    }
  });

  test("the nearest card favours the straight line", () => {
    // With lanes off: 1 then 2 on the first row, 3 under 2, and 4 after 2 on the first row.
    const row = lay(
      [
        planTicket(1),
        planTicket(2, { dependsOn: [1] }),
        planTicket(3, { dependsOn: [1] }),
        planTicket(4, { dependsOn: [2] }),
      ],
      LANE_KINDS.none,
    );
    for (const density of ["mini", "compact", "normal"] as const) {
      const geometry = cellGeometry(row, density);
      expect(neighbourOf(geometry, 1, "right")).toBe(2);
      expect(neighbourOf(geometry, 3, "right")).toBe(4);
      expect(neighbourOf(geometry, 4, "left")).toBe(2);
      expect(neighbourOf(geometry, 2, "down")).toBe(3);
      expect(neighbourOf(geometry, 1, "up")).toBeNull();
      expect(neighbourOf(geometry, 99, "up")).toBeNull();
    }
  });

  test("the text version marks the origin, what it needs and what it unblocks", () => {
    const text = planText(graph, traceOf(graph, 2));
    expect(text).toContain("»○ #2 Item b");
    expect(text).toContain("↑✓ #1 Item a");
    expect(text).toContain("↓⊘ #4 Item d");
    expect(text).toContain(" ◐ #3 Item c");
  });

  test("a ticket that is not a card is not-in-plan", () => {
    let error: unknown;
    try {
      traceOf(graph, 42);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(HacopaError);
    expect([(error as HacopaError).code, (error as HacopaError).details]).toEqual([
      "validation",
      { rule: "not-in-plan", id: 42 },
    ]);
  });
});

describe("outside cards", () => {
  // The plan holds milestone M: 3 and 4. 3 waits for 2 outside it, which waits for 1; 5 outside
  // waits for 4 in it.
  const project = [
    planTicket(1, { title: "Upstream", assignee: "ana" }),
    planTicket(2, { title: "Outside", assignee: "bo", dependsOn: [1] }),
    planTicket(3, { title: "In", assignee: "ana", milestone: "M", dependsOn: [2] }),
    planTicket(4, { title: "Also in", assignee: "cy", milestone: "M", category: "complete" }),
    planTicket(5, { title: "Waits for the plan", assignee: "ana", dependsOn: [4] }),
  ];
  const filters: PlanFilters = { ...NO_FILTERS, include: { tickets: [], milestones: ["m"] } };
  const graph = layoutPlan(planInput(filters, project, LANE_KINDS.assignee));
  const node = (id: number) => graph.nodes.get(id);

  test("only direct dependencies of the plan's tickets are drawn, none that wait for it", () => {
    expect(graph.layout.nodes.map((n) => [n.ticket, n.outside])).toEqual([
      [3, false],
      [2, true],
      [4, false],
    ]);
  });

  test("an outside card's own dependencies are not drawn, so it stands in the first step", () => {
    expect(graph.waitsFor.get(2)).toEqual([]);
    expect(node(2)?.step).toBe(0);
    expect(node(3)?.step).toBe(1);
    expect(planText(graph)).toContain("outside the plan");
    expect(planText(graph)).not.toContain("#1");
  });

  test("an outside card is in the lane its own ticket gives", () => {
    expect(graph.layout.lanes.map((lane) => lane.name)).toEqual(["ana", "bo", "cy"]);
    expect(node(2)?.lane).toBe(1);
    const off = layoutPlan(planInput(filters, project, LANE_KINDS.none));
    expect(off.layout.nodes.map((n) => n.lane)).toEqual([0, 0, 0]);
  });

  test("readiness counts an outside dependency that is not complete", () => {
    expect(node(3)?.readiness).toBe("blocked");
    const done = project.map((t) => (t.id === 2 ? { ...t, category: "complete" as const } : t));
    expect(layoutPlan(planInput(filters, done, LANE_KINDS.none)).nodes.get(3)?.readiness).toBe(
      "ready",
    );
  });

  test("an outside card's readiness comes from whether its own dependencies are complete", () => {
    expect(node(2)?.readiness).toBe("blocked");
    const upstreamDone = project.map((t) =>
      t.id === 1 ? { ...t, category: "complete" as const } : t,
    );
    const again = layoutPlan(planInput(filters, upstreamDone, LANE_KINDS.none));
    expect(again.nodes.get(2)?.readiness).toBe("ready");
    const given = layoutPlan({
      tickets: [project[1] as PlanTicket, project[2] as PlanTicket],
      outside: new Map([[2, true]]),
      lanes: LANE_KINDS.none,
    });
    expect(given.nodes.get(2)?.readiness).toBe("ready");
  });

  test("a trace stops at an outside card, and an outside card traces too", () => {
    expect(traceOf(graph, 3)).toEqual({ origin: 3, needs: [2], unblocks: [] });
    expect(traceOf(graph, 2)).toEqual({ origin: 2, needs: [], unblocks: [3] });
  });

  test("an outside ticket the caller gives that no plan ticket depends on is not drawn", () => {
    const extra = layoutPlan({
      tickets: [project[2] as PlanTicket, project[1] as PlanTicket, project[4] as PlanTicket],
      outside: new Map([
        [2, false],
        [5, true],
      ]),
      lanes: LANE_KINDS.none,
    });
    expect(extra.layout.nodes.map((n) => n.ticket)).toEqual([2, 3]);
  });
});

describe("lanes", () => {
  const tickets = [
    planTicket(1, { assignee: "zoe", tags: ["ui"] }),
    planTicket(2, { assignee: null, tags: ["api"] }),
    planTicket(3, { assignee: "Ana", tags: ["ui"] }),
    planTicket(4, { assignee: "ana", tags: [] }),
  ];

  test("off: one lane with no name and no column of lane names", () => {
    const graph = lay(tickets, LANE_KINDS.none);
    expect(graph.layout.lanes).toEqual([{ key: null, name: null }]);
    expect(graph.lanesShown).toBe(false);
    for (const density of ["mini", "compact", "normal"] as const) {
      const geometry = cellGeometry(graph, density);
      expect(geometry.labelW).toBe(0);
      expect(geometry.colX[0]).toBe(0);
    }
    const text = planText(graph);
    expect(text.split("\n")[0]).toBe("step 1");
    expect(text).toContain("\n○ #1 Ticket 1");
  });

  test("by assignee: one lane per assignee ignoring case, sorted, with no assignee last", () => {
    const graph = lay(tickets);
    expect(graph.layout.lanes).toEqual([
      { key: "assignee:ana", name: "Ana" },
      { key: "assignee:zoe", name: "zoe" },
      { key: "assignee", name: null },
    ]);
    expect(graph.laneLabels).toEqual(["Ana", "zoe", "no assignee"]);
    expect(graph.layout.nodes.map((node) => [node.ticket, node.lane])).toEqual([
      [3, 0],
      [4, 0],
      [1, 1],
      [2, 2],
    ]);
    expect(cellGeometry(graph, "normal").labelW).toBeGreaterThan(0);
    expect(planText(graph)).toContain("\nno assignee  ○ #2");
  });

  test("an assignee's name never takes the no-assignee lane", () => {
    const graph = lay([planTicket(1, { assignee: "assignee" }), planTicket(2)]);
    expect(graph.layout.lanes.map((lane) => lane.key)).toEqual(["assignee:assignee", "assignee"]);
  });

  test("a lane kind is one table entry", () => {
    const byTag: LaneKind = {
      laneOf: (ticket) => {
        const tag = ticket.tags[0];
        return tag === undefined ? { key: "tag", name: null } : { key: `tag:${tag}`, name: tag };
      },
      compare: compareLaneNames,
      drawsLanes: true,
      blankLabel: "untagged",
    };
    const kinds = { ...LANE_KINDS, tag: byTag };
    const graph = lay(tickets, kinds.tag);
    expect(graph.laneLabels).toEqual(["api", "ui", "untagged"]);
    expect(graph.layout.nodes.map((node) => node.ticket)).toEqual([2, 1, 3, 4]);
  });
});
