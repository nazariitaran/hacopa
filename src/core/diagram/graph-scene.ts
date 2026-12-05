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
/** More unplaced edges or labels, or problems shown with a diagram, than this are one line. */
export const NOTES_EACH = 3;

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

function layOut(spec: GraphSpec, edges: readonly GraphEdge[], labelRoom: boolean) {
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
      // The line, a blank, the label and a blank, as `labelSpot` wants beside a line.
      label: edge.label === undefined ? 0 : textWidth(edge.label) + 3,
    })),
    { gapX: spec.gapX, gapY: spec.gapY, labelRoom },
  );
}

/**
 * Lays out and routes a graph, or gives null when the laid-out graph has more than `maxCells`
 * cells, before any routing. An edge that names no node, or joins a node to itself, is left out.
 *
 * A graph with a label that finds no room, or only on its own line, is laid out again with rows of
 * label room and routed again, and the better drawing (`worseDrawing`) is kept, the first on a tie.
 * Only such a graph pays for a second layout.
 */
export function graphScene(given: GraphSpec, maxCells: number): GraphScene | null {
  const spec = { ...given, groups: soundGroups(given.groups) };
  const edges = usable(spec);
  const first = drawGraph(spec, edges, maxCells, false);
  if (first === null || (first.roomless === 0 && first.onLine === 0)) return first;
  const second = drawGraph(spec, edges, maxCells, true);
  if (second === null) return first;
  return worseDrawing(first, second) ? second : first;
}

/** What a drawing left out: edges with no route, labels with no room, labels over their line. */
export interface LeftOut {
  readonly unrouted: number;
  readonly roomless: number;
  readonly onLine: number;
}

/**
 * Whether drawing `a` is worse than `b`: more edges with no route, else more labels with no room,
 * else more labels on their lines. An edge counts more than any number of labels.
 */
export function worseDrawing(a: LeftOut, b: LeftOut): boolean {
  if (a.unrouted !== b.unrouted) return a.unrouted > b.unrouted;
  if (a.roomless !== b.roomless) return a.roomless > b.roomless;
  return a.onLine > b.onLine;
}

interface Drawing extends GraphScene, LeftOut {}

function drawGraph(
  spec: GraphSpec,
  edges: readonly GraphEdge[],
  maxCells: number,
  labelRoom: boolean,
): Drawing | null {
  const notes: string[] = [];
  const layout = layOut(spec, edges, labelRoom);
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
  // A label takes its spot as soon as its edge is routed, so the edges routed after it go round
  // it rather than through the room beside its line.
  const routes = new Map<number, Cell[]>();
  const labels = new Map<number, EdgeLabel>();
  const unrouted: string[] = [];
  const roomless: Array<{ i: number; note: string }> = [];
  let onLine = 0;
  for (const { edge, i, a, b } of order) {
    const backwards = b.y + b.h <= a.y;
    // A labelled edge is its own net, so "yes" and "no" do not leave on one line.
    const net = edge.label === undefined ? edge.from : `${edge.from}#${i}`;
    const budget = Math.min(ROUTE_STEPS, SCENE_ROUTE_STEPS - router.expanded);
    const cells = budget > 0 ? router.route(a, b, net, backwards ? BACKWARDS : {}, budget) : null;
    if (cells === null) {
      unrouted.push(`no route for the edge from ${name(edge.from)} to ${name(edge.to)}`);
      continue;
    }
    routes.set(i, cells);
    if (edge.label === undefined) continue;
    const length = textWidth(edge.label);
    const spot = labelSpot(router, cells, length, spec.labelsNearSource);
    if (spot === null) {
      roomless.push({ i, note: `no room for the label "${edge.label}"` });
      continue;
    }
    if (spot.onLine) onLine++;
    labels.set(i, { text: edge.label, x: spot.x, y: spot.y });
    // With a blank each side, so no later line runs on against the text.
    router.reserve({ x: spot.x - 1, y: spot.y, w: length + 2, h: 1 });
  }
  roomless.sort((p, q) => p.i - q.i);
  notes.push(
    ...(unrouted.length <= NOTES_EACH ? unrouted : [`${unrouted.length} edges have no route`]),
    ...(roomless.length <= NOTES_EACH
      ? roomless.map((r) => r.note)
      : [`${roomless.length} labels have no room`]),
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
    unrouted: unrouted.length,
    roomless: roomless.length,
    onLine,
  };
}

/** Where a label goes, and whether it interrupts its own line, having found no free spot. */
export interface LabelSpot {
  readonly x: number;
  readonly y: number;
  readonly onLine: boolean;
}

/**
 * A free spot for an edge's label, with a blank each side: first centred above or below a
 * horizontal run or just beside a vertical one, at a cell from the route's middle (or from its
 * source, `nearSource`) outwards; then at every other free spot along the whole route, the first
 * and last cells included, on either side; only then on the line itself.
 */
export function labelSpot(
  router: Router,
  cells: readonly Cell[],
  length: number,
  nearSource: boolean,
): LabelSpot | null {
  const free = (x: number, y: number) => {
    for (let k = -1; k <= length; k++) if (!router.free(x + k, y)) return false;
    return true;
  };
  const byPreference = (from: number, to: number): number[] => {
    const indexes: number[] = [];
    for (let k = from; k < to; k++) indexes.push(k);
    if (!nearSource) {
      const mid = Math.floor(cells.length / 2);
      indexes.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b);
    }
    return indexes;
  };
  const cell = (k: number): Cell => cells[k] ?? [0, 0];
  /** Whether the route runs across, and down, at a cell: a corner does both, as does a lone cell. */
  const runs = (k: number) => {
    if (cells.length === 1) return { across: true, down: true };
    const [x, y] = cell(k);
    let across = false;
    let down = false;
    for (const n of [cells[k - 1], cells[k + 1]]) {
      if (n === undefined) continue;
      if (n[1] === y) across = true;
      if (n[0] === x) down = true;
    }
    return { across, down };
  };
  const half = Math.floor(length / 2);
  const inner = byPreference(1, cells.length - 1);
  for (const k of inner) {
    const [x, y] = cell(k);
    const [, py] = cell(k - 1);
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
    for (const [lx, ly] of candidates) {
      if (free(lx, ly)) return { x: lx, y: ly, onLine: false };
    }
  }
  for (const k of byPreference(0, cells.length)) {
    const [x, y] = cell(k);
    const { across, down } = runs(k);
    if (down) {
      for (const lx of [x + 2, x - 1 - length]) if (free(lx, y)) return { x: lx, y, onLine: false };
    }
    if (!across) continue;
    // Over the cell, nearest centred first.
    for (let shift = 0; shift < length; shift++) {
      for (const lx of shift === 0 ? [x - half] : [x - half - shift, x - half + shift]) {
        if (lx > x || lx + length <= x) continue;
        for (const ly of [y - 1, y + 1]) if (free(lx, ly)) return { x: lx, y: ly, onLine: false };
      }
    }
  }
  // Last resort: on the line itself, which the label then interrupts.
  const onRoute = new Set(cells.map(([x, y]) => router.key(x, y)));
  for (const k of inner) {
    const [x, y] = cell(k);
    const lx = x - half;
    let ok = true;
    for (let c = -1; c <= length && ok; c++) ok = router.freeOrOn(lx + c, y, onRoute);
    if (ok) return { x: lx, y, onLine: true };
  }
  return null;
}
