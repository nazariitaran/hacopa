import type { Cell, Rect } from "./scene.ts";

/**
 * Orthogonal edge routing on a grid of cells, by A* search over a cell and the direction the line
 * moves in, so a bend has a cost. Boxes are walls; a frame's border is crossed straight, at a
 * price. Two edges of different nets never run along the same cell (they would read as one), but
 * they may cross at right angles; edges of one net share cells, which draws a fan-out as a tree.
 */

export type Side = "top" | "right" | "bottom" | "left";

export interface RouteOptions {
  /** Extra cost of leaving or arriving on each side; a side left out is not used. */
  readonly exit?: Partial<Record<Side, number>>;
  readonly entry?: Partial<Record<Side, number>>;
  /**
   * Cells at each end that run straight out of the box and that no other net crosses or touches, so
   * marks drawn on them read; a route with a lead of 2 is at least four cells long, so the ends'
   * cells never overlap. 1 by default.
   */
  readonly lead?: 1 | 2;
}

const DX = [0, 1, 0, -1] as const;
const DY = [-1, 0, 1, 0] as const;
const E = 1;
const W = 3;
const TURNS = [0, 1, 3] as const;

const BOX = 1;
const FRAME_H = 2;
const FRAME_V = 3;
const RESERVED = 4;

const COST_STEP = 1;
const COST_BEND = 5;
const COST_CROSS = 4;
const COST_FRAME = 6;
const COST_HUG = 1.5;
const COST_SHARE = 0.25;
const COST_ALONGSIDE = 2.5;
const COST_OFF_CENTRE = 0.6;

const DEFAULT_EXIT = { bottom: 0, right: 2, left: 2, top: 4 };
const DEFAULT_ENTRY = { top: 0, left: 2, right: 2, bottom: 4 };

const ARROWHEAD = -2;

const at = (array: ArrayLike<number>, i: number): number => array[i] ?? 0;

export class Router {
  readonly width: number;
  readonly height: number;
  private readonly wall: Uint8Array;
  /** The net running along a cell horizontally and vertically, or -1. */
  private readonly hNet: Int32Array;
  private readonly vNet: Int32Array;
  /** Next to a box: a line there looks glued to it. */
  private readonly hug: Uint8Array;
  /** An arrowhead (-2) or an edge's first cell (its net), which no other net may touch. */
  private readonly end: Int32Array;
  private readonly nets = new Map<string, number>();
  // Search state, kept between routes: a cell or state belongs to the current search only when
  // its stamp is the search's, so nothing is cleared between searches.
  private readonly g: Float64Array;
  private readonly prev: Int32Array;
  /** 2 * stamp: reached in this search; 2 * stamp + 1: done in it. */
  private readonly mark: Uint32Array;
  private readonly goalDir: Int8Array;
  private readonly goalCost: Float64Array;
  private readonly goalSeen: Uint32Array;
  private stamp = 0;
  private readonly heap = new Heap();
  /** Search steps taken by every route so far. */
  expanded = 0;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    const size = width * height;
    this.wall = new Uint8Array(size);
    this.hNet = new Int32Array(size).fill(-1);
    this.vNet = new Int32Array(size).fill(-1);
    this.hug = new Uint8Array(size);
    this.end = new Int32Array(size).fill(-1);
    this.g = new Float64Array(size * 4);
    this.prev = new Int32Array(size * 4);
    this.mark = new Uint32Array(size * 4);
    this.goalDir = new Int8Array(size);
    this.goalCost = new Float64Array(size);
    this.goalSeen = new Uint32Array(size);
  }

  private index(x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.width || y >= this.height ? -1 : y * this.width + x;
  }

  /** A box: no edge passes through it. */
  block(rect: Rect): void {
    for (let y = rect.y; y < rect.y + rect.h; y++) {
      for (let x = rect.x; x < rect.x + rect.w; x++) {
        const i = this.index(x, y);
        if (i >= 0) this.wall[i] = BOX;
      }
    }
    for (let y = rect.y - 1; y <= rect.y + rect.h; y++) {
      for (let x = rect.x - 1; x <= rect.x + rect.w; x++) {
        const i = this.index(x, y);
        if (i >= 0 && this.wall[i] !== BOX) this.hug[i] = 1;
      }
    }
  }

  /** Cells nothing may use, such as a label. */
  reserve(rect: Rect): void {
    for (let y = rect.y; y < rect.y + rect.h; y++) {
      for (let x = rect.x; x < rect.x + rect.w; x++) {
        const i = this.index(x, y);
        if (i >= 0 && this.wall[i] !== BOX) this.wall[i] = RESERVED;
      }
    }
  }

  /** A frame's border: crossed straight, never followed. Its corners are walls. */
  frame(rect: Rect): void {
    const set = (x: number, y: number, kind: number) => {
      const i = this.index(x, y);
      if (i >= 0 && this.wall[i] === 0) this.wall[i] = kind;
    };
    const right = rect.x + rect.w - 1;
    const bottom = rect.y + rect.h - 1;
    for (let x = rect.x + 1; x < right; x++) {
      set(x, rect.y, FRAME_H);
      set(x, bottom, FRAME_H);
    }
    for (let y = rect.y + 1; y < bottom; y++) {
      set(rect.x, y, FRAME_V);
      set(right, y, FRAME_V);
    }
    set(rect.x, rect.y, RESERVED);
    set(right, rect.y, RESERVED);
    set(rect.x, bottom, RESERVED);
    set(right, bottom, RESERVED);
  }

  /** A cell free of walls, edges and arrowheads. */
  free(x: number, y: number): boolean {
    const i = this.index(x, y);
    return (
      i >= 0 &&
      this.wall[i] === 0 &&
      this.hNet[i] === -1 &&
      this.vNet[i] === -1 &&
      this.end[i] === -1
    );
  }

  /** A cell's key for `freeOrOn`, or -1 outside the grid. */
  key(x: number, y: number): number {
    return this.index(x, y);
  }

  /** A cell free, or with no wall and on a route, given as the keys of its cells. */
  freeOrOn(x: number, y: number, route: ReadonlySet<number>): boolean {
    if (this.free(x, y)) return true;
    const i = this.index(x, y);
    return i >= 0 && this.wall[i] === 0 && route.has(i);
  }

  private netId(net: string): number {
    let id = this.nets.get(net);
    if (id === undefined) {
      id = this.nets.size;
      this.nets.set(net, id);
    }
    return id;
  }

  /** Whether a line moving across or down may step into a cell: no wall, other end or other net along it. */
  private enterable(i: number, horizontal: boolean, id: number): boolean {
    const kind = at(this.wall, i);
    if (kind === BOX || kind === RESERVED) return false;
    if (kind === (horizontal ? FRAME_H : FRAME_V)) return false;
    const endAt = at(this.end, i);
    if (endAt !== -1 && endAt !== id) return false;
    const along = horizontal ? at(this.hNet, i) : at(this.vNet, i);
    return along === -1 || along === id;
  }

  /** What stepping into a cell that is no goal adds to a step: sharing, crossing, hugging. */
  private passCost(i: number, horizontal: boolean, id: number): number {
    const { hNet, vNet, hug, width } = this;
    const along = horizontal ? at(hNet, i) : at(vNet, i);
    const across = horizontal ? at(vNet, i) : at(hNet, i);
    let cost = 0;
    if (along === id) cost -= COST_STEP - COST_SHARE;
    if (across !== -1 && across !== id) cost += COST_CROSS;
    if (hug[i] === 1) cost += COST_HUG;
    // Two lines in neighbouring cells read as one double line.
    const side = horizontal ? width : 1;
    const lines = horizontal ? hNet : vNet;
    for (const nb of [i - side, i + side]) {
      if (nb < 0 || nb >= lines.length) continue;
      const parallel = at(lines, nb);
      if (parallel !== -1 && parallel !== id) cost += COST_ALONGSIDE;
    }
    return cost;
  }

  /**
   * Routes from one box to another: every cell from the one next to the source to the one next to
   * the target, which holds the arrowhead; null when there is no way through, or none found within
   * `budget` search steps.
   */
  route(
    from: Rect,
    to: Rect,
    net: string,
    options: RouteOptions = {},
    budget = Number.POSITIVE_INFINITY,
  ): Cell[] | null {
    const exit = options.exit ?? DEFAULT_EXIT;
    const entry = options.entry ?? DEFAULT_ENTRY;
    const lead = options.lead ?? 1;
    const id = this.netId(net);
    const { width, wall, hNet, vNet, end, g, prev, mark } = this;
    const { goalDir, goalCost, goalSeen, heap } = this;
    this.stamp++;
    const stamp = this.stamp;
    const reached = stamp * 2;
    const done = reached + 1;
    heap.clear();

    let goals = 0;
    for (const port of ports(to, entry, true)) {
      const i = this.index(port.x, port.y);
      if (i < 0 || wall[i] !== 0 || hNet[i] !== -1 || vNet[i] !== -1 || end[i] !== -1) continue;
      goalSeen[i] = stamp;
      goalDir[i] = port.dir;
      goalCost[i] = port.cost;
      goals++;
    }
    // Every way into the target is taken: searching would only prove it, at the cost of the grid.
    if (goals === 0) return null;
    const isGoal = (i: number) => goalSeen[i] === stamp;

    const toRight = to.x + to.w;
    const toBottom = to.y + to.h;
    const h = (x: number, y: number) =>
      Math.max(to.x - 1 - x, 0, x - toRight) + Math.max(to.y - 1 - y, 0, y - toBottom);

    // With a lead of 2 the search starts from the third cell of each port's straight lead, which no
    // other route can reach at the same depth: a state is then a cell and a direction alone, and
    // a detour that reaches it later is never cut off by a lead that reached it first.
    const leads = new Map<number, readonly [number, number]>();
    const seed = (state: number, cost: number, x: number, y: number) => {
      if (mark[state] === reached && cost >= at(g, state)) return false;
      mark[state] = reached;
      g[state] = cost;
      prev[state] = -1;
      heap.push(cost + h(x, y), state);
      return true;
    };
    for (const port of ports(from, exit, false)) {
      const i = this.index(port.x, port.y);
      if (i < 0 || wall[i] !== 0) continue;
      const mine = end[i] === id;
      if (!mine && (end[i] !== -1 || hNet[i] !== -1 || vNet[i] !== -1)) continue;
      const cost = port.cost + (mine ? 0 : COST_STEP);
      if (lead === 1) {
        seed(i * 4 + port.dir, cost, port.x, port.y);
        continue;
      }
      const dir = port.dir;
      const horizontal = dir === E || dir === W;
      const x1 = port.x + (DX[dir] ?? 0);
      const y1 = port.y + (DY[dir] ?? 0);
      const x2 = x1 + (DX[dir] ?? 0);
      const y2 = y1 + (DY[dir] ?? 0);
      const i1 = this.index(x1, y1);
      const i2 = this.index(x2, y2);
      if (i1 < 0 || i2 < 0 || mine || isGoal(i) || isGoal(i1) || isGoal(i2)) continue;
      if (wall[i1] !== 0 || end[i1] !== -1 || hNet[i1] !== -1 || vNet[i1] !== -1) continue;
      if (!this.enterable(i2, horizontal, id)) continue;
      const lead1 = cost + COST_STEP + this.passCost(i1, horizontal, id);
      const frame = wall[i2] === FRAME_H || wall[i2] === FRAME_V ? COST_FRAME : 0;
      const lead2 = lead1 + COST_STEP + frame + this.passCost(i2, horizontal, id);
      const state = i2 * 4 + dir;
      if (seed(state, lead2, x2, y2)) leads.set(state, [i * 4 + dir, i1 * 4 + dir]);
    }

    let found = -1;
    let expanded = 0;
    while (heap.size > 0 && expanded < budget) {
      const state = heap.pop();
      expanded++;
      if (mark[state] === done) continue;
      mark[state] = done;
      const cell = state >> 2;
      const dir = state & 3;
      const x = cell % width;
      const y = (cell - x) / width;
      if (isGoal(cell) && goalDir[cell] === dir) {
        found = state;
        break;
      }
      const atStart = lead === 1 && prev[state] === -1;
      const hn = at(hNet, cell);
      const vn = at(vNet, cell);
      // No bend where another edge crosses or a frame is crossed, nor right at the start.
      const busy =
        (hn !== -1 && hn !== id) ||
        (vn !== -1 && vn !== id) ||
        wall[cell] === FRAME_H ||
        wall[cell] === FRAME_V;
      const base = at(g, state);
      for (const turn of TURNS) {
        if (turn !== 0 && (busy || atStart)) continue;
        const nd = (dir + turn) & 3;
        const nx = x + (DX[nd] ?? 0);
        const ny = y + (DY[nd] ?? 0);
        const ni = this.index(nx, ny);
        if (ni < 0) continue;
        const next = ni * 4 + nd;
        if (mark[next] === done) continue;
        const horizontal = nd === E || nd === W;
        if (!this.enterable(ni, horizontal, id)) continue;
        const kind = at(wall, ni);
        let cost = base + COST_STEP + (turn !== 0 ? COST_BEND : 0);
        if (kind === FRAME_H || kind === FRAME_V) cost += COST_FRAME;
        if (isGoal(ni)) {
          if (goalDir[ni] !== nd) continue;
          // The cell before the end of a lead of 2 is straight and crossed by no other net.
          if (lead === 2 && (turn !== 0 || busy)) continue;
          cost += at(goalCost, ni);
        } else cost += this.passCost(ni, horizontal, id);
        if (mark[next] !== reached || cost < at(g, next)) {
          mark[next] = reached;
          g[next] = cost;
          prev[next] = state;
          heap.push(cost + h(nx, ny), next);
        }
      }
    }
    this.expanded += expanded;
    if (found < 0) return null;

    const path: number[] = [];
    for (let s = found; s !== -1; s = at(prev, s)) path.push(s);
    path.push(...[...(leads.get(path[path.length - 1] ?? -1) ?? [])].reverse());
    path.reverse();
    const cells: Cell[] = [];
    for (let k = 0; k < path.length; k++) {
      const s = path[k] ?? 0;
      const cell = s >> 2;
      cells.push([cell % width, Math.floor(cell / width)]);
      const use = (d: number) => {
        if (d === E || d === W) hNet[cell] = id;
        else vNet[cell] = id;
      };
      use(s & 3);
      const next = path[k + 1];
      if (next !== undefined) use(next & 3);
    }
    for (let k = 0; k < lead && k < path.length; k++) {
      end[(path[k] ?? 0) >> 2] = k === 0 ? id : ARROWHEAD;
      end[(path[path.length - 1 - k] ?? 0) >> 2] = ARROWHEAD;
    }
    return cells;
  }
}

interface Port {
  readonly x: number;
  readonly y: number;
  /** The direction the line moves in at this cell. */
  readonly dir: number;
  readonly cost: number;
}

/** The cells just outside a box's sides, with the cost of using each. */
function ports(rect: Rect, sides: Partial<Record<Side, number>>, arriving: boolean): Port[] {
  const out: Port[] = [];
  const cx = rect.x + (rect.w - 1) / 2;
  const cy = rect.y + (rect.h - 1) / 2;
  // Corners are left out, unless a side is too short to have anything else.
  const x0 = rect.w > 2 ? rect.x + 1 : rect.x;
  const x1 = rect.w > 2 ? rect.x + rect.w - 2 : rect.x + rect.w - 1;
  const y0 = rect.h > 2 ? rect.y + 1 : rect.y;
  const y1 = rect.h > 2 ? rect.y + rect.h - 2 : rect.y + rect.h - 1;
  const add = (side: Side, x: number, y: number, outward: number, offset: number) => {
    const base = sides[side];
    if (base === undefined) return;
    out.push({
      x,
      y,
      dir: arriving ? (outward + 2) & 3 : outward,
      cost: base + offset * COST_OFF_CENTRE,
    });
  };
  for (let x = x0; x <= x1; x++) add("top", x, rect.y - 1, 0, Math.abs(x - cx));
  for (let x = x0; x <= x1; x++) add("bottom", x, rect.y + rect.h, 2, Math.abs(x - cx));
  for (let y = y0; y <= y1; y++) add("left", rect.x - 1, y, 3, Math.abs(y - cy) * 2);
  for (let y = y0; y <= y1; y++) add("right", rect.x + rect.w, y, 1, Math.abs(y - cy) * 2);
  return out;
}

/** A binary min-heap of states keyed by cost. */
class Heap {
  private readonly keys: number[] = [];
  private readonly values: number[] = [];

  get size(): number {
    return this.keys.length;
  }

  clear(): void {
    this.keys.length = 0;
    this.values.length = 0;
  }

  push(key: number, value: number): void {
    const { keys, values } = this;
    let i = keys.length;
    keys.push(key);
    values.push(value);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      const parentKey = keys[parent] ?? 0;
      if (parentKey <= key) break;
      keys[i] = parentKey;
      values[i] = values[parent] ?? 0;
      i = parent;
    }
    keys[i] = key;
    values[i] = value;
  }

  pop(): number {
    const { keys, values } = this;
    const top = values[0] ?? 0;
    const lastKey = keys.pop() ?? 0;
    const lastValue = values.pop() ?? 0;
    const n = keys.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        let mk = lastKey;
        if (l < n && (keys[l] ?? 0) < mk) {
          m = l;
          mk = keys[l] ?? 0;
        }
        if (r < n && (keys[r] ?? 0) < mk) m = r;
        if (m === i) break;
        keys[i] = keys[m] ?? 0;
        values[i] = values[m] ?? 0;
        i = m;
      }
      keys[i] = lastKey;
      values[i] = lastValue;
    }
    return top;
  }
}
