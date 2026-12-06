import { textWidth } from "./text.ts";

/**
 * A diagram laid out in terminal cells: boxes, frames, routed edges, labels and free texts. Every
 * kind of diagram gives this one shape, so drawing, hit testing and highlighting are shared.
 */

/** What a box or a line stands for; the drawing maps each to a theme token. */
export type Tone =
  /** An ordinary box: a flowchart node, a state, a C4 element, a participant. */
  | "node"
  /** Where a flow starts or ends: a flowchart stadium. */
  | "terminal"
  /** A decision: a flowchart diamond, a state choice. */
  | "decision"
  /** A database or a queue. */
  | "store"
  /** A C4 person or a sequence actor. */
  | "person"
  /** A C4 element outside the system described. */
  | "external"
  /** A frame: a subgraph, a boundary, a composite state, a sequence block. */
  | "group"
  /** A sequence note. */
  | "note"
  /** A sequence lifeline. */
  | "line"
  /** A state diagram's start and end dots. */
  | "marker";

export type Shape =
  | "rect"
  | "round"
  | "stadium"
  | "diamond"
  | "cylinder"
  | "person"
  | "note"
  /** A double border: a mind map's bang. */
  | "bang"
  /** A dashed border with round corners: a mind map's cloud. */
  | "cloud"
  /** A one-cell dot: a state diagram's start. */
  | "start"
  /** A one-cell dot: a state diagram's end. */
  | "end"
  /** A subgraph, boundary, composite state or sequence block: drawn under everything, not selectable. */
  | "frame";

export interface SceneLine {
  readonly text: string;
  /** `title` (the default) is bold, `meta` muted, `body` plain. */
  readonly style?: "title" | "meta" | "body";
}

/** Rows of cells in columns, drawn left-aligned under a divider below a box's lines. */
export interface SceneTable {
  /** Each column's width in cells and style; a column no row fills has width 0 and no gap. */
  readonly columns: readonly { readonly width: number; readonly style: "body" | "meta" }[];
  readonly rows: readonly (readonly string[])[];
}

/** Blank cells between two columns of a table. */
export const TABLE_GAP = 2;

/** A table's width in cells. */
export function tableWidth(table: SceneTable): number {
  const used = table.columns.filter((column) => column.width > 0);
  return used.reduce((sum, column) => sum + column.width, 0) + TABLE_GAP * (used.length - 1);
}

export interface SceneBox {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly shape: Shape;
  readonly tone: Tone;
  readonly lines: readonly SceneLine[];
  readonly selectable: boolean;
  /** Stays at the top while the view pans down: a sequence diagram's participants. */
  readonly sticky?: boolean;
  /** What a focused box says about itself. */
  readonly detail?: string;
  /** An ER entity's attributes. */
  readonly table?: SceneTable;
}

export type Cell = readonly [number, number];

export interface EdgeLabel {
  readonly text: string;
  readonly x: number;
  readonly y: number;
}

export interface SceneEdge {
  readonly id: string;
  readonly from: string | null;
  readonly to: string | null;
  /** Every cell of the route in order; the last one holds the arrowhead. */
  readonly cells: readonly Cell[];
  readonly dashed: boolean;
  readonly arrowEnd: boolean;
  /** Lower layers are drawn first; a higher layer replaces their cells instead of joining them. */
  readonly layer: number;
  /** Drawn heavy and in its tone even when nothing is focused: an activation bar. */
  readonly heavy?: boolean;
  readonly tone?: Tone;
  readonly label?: EdgeLabel;
  /** Cardinality glyphs, one cell each, over the two cells of the route next to each box. */
  readonly marks?: readonly EdgeLabel[];
  /** Meets its target with a junction on the border, as an edge with no arrowhead may. */
  readonly joinsEnd?: boolean;
  readonly selectable: boolean;
  /** What a focused edge says about itself. */
  readonly detail?: string;
}

export interface SceneText {
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly tone: Tone;
  readonly bold?: boolean;
  /** The box it belongs to: it stays bright while the box does. */
  readonly box?: string;
}

export interface Scene {
  readonly width: number;
  readonly height: number;
  /** Frames first, outer before inner, then the other boxes. */
  readonly boxes: readonly SceneBox[];
  readonly edges: readonly SceneEdge[];
  readonly texts: readonly SceneText[];
  /** Rows at the top that stay while the view pans down. */
  readonly stickyTop: number;
  /** What the arrows move between: boxes, or a sequence diagram's messages. */
  readonly navigation: "boxes" | "messages";
}

export type Focus = { readonly box: string } | { readonly edge: string } | null;

/** How an edge is drawn under a focus; a higher one wins a shared cell. */
export const EdgeLight = {
  /** Something else is focused. */
  faded: 1,
  plain: 2,
  /** In its own tone: a lifeline or activation bar of a bright participant. */
  toned: 3,
  /** Into the focused box. */
  into: 4,
  /** Out of the focused box. */
  out: 5,
  /** The focused edge. */
  focused: 6,
} as const;
export type EdgeLight = (typeof EdgeLight)[keyof typeof EdgeLight];

export const isLit = (light: number): boolean => light >= EdgeLight.into;

export interface Highlight {
  readonly focus: Focus;
  /** Boxes that stay bright: the focused one and its neighbours. */
  readonly bright: ReadonlySet<string>;
  readonly edgeLight: ReadonlyMap<string, EdgeLight>;
}

/**
 * A focused box lights its outgoing and incoming edges and its neighbours; a focused edge lights
 * itself and its ends. Lifelines and activation bars follow their participant.
 */
export function highlightOf(scene: Scene, focus: Focus): Highlight {
  const bright = new Set<string>();
  const edgeLight = new Map<string, EdgeLight>();
  for (const edge of scene.edges) {
    edgeLight.set(
      edge.id,
      focus !== null
        ? EdgeLight.faded
        : edge.tone !== undefined
          ? EdgeLight.toned
          : EdgeLight.plain,
    );
  }
  if (focus !== null && "box" in focus) {
    bright.add(focus.box);
    for (const edge of scene.edges) {
      if (!edge.selectable) continue;
      if (edge.from === focus.box) {
        edgeLight.set(edge.id, EdgeLight.out);
        if (edge.to !== null) bright.add(edge.to);
      } else if (edge.to === focus.box) {
        edgeLight.set(edge.id, EdgeLight.into);
        if (edge.from !== null) bright.add(edge.from);
      }
    }
  } else if (focus !== null) {
    const edge = scene.edges.find((e) => e.id === focus.edge);
    if (edge !== undefined) {
      edgeLight.set(edge.id, EdgeLight.focused);
      if (edge.from !== null) bright.add(edge.from);
      if (edge.to !== null) bright.add(edge.to);
    }
  }
  if (focus !== null) {
    for (const edge of scene.edges) {
      if (edge.selectable) continue;
      const own = edge.from !== null && bright.has(edge.from);
      edgeLight.set(edge.id, own ? EdgeLight.toned : EdgeLight.faded);
    }
  }
  return { focus, bright, edgeLight };
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const inside = (x: number, y: number, r: Rect) =>
  x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

/** The selectable box under a cell, the smallest first so a node wins over its frame. */
export function boxAt(scene: Scene, x: number, y: number, sticky = false): SceneBox | null {
  let best: SceneBox | null = null;
  for (const box of scene.boxes) {
    if (!box.selectable || (box.sticky ?? false) !== sticky || !inside(x, y, box)) continue;
    if (best === null || box.w * box.h < best.w * best.h) best = box;
  }
  return best;
}

/** The selectable edge whose route or label passes through a cell. */
export function edgeAt(scene: Scene, x: number, y: number): SceneEdge | null {
  for (const edge of scene.edges) {
    if (!edge.selectable) continue;
    if (edge.cells.some(([cx, cy]) => cx === x && cy === y)) return edge;
    const label = edge.label;
    if (
      label !== undefined &&
      y === label.y &&
      x >= label.x &&
      x < label.x + textWidth(label.text)
    ) {
      return edge;
    }
  }
  return null;
}

export type Direction = "up" | "down" | "left" | "right";

/**
 * The nearest selectable box in a direction, by centre, off-axis distance counting double. From
 * no box, or one that is gone, the first selectable box.
 */
export function neighbourBox(
  scene: Scene,
  from: string | null,
  direction: Direction,
): string | null {
  const boxes = scene.boxes.filter((box) => box.selectable);
  const origin = boxes.find((box) => box.id === from);
  if (origin === undefined) return boxes[0]?.id ?? null;
  const ox = origin.x + origin.w / 2;
  const oy = origin.y + origin.h / 2;
  let best: string | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const box of boxes) {
    if (box === origin) continue;
    const dx = box.x + box.w / 2 - ox;
    // A cell is about twice as tall as it is wide.
    const dy = (box.y + box.h / 2 - oy) * 2;
    const along =
      direction === "right" ? dx : direction === "left" ? -dx : direction === "down" ? dy : -dy;
    const across = direction === "left" || direction === "right" ? Math.abs(dy) : Math.abs(dx);
    if (along <= 0) continue;
    const score = along + across * 2;
    if (score < bestScore) {
      bestScore = score;
      best = box.id;
    }
  }
  return best;
}

/** The scene rectangle a focus takes, to bring it into view; a sticky box counts as its top row. */
export function focusRect(scene: Scene, focus: Focus): Rect | null {
  if (focus === null) return null;
  if ("box" in focus) {
    const box = scene.boxes.find((b) => b.id === focus.box);
    if (box === undefined) return null;
    return box.sticky === true
      ? { x: box.x, y: scene.stickyTop, w: box.w, h: 1 }
      : { x: box.x, y: box.y, w: box.w, h: box.h };
  }
  const edge = scene.edges.find((e) => e.id === focus.edge);
  if (edge === undefined || edge.cells.length === 0) return null;
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  const add = (x: number, y: number, w: number) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + w - 1);
    y1 = Math.max(y1, y);
  };
  for (const [x, y] of edge.cells) add(x, y, 1);
  if (edge.label !== undefined) add(edge.label.x, edge.label.y, textWidth(edge.label.text));
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * The part of a scene anything is drawn in, with a one-cell margin left and right. Rows a sticky
 * header keeps at the top are kept.
 */
export function sceneBounds(scene: Scene): Rect {
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  const add = (x: number, y: number, w: number, h: number) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + w - 1);
    y1 = Math.max(y1, y + h - 1);
  };
  for (const box of scene.boxes) add(box.x, box.y, box.w, box.h);
  for (const edge of scene.edges) {
    for (const [x, y] of edge.cells) add(x, y, 1, 1);
    if (edge.label !== undefined) add(edge.label.x, edge.label.y, textWidth(edge.label.text), 1);
  }
  for (const text of scene.texts) add(text.x, text.y, textWidth(text.text), 1);
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 1, h: 1 };
  const top = scene.stickyTop > 0 ? 0 : y0;
  const left = Math.max(0, x0 - 1);
  const right = Math.min(scene.width - 1, x1 + 1);
  return { x: left, y: top, w: right + 1 - left, h: y1 + 1 - top };
}
