import { describe, expect, test } from "bun:test";
import { LINE_E, LINE_N, LINE_S, LINE_W } from "../../../src/core/drawing/picture.ts";
import type { StatusCategory } from "../../../src/core/entities/status.ts";
import { cellGeometry, DENSITIES, type Density } from "../../../src/core/plan/geometry.ts";
import { LANE_CHOICES, LANE_KINDS, type PlanTicket } from "../../../src/core/plan/lanes.ts";
import { layoutPlan } from "../../../src/core/plan/layout.ts";
import {
  EDGE_ARROW,
  EdgeStyle,
  edgeCells,
  type PlanRoutes,
  routeEdges,
} from "../../../src/core/plan/routing.ts";
import { type PlanTrace, traceOf } from "../../../src/core/plan/trace.ts";
import { planTicket } from "../../fixtures/plans.ts";
import { generator } from "../../fixtures/tickets.ts";

/** The whole plan rasterized cell by cell, walking each segment from end to end. */
function wholePlan(routes: PlanRoutes, trace: PlanTrace | null) {
  const { width, height } = routes;
  const mask = new Uint8Array(width * height);
  const style = new Uint8Array(width * height);
  const needs = new Set(trace?.needs);
  const unblocks = new Set(trace?.unblocks);
  const lit = (s: number) => s >= EdgeStyle.needs;
  const mark = (i: number, bits: number, s: number) => {
    const current = style[i] as number;
    if (lit(s) && !lit(current)) {
      mask[i] = bits;
      style[i] = s;
    } else if (lit(s) || !lit(current)) {
      mask[i] = (mask[i] as number) | bits;
      if (s >= current) style[i] = s;
    }
  };
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height;
  for (const edge of routes.edges) {
    const { source, target, points } = edge;
    const s =
      trace !== null && needs.has(source) && (target === trace.origin || needs.has(target))
        ? EdgeStyle.needs
        : trace !== null &&
            unblocks.has(target) &&
            (source === trace.origin || unblocks.has(source))
          ? EdgeStyle.unblocks
          : trace !== null || edge.outside
            ? edge.complete
              ? EdgeStyle.fadedDone
              : EdgeStyle.faded
            : edge.complete
              ? EdgeStyle.done
              : EdgeStyle.open;
    for (let k = 0; k + 3 < points.length; k += 2) {
      const [x, y, tx, ty] = points.slice(k, k + 4) as [number, number, number, number];
      if ((x === tx && y === ty) || !inside(x, y) || !inside(tx, ty)) continue;
      const horizontal = y === ty;
      const forward = horizontal ? tx > x : ty > y;
      const leave = horizontal ? (forward ? LINE_E : LINE_W) : forward ? LINE_S : LINE_N;
      const enter = horizontal ? (forward ? LINE_W : LINE_E) : forward ? LINE_N : LINE_S;
      const step = (horizontal ? 1 : width) * (forward ? 1 : -1);
      const last = ty * width + tx;
      let i = y * width + x;
      mark(i, leave, s);
      for (i += step; i !== last; i += step) mark(i, leave | enter, s);
      mark(last, enter, s);
    }
    if (inside(edge.arrowX, edge.arrowY)) {
      mark(edge.arrowY * width + edge.arrowX, EDGE_ARROW, s);
    }
  }
  return { mask, style };
}

const CATEGORIES: readonly StatusCategory[] = ["backlog", "unstarted", "started", "complete"];

function randomPlan(random: () => number) {
  const pick = (n: number) => Math.floor(random() * n);
  const count = 2 + pick(70);
  const tickets: PlanTicket[] = [];
  const outside = new Map<number, boolean>();
  for (let id = 1; id <= count; id++) {
    const deps = new Set<number>();
    const wanted = id === 1 ? 0 : pick(4);
    for (let k = 0; k < wanted; k++) deps.add(1 + pick(id - 1));
    tickets.push(
      planTicket(id, {
        assignee: random() < 0.2 ? null : `p${pick(5)}`,
        milestone: random() < 0.3 ? null : `m${pick(3)}`,
        tags: random() < 0.5 ? [] : [`t${pick(3)}`],
        category: CATEGORIES[pick(CATEGORIES.length)] ?? "unstarted",
        dependsOn: [...deps].sort((a, b) => a - b),
      }),
    );
    if (random() < 0.1) outside.set(id, random() < 0.5);
  }
  const lanes = LANE_KINDS[LANE_CHOICES[pick(LANE_CHOICES.length)] ?? "none"];
  return layoutPlan({ tickets, outside, lanes });
}

describe("edge cells over a window", () => {
  test("hold the whole plan's cells in the window, over random plans, traces and windows", () => {
    const random = generator(109);
    const pick = (n: number) => Math.floor(random() * n);
    let drawn = 0;
    for (let round = 0; round < 150; round++) {
      const graph = randomPlan(random);
      const density = DENSITIES[pick(DENSITIES.length)] as Density;
      const routes = routeEdges(graph, cellGeometry(graph, density));
      const nodes = graph.layout.nodes;
      const origin = nodes[pick(nodes.length)]?.ticket;
      const trace = origin === undefined || random() < 0.3 ? null : traceOf(graph, origin);
      const whole = wholePlan(routes, trace);
      expect(edgeCells(routes, trace)).toMatchObject(whole);
      for (let view = 0; view < 8; view++) {
        const window = {
          left: pick(routes.width + 20) - 10,
          top: pick(routes.height + 10) - 5,
          width: pick(Math.min(120, routes.width + 10) + 1),
          height: pick(Math.min(40, routes.height + 5) + 1),
        };
        const cells = edgeCells(routes, trace, window);
        expect(cells.mask).toHaveLength(window.width * window.height);
        const mismatches: string[] = [];
        for (let y = 0; y < window.height; y++) {
          for (let x = 0; x < window.width; x++) {
            const px = window.left + x;
            const py = window.top + y;
            const inPlan = px >= 0 && py >= 0 && px < routes.width && py < routes.height;
            const at = py * routes.width + px;
            const want = inPlan ? [whole.mask[at], whole.style[at]] : [0, 0];
            const got = [cells.mask[y * window.width + x], cells.style[y * window.width + x]];
            if (got[0] !== 0) drawn++;
            if (got[0] !== want[0] || got[1] !== want[1]) mismatches.push(`${px},${py}`);
          }
        }
        expect(mismatches).toEqual([]);
      }
    }
    expect(drawn).toBeGreaterThan(1000);
  });
});
