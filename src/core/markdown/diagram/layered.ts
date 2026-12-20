import type { Rect } from "./scene.ts";

/**
 * A layered layout, top to bottom, with nested groups:
 *
 * 1. a group is laid out first and then placed as one big node of its parent, which keeps a
 *    group's members together;
 * 2. cycles are broken by reversing the edges that point back up a depth-first search;
 * 3. layers by longest path; an edge that skips layers gets a placeholder in each layer it
 *    crosses, so the ordering leaves a free column for it;
 * 4. with `labelRoom`, under a layer that a labelled edge leaves for the next one, a row with no
 *    height of its own, where every edge crossing it gets a placeholder too;
 * 5. order inside each row by barycentre sweeps, keeping the order with the fewest crossings;
 * 6. x by pulling each node towards its neighbours, then packing;
 * 7. the gap under a layer is as tall as the edges crossing it need.
 *
 * A labelled edge's placeholders are as wide as its label's room, its line at their left column:
 * packing then keeps the room beside the line free of other lines and inside the frame.
 */

export interface LayeredNode {
  readonly id: string;
  readonly w: number;
  readonly h: number;
  readonly group?: string | undefined;
}

export interface LayeredGroup {
  readonly id: string;
  readonly parent?: string | undefined;
  /** Room the frame needs around what it holds. */
  readonly pad: { readonly x: number; readonly top: number; readonly bottom: number };
  /** The frame is at least this wide, for its label. */
  readonly minW: number;
}

export interface LayeredEdge {
  readonly from: string;
  readonly to: string;
  /** The room the edge's label takes beside its line, the line's column included. */
  readonly label?: number;
}

export interface LayeredOptions {
  readonly gapX: number;
  readonly gapY: number;
  /** Rows of label room under the layers labelled edges leave for the next one. */
  readonly labelRoom?: boolean;
}

export interface LayeredResult {
  readonly nodes: ReadonlyMap<string, Rect>;
  readonly groups: ReadonlyMap<string, Rect>;
  readonly width: number;
  readonly height: number;
}

interface Item {
  readonly key: string;
  readonly w: number;
  readonly h: number;
  readonly dummy: boolean;
}

interface Level {
  readonly w: number;
  readonly h: number;
  /** Where each child sits, from the level's top-left corner, by item key. */
  readonly at: ReadonlyMap<string, Rect>;
}

const SWEEPS = 8;
const PASSES = 12;
const BOTH_SIDES_AFTER = 6;
const DUMMY_GAP = 2;

/**
 * Groups that nest as a tree: the first of a repeated id is kept, and a group whose parent is
 * unknown, itself, or one of its own descendants sits at the root.
 */
export function soundGroups<
  G extends { readonly id: string; readonly parent?: string | undefined },
>(groups: readonly G[]): G[] {
  const kept = new Map<string, G>();
  for (const group of groups) if (!kept.has(group.id)) kept.set(group.id, group);
  for (const [id, group] of kept) {
    const seen = new Set<string>([id]);
    let parent = group.parent;
    while (parent !== undefined && kept.has(parent) && !seen.has(parent)) {
      seen.add(parent);
      parent = kept.get(parent)?.parent;
    }
    if (group.parent !== undefined && parent !== undefined)
      kept.set(id, { ...group, parent: undefined });
  }
  return [...kept.values()];
}

export function layoutLayered(
  nodes: readonly LayeredNode[],
  allGroups: readonly LayeredGroup[],
  edges: readonly LayeredEdge[],
  options: LayeredOptions,
): LayeredResult {
  const groups = soundGroups(allGroups);
  const groupById = new Map(groups.map((group) => [group.id, group]));
  const nodeById = new Map(
    nodes.map((node) => [
      node.id,
      node.group === undefined || groupById.has(node.group) ? node : { ...node, group: undefined },
    ]),
  );
  const nodeOrder = new Map(nodes.map((node, i) => [`n:${node.id}`, i]));
  const parentOf = (key: string): string | undefined =>
    key.startsWith("g:") ? groupById.get(key.slice(2))?.parent : nodeById.get(key.slice(2))?.group;
  /** The ancestor of a node that is a direct child of `level` (undefined: the root), or null. */
  const lift = (id: string, level: string | undefined): string | null => {
    if (!nodeById.has(id)) return null;
    let key = `n:${id}`;
    for (let guard = 0; guard <= groups.length; guard++) {
      const parent = parentOf(key);
      if (parent === level) return key;
      if (parent === undefined) return null;
      key = `g:${parent}`;
    }
    return null;
  };

  const childGroups = new Map<string | undefined, LayeredGroup[]>();
  for (const group of groups) {
    const list = childGroups.get(group.parent) ?? [];
    list.push(group);
    childGroups.set(group.parent, list);
  }
  const childNodes = new Map<string | undefined, LayeredNode[]>();
  for (const node of nodeById.values()) {
    const list = childNodes.get(node.group) ?? [];
    list.push(node);
    childNodes.set(node.group, list);
  }
  const firstMembers = new Map<string, number>();
  const firstMember = (group: string): number => {
    const known = firstMembers.get(group);
    if (known !== undefined) return known;
    let first = Number.POSITIVE_INFINITY;
    for (const node of childNodes.get(group) ?? [])
      first = Math.min(first, nodeOrder.get(`n:${node.id}`) ?? first);
    for (const child of childGroups.get(group) ?? [])
      first = Math.min(first, firstMember(child.id));
    firstMembers.set(group, first);
    return first;
  };
  const declared = (key: string) =>
    key.startsWith("n:") ? (nodeOrder.get(key) ?? 0) : firstMember(key.slice(2));

  const levels = new Map<string | undefined, Level>();
  const levelOf = (id: string | undefined): Level =>
    levels.get(id) ?? { w: 0, h: 0, at: new Map() };
  const outerW = (group: LayeredGroup) =>
    Math.max(group.minW, levelOf(group.id).w + 2 * group.pad.x);
  /**
   * Where, across a laid-out group, the node an edge really ends at sits, so an edge to a group
   * pulls its other end towards that node rather than the group's middle.
   */
  const centreIn = (groupId: string, nodeId: string): number => {
    const group = groupById.get(groupId);
    const key = lift(nodeId, groupId);
    const p = key === null ? undefined : levelOf(groupId).at.get(key);
    if (group === undefined || key === null || p === undefined) return 0;
    const base =
      group.pad.x + Math.floor((outerW(group) - 2 * group.pad.x - levelOf(groupId).w) / 2) + p.x;
    return key.startsWith("g:") ? base + centreIn(key.slice(2), nodeId) : base + p.w / 2;
  };

  const layoutLevel = (level: string | undefined): Level => {
    const children: Item[] = [];
    for (const group of childGroups.get(level) ?? []) {
      const inner = layoutLevel(group.id);
      children.push({
        key: `g:${group.id}`,
        w: outerW(group),
        h: inner.h + group.pad.top + group.pad.bottom,
        dummy: false,
      });
    }
    for (const node of childNodes.get(level) ?? []) {
      children.push({ key: `n:${node.id}`, w: node.w, h: node.h, dummy: false });
    }
    // In the order the source declared them, a group where its first member was.
    children.sort((a, b) => declared(a.key) - declared(b.key));

    const local: LocalEdge[] = [];
    // Edges between the same two items are one link, with the widest of their labels' room.
    const seen = new Map<string, number>();
    for (const edge of edges) {
      const a = lift(edge.from, level);
      const b = lift(edge.to, level);
      if (a === null || b === null || a === b) continue;
      const held = seen.get(`${a}>${b}`);
      const link = held === undefined ? undefined : local[held];
      if (held !== undefined && link !== undefined) {
        local[held] = { ...link, label: Math.max(link.label, edge.label ?? 0) };
        continue;
      }
      seen.set(`${a}>${b}`, local.length);
      local.push({
        from: a,
        to: b,
        label: edge.label ?? 0,
        fromAt: a.startsWith("g:") ? centreIn(a.slice(2), edge.from) : undefined,
        toAt: b.startsWith("g:") ? centreIn(b.slice(2), edge.to) : undefined,
      });
    }
    const result = layoutFlat(children, local, options);
    levels.set(level, result);
    return result;
  };

  const root = layoutLevel(undefined);
  const outNodes = new Map<string, Rect>();
  const outGroups = new Map<string, Rect>();
  const place = (level: string | undefined, ox: number, oy: number) => {
    for (const [key, p] of levelOf(level).at) {
      const rect = { x: ox + p.x, y: oy + p.y, w: p.w, h: p.h };
      if (key.startsWith("n:")) {
        outNodes.set(key.slice(2), rect);
        continue;
      }
      const id = key.slice(2);
      const group = groupById.get(id);
      if (group === undefined) continue;
      outGroups.set(id, rect);
      // A frame wider than what it holds, for a long label, centres it.
      const shift = Math.floor((p.w - 2 * group.pad.x - levelOf(id).w) / 2);
      place(id, rect.x + group.pad.x + shift, rect.y + group.pad.top);
    }
  };
  place(undefined, 0, 0);
  return { nodes: outNodes, groups: outGroups, width: root.w, height: root.h };
}

interface LocalEdge {
  readonly from: string;
  readonly to: string;
  readonly label: number;
  /** The x of the real end inside a group, from the group's left edge. */
  readonly fromAt: number | undefined;
  readonly toAt: number | undefined;
}

interface Forward {
  readonly a: number;
  readonly b: number;
  readonly label: number;
  readonly aAt: number | undefined;
  readonly bAt: number | undefined;
}

const get = (array: readonly number[], i: number): number => array[i] ?? 0;

function layoutFlat(
  items: readonly Item[],
  edges: readonly LocalEdge[],
  options: LayeredOptions,
): Level {
  const { gapX, gapY } = options;
  if (items.length === 0) return { w: 0, h: 0, at: new Map() };
  const index = new Map(items.map((item, i) => [item.key, i]));
  const indexOf = (key: string) => index.get(key) ?? 0;

  // Cycles: an edge back to an item still on the search's stack points up, so it is reversed.
  const out = items.map(() => [] as LocalEdge[]);
  for (const edge of edges) out[indexOf(edge.from)]?.push(edge);
  const state = new Uint8Array(items.length);
  const forward: Forward[] = [];
  const visit = (start: number) => {
    // Iterative, so a long chain cannot overflow the stack.
    const stack: Array<{ v: number; k: number }> = [{ v: start, k: 0 }];
    state[start] = 1;
    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      if (top === undefined) break;
      const list = out[top.v] ?? [];
      const edge = list[top.k];
      if (edge === undefined) {
        state[top.v] = 2;
        stack.pop();
        continue;
      }
      top.k++;
      const w = indexOf(edge.to);
      if (state[w] === 1) {
        forward.push({ a: w, b: top.v, label: edge.label, aAt: edge.toAt, bAt: edge.fromAt });
      } else {
        forward.push({ a: top.v, b: w, label: edge.label, aAt: edge.fromAt, bAt: edge.toAt });
        if (state[w] === 0) {
          state[w] = 1;
          stack.push({ v: w, k: 0 });
        }
      }
    }
  };
  // From items nothing points at first, so the flow reads from its real beginning.
  const hasIn = new Set(edges.map((edge) => indexOf(edge.to)));
  for (let v = 0; v < items.length; v++) if (!hasIn.has(v) && state[v] === 0) visit(v);
  for (let v = 0; v < items.length; v++) if (state[v] === 0) visit(v);

  // Layers by longest path, over the forward edges in topological order.
  const layer = new Array<number>(items.length).fill(0);
  const outForward = items.map(() => [] as Forward[]);
  const inDegree = new Array<number>(items.length).fill(0);
  for (const f of forward) {
    outForward[f.a]?.push(f);
    inDegree[f.b] = get(inDegree, f.b) + 1;
  }
  const queue: number[] = [];
  for (let v = 0; v < items.length; v++) if (inDegree[v] === 0) queue.push(v);
  for (let q = 0; q < queue.length; q++) {
    const v = get(queue, q);
    for (const f of outForward[v] ?? []) {
      layer[f.b] = Math.max(get(layer, f.b), get(layer, v) + 1);
      inDegree[f.b] = get(inDegree, f.b) - 1;
      if (inDegree[f.b] === 0) queue.push(f.b);
    }
  }

  // Rows: each layer's, and a row of label room under a layer a labelled edge leaves for the next.
  let layers = 0;
  for (const l of layer) layers = Math.max(layers, l + 1);
  const roomUnder = new Array<boolean>(layers).fill(false);
  for (const { a, b, label } of forward) {
    if (options.labelRoom === true && label > 0 && get(layer, b) === get(layer, a) + 1) {
      roomUnder[get(layer, a)] = true;
    }
  }
  const rowOfLayer: number[] = [];
  let rowCount = 0;
  for (let l = 0; l < layers; l++) {
    rowOfLayer.push(rowCount);
    rowCount += roomUnder[l] === true ? 2 : 1;
  }

  // Placeholders for edges that cross a row between their ends.
  const all: Item[] = [...items];
  const allRow = layer.map((l) => get(rowOfLayer, l));
  // A link joins two items; `uAt` and `vAt` are where on each it attaches (undefined: the middle).
  const links: Array<{ u: number; v: number; uAt: number | undefined; vAt: number | undefined }> =
    [];
  forward.forEach(({ a, b, label, aAt, bAt }, f) => {
    let prev = a;
    let prevAt = aAt;
    for (let row = get(allRow, a) + 1; row < get(allRow, b); row++) {
      all.push({ key: `d:${f}:${row}`, w: Math.max(1, label), h: 1, dummy: true });
      allRow.push(row);
      links.push({ u: prev, v: all.length - 1, uAt: prevAt, vAt: undefined });
      prev = all.length - 1;
      prevAt = undefined;
    }
    links.push({ u: prev, v: b, uAt: prevAt, vAt: bAt });
  });
  let order: number[][] = Array.from({ length: rowCount }, () => []);
  all.forEach((_, i) => {
    order[get(allRow, i)]?.push(i);
  });

  const ups = all.map(() => [] as number[]);
  const downs = all.map(() => [] as number[]);
  /** Where on item `of` the link towards `towards` attaches, from its left edge. */
  const attach = new Map<string, number>();
  for (const { u, v, uAt, vAt } of links) {
    downs[u]?.push(v);
    ups[v]?.push(u);
    if (uAt !== undefined) attach.set(`${u}>${v}`, uAt);
    if (vAt !== undefined) attach.set(`${v}>${u}`, vAt);
  }
  const widthOf = (v: number) => all[v]?.w ?? 1;
  // A placeholder's line runs down its left column; the rest of it is its label's room.
  const attachX = (of: number, towards: number) =>
    attach.get(`${of}>${towards}`) ?? (all[of]?.dummy === true ? 0.5 : widthOf(of) / 2);

  const crossings = (o: readonly (readonly number[])[]): number => {
    let total = 0;
    for (let l = 0; l + 1 < o.length; l++) {
      const pos = new Map<number, number>();
      o[l + 1]?.forEach((v, i) => {
        pos.set(v, i);
      });
      const pairs: Array<readonly [number, number]> = [];
      o[l]?.forEach((v, i) => {
        for (const w of downs[v] ?? []) {
          const p = pos.get(w);
          if (p !== undefined) pairs.push([i, p]);
        }
      });
      for (let i = 0; i < pairs.length; i++) {
        const [a1, b1] = pairs[i] ?? [0, 0];
        for (let j = i + 1; j < pairs.length; j++) {
          const [a2, b2] = pairs[j] ?? [0, 0];
          if ((a1 - a2) * (b1 - b2) < 0) total++;
        }
      }
    }
    return total;
  };
  let best = order.map((l) => [...l]);
  let bestCrossings = crossings(order);
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    const down = sweep % 2 === 0;
    for (let step = 1; step < rowCount; step++) {
      const l = down ? step : rowCount - 1 - step;
      const ref = order[down ? l - 1 : l + 1] ?? [];
      const pos = new Map(ref.map((v, i) => [v, i]));
      const row = order[l] ?? [];
      const current = new Map(row.map((v, i) => [v, i]));
      const weight = new Map<number, number>();
      for (const v of row) {
        let sum = 0;
        let count = 0;
        for (const w of (down ? ups[v] : downs[v]) ?? []) {
          const p = pos.get(w);
          if (p === undefined) continue;
          sum += p + attachX(w, v) / widthOf(w) - 0.5;
          count++;
        }
        weight.set(v, count > 0 ? sum / count : (current.get(v) ?? 0));
      }
      order[l] = [...row].sort(
        (a, b) =>
          (weight.get(a) ?? 0) - (weight.get(b) ?? 0) ||
          (current.get(a) ?? 0) - (current.get(b) ?? 0),
      );
    }
    const c = crossings(order);
    if (c < bestCrossings) {
      bestCrossings = c;
      best = order.map((l) => [...l]);
    }
  }
  order = best;

  // x: pull towards neighbours, then pack left to right and right to left, and average.
  const x = new Array<number>(all.length).fill(0);
  for (const row of order) {
    let at = 0;
    for (const v of row) {
      x[v] = at;
      at += widthOf(v) + gapX;
    }
    const shift = Math.floor(at / 2);
    for (const v of row) x[v] = get(x, v) - shift;
  }
  const centre = (v: number, towards: number) => get(x, v) + attachX(v, towards);
  const gapBetween = (a: number, b: number) =>
    all[a]?.dummy === true && all[b]?.dummy === true ? DUMMY_GAP : gapX;
  for (let pass = 0; pass < PASSES; pass++) {
    const down = pass % 2 === 0;
    for (let step = 0; step < rowCount; step++) {
      const row = order[down ? step : rowCount - 1 - step] ?? [];
      const want = row.map((v) => {
        const near = [...((down ? ups[v] : downs[v]) ?? [])];
        if (pass > BOTH_SIDES_AFTER) near.push(...((down ? downs[v] : ups[v]) ?? []));
        if (near.length === 0) return get(x, v);
        // The two ends of a link, each at its attachment point.
        let sum = 0;
        for (const w of near) sum += centre(w, v) - attachX(v, w);
        return Math.round(sum / near.length);
      });
      const left = [...want];
      for (let i = 1; i < row.length; i++) {
        const a = get(row, i - 1);
        left[i] = Math.max(
          get(left, i),
          get(left, i - 1) + widthOf(a) + gapBetween(a, get(row, i)),
        );
      }
      const right = [...want];
      for (let i = row.length - 2; i >= 0; i--) {
        const a = get(row, i);
        right[i] = Math.min(
          get(right, i),
          get(right, i + 1) - widthOf(a) - gapBetween(a, get(row, i + 1)),
        );
      }
      row.forEach((v, i) => {
        x[v] = Math.round((get(left, i) + get(right, i)) / 2);
      });
      for (let i = 1; i < row.length; i++) {
        const a = get(row, i - 1);
        const b = get(row, i);
        x[b] = Math.max(get(x, b), get(x, a) + widthOf(a) + gapBetween(a, b));
      }
    }
  }
  let minX = Number.POSITIVE_INFINITY;
  for (const v of x) minX = Math.min(minX, v);
  for (let v = 0; v < all.length; v++) x[v] = get(x, v) - minX;

  // y: a layer is as tall as its tallest item; the gap under it holds a row for each edge whose
  // horizontal runs would overlap, and a row for labels. A row of label room takes no height: an
  // edge through it is one span, from its end above to its end below.
  const layerH = rowOfLayer.map((r) => {
    let h = 1;
    for (const v of order[r] ?? []) if (all[v]?.dummy === false) h = Math.max(h, all[v]?.h ?? 1);
    return h;
  });
  const gaps = rowOfLayer.map((r, l) => {
    const spans: Array<readonly [number, number]> = [];
    for (const v of order[r] ?? []) {
      for (const w of downs[v] ?? []) {
        const a = Math.round(centre(v, w));
        const b = Math.round(centre(w, v));
        let lo = Math.min(a, b);
        let hi = Math.max(a, b);
        if (roomUnder[l] === true) {
          for (const z of downs[w] ?? []) {
            const c = Math.round(centre(z, w));
            lo = Math.min(lo, c);
            hi = Math.max(hi, c);
          }
        }
        if (lo !== hi) spans.push([lo, hi]);
      }
    }
    spans.sort((p, q) => p[0] - q[0]);
    const tracks: number[] = [];
    for (const [a, b] of spans) {
      const t = tracks.findIndex((end) => end < a - 1);
      if (t >= 0) tracks[t] = b;
      else tracks.push(b);
    }
    return Math.max(gapY, tracks.length + 2);
  });
  const top: number[] = [];
  let y = 0;
  for (let l = 0; l < layers; l++) {
    top.push(y);
    y += get(layerH, l) + (l + 1 < layers ? get(gaps, l) : 0);
  }

  const at = new Map<string, Rect>();
  for (let v = 0; v < items.length; v++) {
    const item = items[v];
    if (item === undefined) continue;
    const l = get(layer, v);
    at.set(item.key, {
      x: get(x, v),
      y: get(top, l) + Math.floor((get(layerH, l) - item.h) / 2),
      w: item.w,
      h: item.h,
    });
  }
  let w = 0;
  for (let v = 0; v < all.length; v++) w = Math.max(w, get(x, v) + widthOf(v));
  return { w, h: y, at };
}
