import { describe, expect, test } from "bun:test";
import {
  cardAt,
  cellGeometry,
  DENSITIES,
  fitDensity,
  planHeight,
} from "../../../src/core/plan/geometry.ts";
import { LANE_KINDS } from "../../../src/core/plan/lanes.ts";
import { layoutPlan } from "../../../src/core/plan/layout.ts";
import {
  EDGE_ARROW,
  EDGE_E,
  EDGE_N,
  EDGE_S,
  EDGE_W,
  EdgeStyle,
  edgeCells,
  edgeGlyph,
  routeEdges,
} from "../../../src/core/plan/routing.ts";
import { traceOf } from "../../../src/core/plan/trace.ts";
import { PLAN_BIG, planTicket } from "../../fixtures/plans.ts";

const graph = layoutPlan({ tickets: PLAN_BIG, outside: new Map(), lanes: LANE_KINDS.assignee });
const idOf = (title: string) => PLAN_BIG.find((ticket) => ticket.title === title)?.id ?? 0;

describe("the fixture plan", () => {
  test("has 60 tickets in 13 assignee lanes, with no problem", () => {
    expect(graph.layout.nodes).toHaveLength(60);
    expect(graph.layout.lanes).toHaveLength(13);
    expect(graph.layout.problems).toEqual([]);
  });
});

describe("geometry and routing", () => {
  for (const density of DENSITIES) {
    test(`${density}: cards do not overlap and stay clear of trunks and tracks`, () => {
      const geometry = cellGeometry(graph, density);
      const owner = new Map<string, number>();
      for (const [id, p] of geometry.positions) {
        for (let y = p.y; y < p.y + geometry.nodeH; y++) {
          for (let x = p.x; x < p.x + geometry.nodeW; x++) {
            expect(owner.has(`${x},${y}`)).toBe(false);
            owner.set(`${x},${y}`, id);
          }
        }
      }
      const edges = edgeCells(routeEdges(graph, geometry), null);
      for (let i = 0; i < edges.mask.length; i++) {
        if (edges.mask[i] === 0) continue;
        const x = i % geometry.width;
        const y = Math.floor(i / geometry.width);
        expect(cardAt(geometry, x, y)).toBeNull();
      }
    });

    test(`${density}: every dependency ends in an arrowhead left of its card`, () => {
      const geometry = cellGeometry(graph, density);
      const edges = edgeCells(routeEdges(graph, geometry), null);
      for (const node of graph.layout.nodes) {
        if ((graph.waitsFor.get(node.ticket) ?? []).length === 0) continue;
        const p = geometry.positions.get(node.ticket);
        if (p === undefined) throw new Error(`no position for ${node.ticket}`);
        expect((edges.mask[p.y * geometry.width + p.x - 1] ?? 0) & EDGE_ARROW).toBe(EDGE_ARROW);
      }
    });

    test(`${density}: two sources never share a trunk column in a gutter`, () => {
      const geometry = cellGeometry(graph, density);
      const seen = new Map<string, string>();
      for (const [key, column] of geometry.trunks) {
        const step = key.slice(0, key.indexOf(":"));
        expect(seen.has(`${step}:${column}`)).toBe(false);
        seen.set(`${step}:${column}`, key);
      }
    });
  }

  test("the densities get smaller, and fit picks the densest that fits", () => {
    const [mini, compact, normal] = DENSITIES.map((density) => cellGeometry(graph, density));
    if (mini === undefined || compact === undefined || normal === undefined) throw new Error();
    expect(mini.width).toBeLessThan(compact.width);
    expect(compact.height).toBeLessThan(normal.height);
    expect(fitDensity(graph, normal.width, normal.height)).toBe("normal");
    expect(fitDensity(graph, compact.width, compact.height)).toBe("compact");
    expect(fitDensity(graph, 20, 5)).toBe("compact");
    expect(fitDensity(graph, 20, 5, cellGeometry, "mini")).toBe("mini");
    for (const density of DENSITIES) {
      expect(planHeight(graph, density)).toBe(cellGeometry(graph, density).height);
    }
  });

  test("a trace lights its edges and leaves the others faded", () => {
    const geometry = cellGeometry(graph, "normal");
    const routes = routeEdges(graph, geometry);
    const { style } = edgeCells(routes, traceOf(graph, idOf("Onboarding screens")));
    const styles = new Set(style);
    expect(styles.has(EdgeStyle.needs)).toBe(true);
    expect(styles.has(EdgeStyle.unblocks)).toBe(true);
    expect(styles.has(EdgeStyle.faded) || styles.has(EdgeStyle.fadedDone)).toBe(true);
    expect(styles.has(EdgeStyle.open)).toBe(false);
  });
});

describe("routes", () => {
  test("are made once and styled again for each trace, as routing with the trace would", () => {
    const geometry = cellGeometry(graph, "compact");
    const routes = routeEdges(graph, geometry);
    expect(routes.edges).toHaveLength(
      [...graph.waitsFor.values()].reduce((sum, deps) => sum + deps.length, 0),
    );
    const plain = edgeCells(routes, null);
    const traced = edgeCells(routes, traceOf(graph, idOf("Checkout")));
    expect(edgeCells(routes, null)).toEqual(plain);
    expect(traced.style).not.toEqual(plain.style);
    // A traced edge is drawn alone: a lit cell holds no direction the routes do not put there.
    let lit = 0;
    for (let i = 0; i < traced.style.length; i++) {
      if ((traced.style[i] ?? 0) < EdgeStyle.needs) continue;
      lit++;
      expect((traced.mask[i] ?? 0) & ~(plain.mask[i] ?? 0)).toBe(0);
    }
    expect(lit).toBeGreaterThan(0);
  });

  test("an edge from a complete source is done, and from an outside card faded", () => {
    const small = layoutPlan({
      tickets: [
        planTicket(1, { category: "complete" }),
        planTicket(2),
        planTicket(3, { dependsOn: [1, 2] }),
        planTicket(4, { dependsOn: [3] }),
      ],
      outside: new Map([[2, true]]),
      lanes: LANE_KINDS.none,
    });
    const routes = routeEdges(small, cellGeometry(small, "normal"));
    const styleOf = (source: number, trace: Parameters<typeof edgeCells>[1]) => {
      const edge = routes.edges.find((each) => each.source === source);
      const only = { ...routes, edges: edge === undefined ? [] : [edge] };
      return new Set(edgeCells(only, trace).style);
    };
    expect(styleOf(1, null)).toEqual(new Set([EdgeStyle.none, EdgeStyle.done]));
    expect(styleOf(2, null)).toEqual(new Set([EdgeStyle.none, EdgeStyle.faded]));
    expect(styleOf(3, null)).toEqual(new Set([EdgeStyle.none, EdgeStyle.open]));
    expect(styleOf(2, traceOf(small, 3))).toEqual(new Set([EdgeStyle.none, EdgeStyle.needs]));
    expect(styleOf(1, traceOf(small, 4))).toEqual(new Set([EdgeStyle.none, EdgeStyle.needs]));
    expect(styleOf(3, traceOf(small, 1))).toEqual(new Set([EdgeStyle.none, EdgeStyle.unblocks]));
    expect(styleOf(1, traceOf(small, 2))).toEqual(new Set([EdgeStyle.none, EdgeStyle.fadedDone]));
  });

  test("glyphs: light lines, heavy when lit, and the arrowhead", () => {
    expect(edgeGlyph(EDGE_E | EDGE_W, EdgeStyle.open)).toBe("─");
    expect(edgeGlyph(EDGE_N | EDGE_S, EdgeStyle.needs)).toBe("┃");
    expect(edgeGlyph(EDGE_N | EDGE_E | EDGE_S | EDGE_W, EdgeStyle.faded)).toBe("┼");
    expect(edgeGlyph(EDGE_ARROW | EDGE_W, EdgeStyle.unblocks)).toBe("▶");
  });

  test("cardAt finds the card under a cell and nothing between cards", () => {
    const geometry = cellGeometry(graph, "normal");
    for (const [id, p] of geometry.positions) {
      expect(cardAt(geometry, p.x, p.y)).toBe(id);
      expect(cardAt(geometry, p.x + geometry.nodeW - 1, p.y + geometry.nodeH - 1)).toBe(id);
      expect(cardAt(geometry, p.x - 1, p.y)).toBeNull();
    }
    expect(cardAt(geometry, 0, 0)).toBeNull();
  });
});
