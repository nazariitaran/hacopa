import type { PlanGraph, PlanNode } from "./layout.ts";

/**
 * The plan in terminal cells: lanes are bands of rows, steps are columns, and the gutter left of a
 * step holds one vertical trunk per source, so two sources never share a vertical line. An edge
 * that skips steps travels along a gap row (a track) next to its source, so it never runs behind a
 * card.
 */

export type Density = "mini" | "compact" | "normal";

/** Smallest first: the stand-in for zoom, since a cell cannot be scaled. */
export const DENSITIES: readonly Density[] = ["mini", "compact", "normal"];

export interface DensityMetrics {
  readonly nodeW: number;
  readonly nodeH: number;
  readonly rowGap: number;
  readonly padTop: number;
  readonly padBottom: number;
  /** The column of lane names, when lanes are drawn. */
  readonly labelW: number;
  readonly minGutter: number;
}

// rowGap, padTop and padBottom stay at 1 or more: tracks travel along gap rows, and a selected
// card draws its top and bottom focus hairlines in the rows above and below it.
export const DENSITY_METRICS: { readonly [K in Density]: DensityMetrics } = {
  normal: { nodeW: 28, nodeH: 2, rowGap: 1, padTop: 1, padBottom: 1, labelW: 13, minGutter: 6 },
  compact: { nodeW: 24, nodeH: 1, rowGap: 1, padTop: 1, padBottom: 1, labelW: 13, minGutter: 5 },
  mini: { nodeW: 5, nodeH: 1, rowGap: 1, padTop: 1, padBottom: 1, labelW: 13, minGutter: 4 },
};

export interface CellPosition {
  readonly x: number;
  readonly y: number;
}

export interface CellGeometry {
  readonly density: Density;
  readonly width: number;
  readonly height: number;
  /** The column of lane names; 0 when lanes are off. */
  readonly labelW: number;
  readonly nodeW: number;
  readonly nodeH: number;
  /** The left column of each step. */
  readonly colX: readonly number[];
  readonly laneTop: readonly number[];
  readonly laneHeight: readonly number[];
  /** The lane index of every row, -1 outside the lanes. */
  readonly rowLane: Int16Array;
  /** The top-left cell of each card, by ticket id, in layout order. */
  readonly positions: ReadonlyMap<number, CellPosition>;
  /** The column of a source's trunk in the gutter left of a step, by `${step}:${source id}`. */
  readonly trunks: ReadonlyMap<string, number>;
  /** The gap row a source's step-skipping edges travel along, by source id. */
  readonly tracks: ReadonlyMap<number, number>;
}

/** What one source needs in one gutter. */
interface Net {
  readonly source: number;
  readonly out: boolean;
  /** The row where the net enters the gutter from the left. */
  left: number;
  /** The rows where it leaves to the right. */
  readonly right: Set<number>;
}

/** The card label of the text grid and the smallest density. */
export function cardLabel(ticket: number): string {
  return `#${ticket}`;
}

export function cellGeometry(graph: PlanGraph, density: Density): CellGeometry {
  const { layout } = graph;
  const m = DENSITY_METRICS[density];
  let nodeW = m.nodeW;
  if (density === "mini") {
    let longest = 2;
    for (const node of layout.nodes) longest = Math.max(longest, cardLabel(node.ticket).length);
    nodeW = longest + 2;
  }
  const labelW = graph.lanesShown ? m.labelW : 0;

  const laneTop: number[] = [];
  const laneHeight: number[] = [];
  let y = 0;
  for (const rows of graph.laneRows) {
    const h = m.padTop + rows * m.nodeH + (rows - 1) * m.rowGap + m.padBottom;
    laneTop.push(y);
    laneHeight.push(h);
    y += h;
  }
  const height = y;
  const rowLane = new Int16Array(height).fill(-1);
  laneTop.forEach((top, lane) => {
    rowLane.fill(lane, top, top + (laneHeight[lane] ?? 0));
  });

  const rowOf = (node: PlanNode) =>
    (laneTop[node.lane] ?? 0) + m.padTop + node.slot * (m.nodeH + m.rowGap);

  const steps = Math.max(1, layout.steps);
  const gutters: Net[][] = Array.from({ length: steps + 1 }, () => []);
  const outNets = new Map<number, Net>();
  const inNets = new Map<string, Net>();
  const longTargets = new Map<number, PlanNode[]>();
  for (const node of layout.nodes) {
    for (const dep of graph.waitsFor.get(node.ticket) ?? []) {
      const source = graph.nodes.get(dep);
      // A cycle leaves a dependency that does not point forward; it is reported, not drawn.
      if (source === undefined || source.step >= node.step) continue;
      let out = outNets.get(dep);
      if (out === undefined) {
        out = { source: dep, out: true, left: rowOf(source), right: new Set() };
        outNets.set(dep, out);
        gutters[source.step + 1]?.push(out);
      }
      if (node.step === source.step + 1) {
        out.right.add(rowOf(node));
        continue;
      }
      const targets = longTargets.get(dep);
      if (targets === undefined) longTargets.set(dep, [node]);
      else targets.push(node);
      const key = `${node.step}:${dep}`;
      let into = inNets.get(key);
      if (into === undefined) {
        into = { source: dep, out: false, left: -1, right: new Set() };
        inNets.set(key, into);
        gutters[node.step]?.push(into);
      }
      into.right.add(rowOf(node));
    }
  }

  // A net that only runs straight along its own row needs no trunk column.
  const needsTrunk = (net: Net) => {
    if (!net.out || longTargets.has(net.source)) return true;
    for (const row of net.right) if (row !== net.left) return true;
    return false;
  };
  const trunkNets = gutters.map((nets) => nets.filter(needsTrunk));
  const gutterW = trunkNets.map((nets, step) =>
    step === 0 ? 0 : Math.max(m.minGutter, nets.length + 3),
  );
  const colX: number[] = [];
  for (let step = 0; step < steps; step++) {
    colX.push(step === 0 ? labelW : (colX[step - 1] ?? 0) + nodeW + (gutterW[step] ?? 0));
  }
  const width = (colX[steps - 1] ?? 0) + nodeW + 1;

  // A track is the gap row under the source or over it, whichever is free along the way.
  const tracks = new Map<number, number>();
  const taken = new Map<number, Array<readonly [number, number]>>();
  for (const [dep, targets] of longTargets) {
    const source = graph.nodes.get(dep) as PlanNode;
    const y1 = rowOf(source);
    const x1 = (colX[source.step] ?? 0) + nodeW;
    let lastStep = 0;
    let rows = 0;
    for (const node of targets) {
      lastStep = Math.max(lastStep, node.step);
      rows += rowOf(node);
    }
    const x2 = (colX[lastStep] ?? 0) - 1;
    const candidates = (
      rows / targets.length < y1 ? [y1 - 1, y1 + m.nodeH] : [y1 + m.nodeH, y1 - 1]
    ).filter((row) => row >= 0 && row < height);
    const free = (row: number) => !(taken.get(row) ?? []).some(([a, b]) => a <= x2 && b >= x1);
    const track = candidates.find(free) ?? (candidates[0] as number);
    const spans = taken.get(track);
    if (spans === undefined) taken.set(track, [[x1, x2]]);
    else spans.push([x1, x2]);
    tracks.set(dep, track);
    outNets.get(dep)?.right.add(track);
  }
  for (const net of inNets.values()) net.left = tracks.get(net.source) ?? -1;

  const trunks = new Map<string, number>();
  trunkNets.forEach((nets, step) => {
    const start = (colX[step] ?? width) - (gutterW[step] ?? 0);
    trunkOrder(nets).forEach((net, index) => {
      trunks.set(`${step}:${net.source}`, start + 1 + index);
    });
  });

  const positions = new Map<number, CellPosition>();
  for (const node of layout.nodes) {
    positions.set(node.ticket, { x: colX[node.step] ?? 0, y: rowOf(node) });
  }

  return {
    density,
    width,
    height,
    labelW,
    nodeW,
    nodeH: m.nodeH,
    colX,
    laneTop,
    laneHeight,
    rowLane,
    positions,
    trunks,
    tracks,
  };
}

/**
 * The trunks of a gutter from left to right. When net B enters on a row where net A leaves, B's
 * trunk goes left of A's, or the two stubs would overlap and read as one edge. Among the nets free
 * to go next, outgoing ones come first, then by the row they enter on; a ring of nets that block
 * each other is broken at its first net in that order.
 */
function trunkOrder(nets: readonly Net[]): Net[] {
  const sorted = [...nets].sort((a, b) => Number(b.out) - Number(a.out) || a.left - b.left);
  const entering = new Map<number, number[]>();
  const leaving = new Map<number, number[]>();
  sorted.forEach((net, index) => {
    const at = entering.get(net.left);
    if (at === undefined) entering.set(net.left, [index]);
    else at.push(index);
    for (const row of net.right) {
      const from = leaving.get(row);
      if (from === undefined) leaving.set(row, [index]);
      else from.push(index);
    }
  });
  // How many other waiting nets enter on a row where this one leaves.
  const blockers = sorted.map((net, index) => {
    let count = 0;
    for (const row of net.right) {
      for (const other of entering.get(row) ?? []) if (other !== index) count++;
    }
    return count;
  });
  const placed = new Uint8Array(sorted.length);
  // The waiting nets no other waiting net blocks, smallest index first.
  const ready = new MinHeap();
  blockers.forEach((count, index) => {
    if (count === 0) ready.push(index);
  });
  const out: Net[] = [];
  let first = 0;
  while (out.length < sorted.length) {
    while (placed[first] === 1) first++;
    const pick = ready.pop() ?? first;
    placed[pick] = 1;
    const net = sorted[pick] as Net;
    out.push(net);
    for (const other of leaving.get(net.left) ?? []) {
      if (other === pick || placed[other] === 1) continue;
      const count = (blockers[other] ?? 1) - 1;
      blockers[other] = count;
      if (count === 0) ready.push(other);
    }
  }
  return out;
}

class MinHeap {
  private readonly items: number[] = [];

  push(value: number): void {
    const items = this.items;
    let i = items.length;
    items.push(value);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if ((items[parent] as number) <= value) break;
      items[i] = items[parent] as number;
      i = parent;
    }
    items[i] = value;
  }

  pop(): number | undefined {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (top === undefined || last === undefined || items.length === 0) return top;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1;
      if (l >= items.length) break;
      const r = l + 1;
      const child = r < items.length && (items[r] as number) < (items[l] as number) ? r : l;
      if ((items[child] as number) >= last) break;
      items[i] = items[child] as number;
      i = child;
    }
    items[i] = last;
    return top;
  }
}

/** The rows of the plan at that density: what `cellGeometry` gives as its height, without the rest. */
export function planHeight(graph: PlanGraph, density: Density): number {
  const m = DENSITY_METRICS[density];
  let height = 0;
  for (const rows of graph.laneRows) {
    height += m.padTop + rows * m.nodeH + (rows - 1) * m.rowGap + m.padBottom;
  }
  return height;
}

/**
 * The densest level at which the whole plan fits the view, down to `floor` (`"compact"` by
 * default, so large plans open readable rather than at maximum zoom-out). A caller that keeps its
 * geometries passes the way it gets one, so the one drawn is not measured again.
 */
export function fitDensity(
  graph: PlanGraph,
  cols: number,
  rows: number,
  measure: (graph: PlanGraph, density: Density) => CellGeometry = cellGeometry,
  floor: Density = "compact",
): Density {
  const lowest = Math.max(0, DENSITIES.indexOf(floor));
  for (let i = DENSITIES.length - 1; i > lowest; i--) {
    const density = DENSITIES[i] as Density;
    if (planHeight(graph, density) > rows) continue;
    if (measure(graph, density).width <= cols) return density;
  }
  return DENSITIES[lowest] as Density;
}

/** The card under a plan cell. */
export function cardAt(geometry: CellGeometry, x: number, y: number): number | null {
  for (const [id, p] of geometry.positions) {
    if (x >= p.x && x < p.x + geometry.nodeW && y >= p.y && y < p.y + geometry.nodeH) return id;
  }
  return null;
}

export type Direction = "left" | "right" | "up" | "down";

// A terminal cell is about twice as tall as it is wide, so rows count double in a distance.
const ROW_ASPECT = 2;
// How much a step off the straight line costs against a step along it.
const ACROSS_WEIGHT = 2.5;

/** The nearest card whose centre lies in that direction, favouring the straight line. */
export function neighbourOf(
  geometry: CellGeometry,
  from: number,
  direction: Direction,
): number | null {
  const start = geometry.positions.get(from);
  if (start === undefined) return null;
  let best: number | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const [id, p] of geometry.positions) {
    if (id === from) continue;
    const dx = p.x - start.x;
    const dy = (p.y - start.y) * ROW_ASPECT;
    const along =
      direction === "left" ? -dx : direction === "right" ? dx : direction === "up" ? -dy : dy;
    if (along <= 0) continue;
    const across = direction === "left" || direction === "right" ? dy : dx;
    const score = along + Math.abs(across) * ACROSS_WEIGHT;
    if (score < bestScore) {
      best = id;
      bestScore = score;
    }
  }
  return best;
}
