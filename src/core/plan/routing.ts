import type { CellGeometry } from "./geometry.ts";
import type { PlanGraph } from "./layout.ts";
import type { PlanTrace } from "./trace.ts";

/**
 * Edges are routed at right angles on the cell geometry, once per layout and density; a trace
 * changes only how the routed cells are styled, so `edgeCells` runs again without `routeEdges`.
 */

export const EDGE_N = 1;
export const EDGE_E = 2;
export const EDGE_S = 4;
export const EDGE_W = 8;
/** The cell left of a card where an edge ends. */
export const EDGE_ARROW = 16;

/** How an edge cell is drawn; a higher style wins the cell's colour. */
export const EdgeStyle = {
  none: 0,
  fadedDone: 1,
  faded: 2,
  done: 3,
  open: 4,
  needs: 5,
  unblocks: 6,
} as const;
export type EdgeStyle = (typeof EdgeStyle)[keyof typeof EdgeStyle];

const isLit = (style: number) => style >= EdgeStyle.needs;

/** One drawn dependency: `target` waits for `source`. */
export interface RoutedEdge {
  readonly source: number;
  readonly target: number;
  /** The source is in a `complete` status. */
  readonly complete: boolean;
  /** The source is an outside card, so the edge is faded. */
  readonly outside: boolean;
  /** The path's corners as `x, y` pairs, from the source's right edge to the arrowhead's left. */
  readonly points: readonly number[];
  /** The arrowhead's cell, left of the target. */
  readonly arrowX: number;
  readonly arrowY: number;
}

export interface PlanRoutes {
  readonly width: number;
  readonly height: number;
  readonly edges: readonly RoutedEdge[];
}

export interface EdgeCells {
  /** Direction bits per cell (N, E, S, W), plus the arrowhead bit. */
  readonly mask: Uint8Array;
  readonly style: Uint8Array;
}

export function routeEdges(graph: PlanGraph, geometry: CellGeometry): PlanRoutes {
  const { width, height, positions, nodeW, trunks, tracks } = geometry;
  const edges: RoutedEdge[] = [];
  for (const node of graph.layout.nodes) {
    const to = positions.get(node.ticket);
    if (to === undefined) continue;
    for (const dep of graph.waitsFor.get(node.ticket) ?? []) {
      const source = graph.nodes.get(dep);
      const from = positions.get(dep);
      if (source === undefined || from === undefined || source.step >= node.step) continue;
      const start = from.x + nodeW;
      const end = to.x - 2;
      const exit = trunks.get(`${source.step + 1}:${dep}`);
      let points: number[];
      if (node.step === source.step + 1) {
        points =
          exit === undefined || from.y === to.y
            ? [start, from.y, end, to.y]
            : [start, from.y, exit, from.y, exit, to.y, end, to.y];
      } else {
        const track = tracks.get(dep) ?? from.y;
        const entry = trunks.get(`${node.step}:${dep}`) ?? end;
        const out = exit ?? start;
        points = [start, from.y, out, from.y, out, track, entry, track, entry, to.y, end, to.y];
      }
      edges.push({
        source: dep,
        target: node.ticket,
        complete: graph.tickets.get(dep)?.category === "complete",
        outside: source.outside,
        points,
        arrowX: end + 1,
        arrowY: to.y,
      });
    }
  }
  return { width, height, edges };
}

/** Marks one cell of an edge of style `s`. */
function mark(mask: Uint8Array, style: Uint8Array, i: number, bits: number, s: number): void {
  const current = style[i] as number;
  // A lit edge is drawn alone, so a traced path has no stubs from the faded ones under it.
  if (isLit(s) && !isLit(current)) {
    mask[i] = bits;
    style[i] = s;
  } else if (isLit(s) || !isLit(current)) {
    mask[i] = (mask[i] as number) | bits;
    if (s >= current) style[i] = s;
  }
}

/** The routed edges as cells, styled by the trace when there is one. */
export function edgeCells(routes: PlanRoutes, trace: PlanTrace | null): EdgeCells {
  const { width, height } = routes;
  const mask = new Uint8Array(width * height);
  const style = new Uint8Array(width * height);
  const needs = new Set(trace?.needs);
  const unblocks = new Set(trace?.unblocks);
  const origin = trace?.origin;
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height;

  for (const edge of routes.edges) {
    const { source, target, points } = edge;
    const s =
      trace !== null && needs.has(source) && (target === origin || needs.has(target))
        ? EdgeStyle.needs
        : trace !== null && unblocks.has(target) && (source === origin || unblocks.has(source))
          ? EdgeStyle.unblocks
          : trace !== null || edge.outside
            ? edge.complete
              ? EdgeStyle.fadedDone
              : EdgeStyle.faded
            : edge.complete
              ? EdgeStyle.done
              : EdgeStyle.open;
    for (let k = 0; k + 3 < points.length; k += 2) {
      const x = points[k] as number;
      const y = points[k + 1] as number;
      const tx = points[k + 2] as number;
      const ty = points[k + 3] as number;
      // A segment is straight, so its ends being inside the plan puts all of it inside.
      if ((x === tx && y === ty) || !inside(x, y) || !inside(tx, ty)) continue;
      const horizontal = y === ty;
      const forward = horizontal ? tx > x : ty > y;
      const leave = horizontal ? (forward ? EDGE_E : EDGE_W) : forward ? EDGE_S : EDGE_N;
      const enter = horizontal ? (forward ? EDGE_W : EDGE_E) : forward ? EDGE_N : EDGE_S;
      const step = (horizontal ? 1 : width) * (forward ? 1 : -1);
      const last = ty * width + tx;
      let i = y * width + x;
      mark(mask, style, i, leave, s);
      for (i += step; i !== last; i += step) mark(mask, style, i, leave | enter, s);
      mark(mask, style, last, enter, s);
    }
    if (inside(edge.arrowX, edge.arrowY)) {
      mark(mask, style, edge.arrowY * width + edge.arrowX, EDGE_ARROW, s);
    }
  }
  return { mask, style };
}

const LIGHT = [" ", "│", "─", "╰", "│", "│", "╭", "├", "─", "╯", "─", "┴", "╮", "┤", "┬", "┼"];
const HEAVY = [" ", "┃", "━", "┗", "┃", "┃", "┏", "┣", "━", "┛", "━", "┻", "┓", "┫", "┳", "╋"];

/** The character of an edge cell; a traced edge is drawn with heavy lines. */
export function edgeGlyph(mask: number, style: number): string {
  if ((mask & EDGE_ARROW) !== 0) return "▶";
  return (isLit(style) ? HEAVY : LIGHT)[mask & 15] ?? " ";
}
