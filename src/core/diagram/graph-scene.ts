import { layoutLayered, soundGroups } from "./layered.ts";
import { type RouteOptions, Router } from "./router.ts";
import type {
  Cell,
  EdgeLabel,
  Rect,
  Scene,
  SceneBox,
  SceneEdge,
  SceneLine,
  Shape,
  Tone,
} from "./scene.ts";
import { textWidth } from "./text.ts";

/**
 * Boxes and arrows to a scene, for every diagram drawn with the layered layout (flowchart, state,
 * C4): size the boxes, lay them out, route the edges round them, then find a free spot for each
 * edge's label.
 */

export interface GraphNode {
  readonly id: string;
  readonly shape: Shape;
  readonly tone: Tone;
  readonly lines: readonly SceneLine[];
  readonly group?: string | undefined;
  readonly detail?: string | undefined;
  /** A fixed size; otherwise from the lines. */
  readonly w?: number | undefined;
  readonly h?: number | undefined;
}

export interface GraphGroup {
  readonly id: string;
  readonly label: string;
  readonly parent?: string | undefined;
  readonly tone: Tone;
}

export interface GraphEdge {
  readonly from: string;
  readonly to: string;
  readonly label?: string | undefined;
  readonly dashed?: boolean | undefined;
  readonly arrow?: boolean | undefined;
  readonly detail?: string | undefined;
}

export interface GraphSpec {
  readonly nodes: readonly GraphNode[];
  readonly groups: readonly GraphGroup[];
  readonly edges: readonly GraphEdge[];
  readonly gapX: number;
  readonly gapY: number;
  /** Short labels ("yes", "no") sit next to where the edge starts; long ones in the middle. */
  readonly labelsNearSource: boolean;
}

export interface GraphScene {
  readonly scene: Scene;
  /** About the drawing: an edge with no route, a label with no room. */
  readonly notes: readonly string[];
}

const MARGIN = 3;
/** Room on the right and at the bottom for edges that go round everything. */
const EXTRA_W = 8;
const EXTRA_H = 2;
const BACKWARDS_PENALTY = 1000;
const BACKWARDS: RouteOptions = {
  exit: { right: 0, left: 1, top: 3, bottom: 6 },
  entry: { right: 0, left: 1, bottom: 3, top: 6 },
};
const GROUP_PAD = { x: 3, top: 3, bottom: 2 } as const;
/**
 * Search steps one route may take, and all routes of a diagram together. A route that needs more
 * takes a long detour, and a diagram that needs more is too tangled to read; counting steps rather
 * than time keeps the scene the same on every machine.
 */
export const ROUTE_STEPS = 60_000;
export const SCENE_ROUTE_STEPS = 600_000;
/** More unplaced edges or labels than this are one note, not one each. */
const NOTES_EACH = 3;

function usable(spec: GraphSpec): GraphEdge[] {
  const known = new Set(spec.nodes.map((node) => node.id));
  return spec.edges.filter(
    (edge) => known.has(edge.from) && known.has(edge.to) && edge.from !== edge.to,
  );
}

function sizeOf(node: GraphNode): { w: number; h: number } {
  let widest = 1;
  for (const line of node.lines) widest = Math.max(widest, textWidth(line.text));
  return {
    w: node.w ?? widest + 4,
    h: node.h ?? node.lines.length + 2 + (node.shape === "cylinder" ? 1 : 0),
  };
}

function layOut(spec: GraphSpec, edges: readonly GraphEdge[]) {
  return layoutLayered(
    spec.nodes.map((node) => ({ id: node.id, ...sizeOf(node), group: node.group })),
    spec.groups.map((group) => ({
      id: group.id,
      parent: group.parent,
      pad: GROUP_PAD,
      minW: textWidth(group.label) + 8,
    })),
    edges.map((edge) => ({
      from: edge.from,
      to: edge.to,
      label: edge.label === undefined ? 0 : textWidth(edge.label) + 2,
    })),
    { gapX: spec.gapX, gapY: spec.gapY },
  );
}

/**
 * Lays out and routes a graph, or gives null when the laid-out graph has more than `maxCells`
 * cells, before any routing. An edge that names no node, or joins a node to itself, is left out.
 */
export function graphScene(given: GraphSpec, maxCells: number): GraphScene | null {
  const spec = { ...given, groups: soundGroups(given.groups) };
  const notes: string[] = [];
  const edges = usable(spec);
  const layout = layOut(spec, edges);
  const width = layout.width + 2 * MARGIN + EXTRA_W;
  const height = layout.height + 2 * MARGIN + EXTRA_H;
  if (width * height > maxCells) return null;
  const shift = (r: Rect): Rect => ({ x: r.x + MARGIN, y: r.y + MARGIN, w: r.w, h: r.h });
  const router = new Router(width, height);
  const boxes: SceneBox[] = [];

  // Outer frames first, so an inner frame is drawn over its parent.
  const groupById = new Map(spec.groups.map((group) => [group.id, group]));
  const depth = (id: string): number => {
    let d = 0;
    for (let g = groupById.get(id); g?.parent !== undefined; g = groupById.get(g.parent)) {
      d++;
      if (d > spec.groups.length) break;
    }
    return d;
  };
  const byDepth = [...spec.groups].sort((a, b) => depth(a.id) - depth(b.id));
  for (const group of byDepth) {
    const placed = layout.groups.get(group.id);
    if (placed === undefined) continue;
    const r = shift(placed);
    boxes.push({
      id: `group:${group.id}`,
      ...r,
      shape: "frame",
      tone: group.tone,
      lines: [{ text: group.label }],
      selectable: false,
    });
    router.frame(r);
    router.reserve({ x: r.x + 1, y: r.y, w: textWidth(group.label) + 4, h: 1 });
  }

  const nodeById = new Map(spec.nodes.map((node) => [node.id, node]));
  const name = (id: string) =>
    nodeById
      .get(id)
      ?.lines.map((line) => line.text)
      .join(" ") || id;
  const into = new Map<string, string[]>();
  const outOf = new Map<string, string[]>();
  for (const edge of edges) {
    into.set(edge.to, [...(into.get(edge.to) ?? []), name(edge.from)]);
    const target = edge.label === undefined ? name(edge.to) : `${edge.label}: ${name(edge.to)}`;
    outOf.set(edge.from, [...(outOf.get(edge.from) ?? []), target]);
  }
  const neighbours = (id: string): string => {
    const from = into.get(id) ?? [];
    const to = outOf.get(id) ?? [];
    return [
      name(id),
      from.length > 0 ? `from ${from.join(", ")}` : "",
      to.length > 0 ? `to ${to.join(", ")}` : "",
    ]
      .filter((part) => part !== "")
      .join(" · ");
  };
  const rects = new Map<string, Rect>();
  for (const node of spec.nodes) {
    const placed = layout.nodes.get(node.id);
    if (placed === undefined) continue;
    const r = shift(placed);
    rects.set(node.id, r);
    router.block(r);
    boxes.push({
      id: node.id,
      ...r,
      shape: node.shape,
      tone: node.tone,
      lines: node.lines,
      selectable: true,
      detail: node.detail ?? neighbours(node.id),
    });
  }

  // Short edges first: they have the fewest ways to go, and the long ones can go round them.
  const order = edges
    .map((edge, i) => {
      const a = rects.get(edge.from) ?? { x: 0, y: 0, w: 0, h: 0 };
      const b = rects.get(edge.to) ?? { x: 0, y: 0, w: 0, h: 0 };
      const length =
        Math.abs(a.x - b.x) + Math.abs(a.y - b.y) * 2 + (b.y < a.y ? BACKWARDS_PENALTY : 0);
      return { edge, i, a, b, length };
    })
    .sort((p, q) => p.length - q.length || p.i - q.i);
  const routes = new Map<number, Cell[]>();
  const unrouted: string[] = [];
  for (const { edge, i, a, b } of order) {
    const backwards = b.y + b.h <= a.y;
    // A labelled edge is its own net, so "yes" and "no" do not leave on one line.
    const net = edge.label === undefined ? edge.from : `${edge.from}#${i}`;
    const budget = Math.min(ROUTE_STEPS, SCENE_ROUTE_STEPS - router.expanded);
    const cells = budget > 0 ? router.route(a, b, net, backwards ? BACKWARDS : {}, budget) : null;
    if (cells === null) {
      unrouted.push(`no route for the edge from ${name(edge.from)} to ${name(edge.to)}`);
    } else routes.set(i, cells);
  }
  notes.push(
    ...(unrouted.length <= NOTES_EACH ? unrouted : [`${unrouted.length} edges have no route`]),
  );

  // Labels go where nothing is drawn yet: above or below a horizontal run, beside a vertical one.
  const labels = new Map<number, EdgeLabel>();
  const roomless: string[] = [];
  edges.forEach((edge, i) => {
    const cells = routes.get(i);
    if (edge.label === undefined || cells === undefined) return;
    const length = textWidth(edge.label);
    const spot = labelSpot(router, cells, length, spec.labelsNearSource);
    if (spot === null) {
      roomless.push(`no room for the label "${edge.label}"`);
      return;
    }
    labels.set(i, { text: edge.label, ...spot });
    router.reserve({ x: spot.x, y: spot.y, w: length, h: 1 });
  });
  notes.push(
    ...(roomless.length <= NOTES_EACH ? roomless : [`${roomless.length} labels have no room`]),
  );

  const sceneEdges: SceneEdge[] = [];
  edges.forEach((edge, i) => {
    const cells = routes.get(i);
    if (cells === undefined) return;
    const label = labels.get(i);
    const detail =
      edge.detail ??
      (edge.label === undefined
        ? `${name(edge.from)} → ${name(edge.to)}`
        : `${name(edge.from)} → ${name(edge.to)}: ${edge.label}`);
    sceneEdges.push({
      id: `edge:${i}`,
      from: edge.from,
      to: edge.to,
      cells,
      dashed: edge.dashed ?? false,
      arrowEnd: edge.arrow ?? true,
      layer: 0,
      selectable: true,
      detail,
      ...(label === undefined ? {} : { label }),
    });
  });

  return {
    scene: {
      width,
      height,
      boxes,
      edges: sceneEdges,
      texts: [],
      stickyTop: 0,
      navigation: "boxes",
    },
    notes,
  };
}

function labelSpot(
  router: Router,
  cells: readonly Cell[],
  length: number,
  nearSource: boolean,
): { x: number; y: number } | null {
  const free = (x: number, y: number) => {
    for (let k = -1; k <= length; k++) if (!router.free(x + k, y)) return false;
    return true;
  };
  const indexes: number[] = [];
  for (let k = 1; k < cells.length - 1; k++) indexes.push(k);
  if (!nearSource) {
    const mid = Math.floor(cells.length / 2);
    indexes.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b);
  }
  const half = Math.floor(length / 2);
  for (const k of indexes) {
    const [x, y] = cells[k] ?? [0, 0];
    const [, py] = cells[k - 1] ?? [0, 0];
    const candidates: Array<readonly [number, number]> =
      py === y
        ? [
            [x - half, y - 1],
            [x - half, y + 1],
          ]
        : [
            [x + 2, y],
            [x - 1 - length, y],
          ];
    for (const [lx, ly] of candidates) if (free(lx, ly)) return { x: lx, y: ly };
  }
  // Last resort: on the line itself, which the label then interrupts.
  const onRoute = new Set(cells.map(([x, y]) => router.key(x, y)));
  for (const k of indexes) {
    const [x, y] = cells[k] ?? [0, 0];
    const lx = x - half;
    let ok = true;
    for (let c = -1; c <= length && ok; c++) ok = router.freeOrOn(lx + c, y, onRoute);
    if (ok) return { x: lx, y };
  }
  return null;
}
