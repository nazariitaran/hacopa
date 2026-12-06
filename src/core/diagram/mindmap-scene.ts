import type { Mindmap, MindmapNode } from "./mindmap.ts";
import type { Cell, Scene, SceneBox, SceneEdge, SceneText, Tone } from "./scene.ts";
import { textWidth } from "./text.ts";

/**
 * A mind map as a scene: the root in the middle, its branches split between its right and left
 * sides, each growing outward as a tree. A node's children are stacked beside it, each subtree in
 * a band of rows of its own, and the node is centred on them. A collapsed node is drawn alone, with
 * how many nodes it hides just outside it. Nothing is routed: every edge is the same three runs.
 */

/** Columns from a node's side to its children's: a line, the trunk, then a line. */
const GAP_X = 5;
/** The trunk's column, counted from the first one outside the parent. */
const TRUNK = 2;
/** Rows between two siblings when either shows children. */
const GAP_Y = 1;
const MARGIN = 2;
/** Each first-level branch draws in one of these, in turn, and its descendants in its tone. */
const BRANCH_TONES: readonly Tone[] = ["node", "terminal", "decision"];
const ROOT_TONE: Tone = "marker";

type Side = 1 | -1;

/** What a collapsed node shows outside it: how many nodes it hides. */
export function hiddenMarker(node: MindmapNode): string {
  return `+${node.descendants}`;
}

/**
 * The first-level branches on each side: in source order, each goes right when it fits within half
 * of the whole height, else left, else to the lower side. Sides are found on the whole tree, so a
 * branch keeps its side whatever is collapsed.
 */
export function mindmapSides(mindmap: Mindmap): Side[] {
  const { nodes } = mindmap;
  const root = nodes[0];
  if (root === undefined) return [];
  const heights = layoutHeights(mindmap, new Set());
  const branches = root.children.map((k) => (heights[k] ?? 0) + GAP_Y);
  const total = branches.reduce((sum, h) => sum + h, 0);
  const half = Math.ceil(total / 2);
  let right = 0;
  let left = 0;
  return branches.map((h) => {
    if (right + h <= half || (left + h > half && right <= left)) {
      right += h;
      return 1;
    }
    left += h;
    return -1;
  });
}

function sizeOf(node: MindmapNode): { w: number; h: number } {
  let widest = 1;
  for (const line of node.lines) widest = Math.max(widest, textWidth(line.text));
  return { w: widest + 4, h: node.lines.length + 2 };
}

const showsChildren = (node: MindmapNode, collapsed: ReadonlySet<string>) =>
  node.children.length > 0 && !collapsed.has(node.id);

/** Each shown node's band: its own height or its children's stack, whichever is taller. */
function layoutHeights(mindmap: Mindmap, collapsed: ReadonlySet<string>): number[] {
  const { nodes } = mindmap;
  const bands = nodes.map((node) => sizeOf(node).h);
  // Children come after their parent, so a reverse walk sizes every child before its parent.
  for (let k = nodes.length - 1; k >= 0; k--) {
    const node = nodes[k] as MindmapNode;
    if (!showsChildren(node, collapsed)) continue;
    bands[k] = Math.max(bands[k] ?? 0, stackHeight(nodes, node.children, bands, collapsed));
  }
  return bands;
}

function stackHeight(
  nodes: readonly MindmapNode[],
  children: readonly number[],
  bands: readonly number[],
  collapsed: ReadonlySet<string>,
): number {
  let height = 0;
  children.forEach((k, i) => {
    if (i > 0) height += gapBetween(nodes, children[i - 1] ?? 0, k, collapsed);
    height += bands[k] ?? 0;
  });
  return height;
}

function gapBetween(
  nodes: readonly MindmapNode[],
  a: number,
  b: number,
  collapsed: ReadonlySet<string>,
): number {
  const shows = (k: number) => showsChildren(nodes[k] as MindmapNode, collapsed);
  return shows(a) || shows(b) ? GAP_Y : 0;
}

interface Placed {
  x: number;
  y: number;
  readonly w: number;
  readonly h: number;
}

const midRow = (box: { readonly y: number; readonly h: number }) =>
  box.y + Math.floor((box.h - 1) / 2);

/**
 * The scene of a mind map with the nodes `collapsed` names drawn without their descendants, or
 * null when it has more than `maxCells` cells. Ids that name no node, or a node with no children,
 * change nothing.
 */
export function mindmapScene(
  mindmap: Mindmap,
  collapsed: ReadonlySet<string>,
  maxCells: number,
): Scene | null {
  const { nodes } = mindmap;
  const root = nodes[0];
  if (root === undefined) return null;
  const bands = layoutHeights(mindmap, collapsed);
  const placed = new Map<number, Placed>();
  const sideOf = new Map<number, Side>();
  const tones = new Map<number, Tone>([[0, ROOT_TONE]]);

  /** Places a node and what it shows: its near side at column `near` from the root, its band at `top`. */
  const place = (k: number, top: number, near: number, side: Side): void => {
    const node = nodes[k] as MindmapNode;
    const { w, h } = sizeOf(node);
    const band = bands[k] ?? h;
    sideOf.set(k, side);
    if (!showsChildren(node, collapsed)) {
      placed.set(k, { x: near, y: top + Math.floor((band - h) / 2), w, h });
      return;
    }
    const stack = stackHeight(nodes, node.children, bands, collapsed);
    let y = top + Math.floor((band - stack) / 2);
    node.children.forEach((child, i) => {
      if (i > 0) y += gapBetween(nodes, node.children[i - 1] ?? 0, child, collapsed);
      place(child, y, near + w + GAP_X, side);
      y += bands[child] ?? 0;
    });
    const first = placed.get(node.children[0] ?? -1);
    const last = placed.get(node.children[node.children.length - 1] ?? -1);
    const centre =
      first === undefined || last === undefined
        ? top
        : Math.floor((midRow(first) + midRow(last)) / 2);
    const want = centre - Math.floor((h - 1) / 2);
    placed.set(k, { x: near, y: Math.max(top, Math.min(top + band - h, want)), w, h });
  };

  // Each side's branches are placed from row 0, then moved so they centre on the root's middle.
  const rootSize = sizeOf(root);
  const sides = mindmapSides(mindmap);
  const shown = showsChildren(root, collapsed) ? root.children : [];
  for (const side of [1, -1] as const) {
    const branches = shown.filter((_, i) => sides[i] === side);
    let y = 0;
    branches.forEach((k, i) => {
      if (i > 0) y += gapBetween(nodes, branches[i - 1] ?? 0, k, collapsed);
      place(k, y, GAP_X, side);
      y += bands[k] ?? 0;
    });
    const first = placed.get(branches[0] ?? -1);
    const last = placed.get(branches[branches.length - 1] ?? -1);
    if (first === undefined || last === undefined) continue;
    const shift = -Math.floor((midRow(first) + midRow(last)) / 2);
    for (const k of branches) moveSubtree(nodes, placed, k, shift, collapsed);
  }
  root.children.forEach((k, i) => {
    paintTone(nodes, tones, k, BRANCH_TONES[i % BRANCH_TONES.length] ?? "node");
  });

  // From columns outward of the root to scene columns: the right side starts after the root, the
  // left side ends before it, mirrored.
  const rootPlaced: Placed = {
    x: 0,
    y: -Math.floor((rootSize.h - 1) / 2),
    w: rootSize.w,
    h: rootSize.h,
  };
  for (const [k, box] of placed) {
    box.x = sideOf.get(k) === 1 ? rootSize.w + box.x : -box.x - box.w;
  }
  placed.set(0, rootPlaced);

  const markers: Array<{ k: number; text: string; x: number; y: number }> = [];
  for (const [k, box] of placed) {
    const node = nodes[k] as MindmapNode;
    if (node.children.length === 0 || !collapsed.has(node.id)) continue;
    const text = hiddenMarker(node);
    const x = sideOf.get(k) === -1 ? box.x - 1 - textWidth(text) : box.x + box.w + 1;
    markers.push({ k, text, x, y: midRow(box) });
  }

  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (const box of placed.values()) {
    x0 = Math.min(x0, box.x);
    y0 = Math.min(y0, box.y);
    x1 = Math.max(x1, box.x + box.w);
    y1 = Math.max(y1, box.y + box.h);
  }
  for (const marker of markers) {
    x0 = Math.min(x0, marker.x);
    x1 = Math.max(x1, marker.x + textWidth(marker.text));
  }
  const width = x1 - x0 + 2 * MARGIN;
  const height = y1 - y0 + 2 * MARGIN;
  if (width * height > maxCells) return null;
  const dx = MARGIN - x0;
  const dy = MARGIN - y0;

  const name = (node: MindmapNode) => node.lines.map((line) => line.text).join(" ");
  const boxes: SceneBox[] = [];
  const edges: SceneEdge[] = [];
  const texts: SceneText[] = [];
  // Source order, so the root is first: with nothing focused, an arrow focuses it.
  for (let k = 0; k < nodes.length; k++) {
    const box = placed.get(k);
    if (box === undefined) continue;
    const node = nodes[k] as MindmapNode;
    const parent = nodes[node.parent];
    boxes.push({
      id: node.id,
      x: box.x + dx,
      y: box.y + dy,
      w: box.w,
      h: box.h,
      shape: node.shape,
      tone: tones.get(k) ?? ROOT_TONE,
      lines: node.lines,
      selectable: true,
      detail: nodeDetail(node, parent, collapsed),
    });
    if (parent === undefined) continue;
    const from = placed.get(node.parent);
    if (from === undefined) continue;
    edges.push({
      id: `edge:${k}`,
      from: parent.id,
      to: node.id,
      cells: connector(from, box, sideOf.get(k) ?? 1, dx, dy),
      dashed: false,
      arrowEnd: false,
      joinsEnd: true,
      layer: 0,
      tone: tones.get(k) ?? ROOT_TONE,
      selectable: true,
      detail: `${name(parent)} → ${name(node)}`,
    });
  }
  for (const marker of markers) {
    texts.push({
      x: marker.x + dx,
      y: marker.y + dy,
      text: marker.text,
      tone: tones.get(marker.k) ?? ROOT_TONE,
      bold: true,
      box: nodes[marker.k]?.id ?? "",
    });
  }
  return { width, height, boxes, edges, texts, stickyTop: 0, navigation: "boxes" };
}

function moveSubtree(
  nodes: readonly MindmapNode[],
  placed: ReadonlyMap<number, Placed>,
  k: number,
  shift: number,
  collapsed: ReadonlySet<string>,
): void {
  const box = placed.get(k);
  if (box === undefined) return;
  box.y += shift;
  const node = nodes[k] as MindmapNode;
  if (!showsChildren(node, collapsed)) return;
  for (const child of node.children) moveSubtree(nodes, placed, child, shift, collapsed);
}

function paintTone(
  nodes: readonly MindmapNode[],
  tones: Map<number, Tone>,
  k: number,
  tone: Tone,
): void {
  tones.set(k, tone);
  for (const child of nodes[k]?.children ?? []) paintTone(nodes, tones, child, tone);
}

function nodeDetail(
  node: MindmapNode,
  parent: MindmapNode | undefined,
  collapsed: ReadonlySet<string>,
): string {
  const parts = [node.lines.map((line) => line.text).join(" ")];
  if (parent !== undefined) parts.push(`under ${parent.lines.map((l) => l.text).join(" ")}`);
  const count = node.children.length;
  if (count > 0 && collapsed.has(node.id)) parts.push(`${node.descendants} hidden`);
  else if (count > 0) parts.push(count === 1 ? "1 child" : `${count} children`);
  return parts.join(" · ");
}

/**
 * The line from a parent to a child: out of the parent's side on its middle row, to the trunk,
 * along it to the child's middle row, and into the child's side.
 */
function connector(from: Placed, to: Placed, side: Side, dx: number, dy: number): Cell[] {
  const startX = side === 1 ? from.x + from.w : from.x - 1;
  const trunkX = startX + side * TRUNK;
  const endX = side === 1 ? to.x - 1 : to.x + to.w;
  const fromY = midRow(from);
  const toY = midRow(to);
  const cells: Cell[] = [];
  for (let x = startX; x !== trunkX; x += side) cells.push([x + dx, fromY + dy]);
  const step = toY >= fromY ? 1 : -1;
  for (let y = fromY; y !== toY; y += step) cells.push([trunkX + dx, y + dy]);
  for (let x = trunkX; x !== endX + side; x += side) cells.push([x + dx, toY + dy]);
  return cells;
}
