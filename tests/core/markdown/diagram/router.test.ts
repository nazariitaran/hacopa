import { describe, expect, test } from "bun:test";
import { type RouteOptions, Router } from "../../../../src/core/markdown/diagram/router.ts";

describe("router", () => {
  test("with a lead of 2, a route runs straight two cells at each end, is four long, and its ends are its own", () => {
    const router = new Router(40, 20);
    // Side by side, offset: a route with no lead bends right next to each box.
    const from = { x: 2, y: 2, w: 5, h: 3 };
    const to = { x: 10, y: 8, w: 5, h: 3 };
    const cells = router.route(from, to, "a", { exit: { right: 0 }, entry: { left: 0 }, lead: 2 });
    if (cells === null) throw new Error("no route");
    const [a, b] = [cells[0], cells[1]];
    const [y, z] = [cells.at(-2), cells.at(-1)];
    expect([a?.[1], b?.[1], b?.[0]]).toEqual([a?.[1], a?.[1], (a?.[0] ?? 0) + 1]);
    expect([y?.[1], (z?.[0] ?? 0) - (y?.[0] ?? 0)]).toEqual([z?.[1], 1]);
    // Neither the cell after a lead's first nor the one before its last turns.
    expect(cells[2]?.[1]).toBe(a?.[1]);
    expect(cells.at(-3)?.[1]).toBe(z?.[1]);
    // Another net may neither touch nor cross a lead's cells.
    const across = router.route({ x: 6, y: 14, w: 5, h: 3 }, { x: 6, y: 0, w: 3, h: 1 }, "b");
    expect(across).not.toBeNull();
    const lead = new Set([a, b, y, z].map((cell) => `${cell?.[0]},${cell?.[1]}`));
    for (const [x, cy] of across ?? []) expect(lead.has(`${x},${cy}`)).toBe(false);
  });

  test("a route with a lead of 2 keeps off the lead cells of one routed before it", () => {
    const router = new Router(40, 24);
    const first = router.route({ x: 2, y: 2, w: 5, h: 3 }, { x: 14, y: 2, w: 5, h: 3 }, "a", {
      exit: { right: 0 },
      entry: { left: 0 },
      lead: 2,
    });
    // Straight down through the gap between the two boxes, where the first route's leads lie.
    const second = router.route({ x: 7, y: 14, w: 7, h: 3 }, { x: 7, y: 0, w: 7, h: 1 }, "b", {
      exit: { top: 0 },
      entry: { bottom: 0 },
      lead: 2,
    });
    if (first === null || second === null) throw new Error("no route");
    const leads = new Set(
      [first[0], first[1], first.at(-2), first.at(-1)].map((c) => `${c?.[0]},${c?.[1]}`),
    );
    expect(second.some(([x, y]) => y === 3 && x > 6 && x < 14)).toBe(true);
    for (const [x, y] of second) expect(leads.has(`${x},${y}`)).toBe(false);
  });

  test("with a lead of 2, boxes one cell apart have no route, rather than one of a single cell", () => {
    const router = new Router(30, 12);
    const cells = router.route({ x: 2, y: 2, w: 5, h: 3 }, { x: 8, y: 2, w: 5, h: 3 }, "a", {
      exit: { right: 0 },
      entry: { left: 0 },
      lead: 2,
    });
    expect(cells).toBeNull();
  });

  test("with a lead of 2, a straight lead too short to reach the target leaves room for a detour", () => {
    const router = new Router(40, 20);
    const from = { x: 2, y: 4, w: 5, h: 3 };
    const to = { x: 10, y: 4, w: 5, h: 3 };
    const both = router.route(from, to, "a", {
      exit: { right: 0, bottom: 1 },
      entry: { left: 0 },
      lead: 2,
    });
    expect(both).not.toBeNull();
    expect(both?.[0]).toEqual([5, 7]);
    expect(both?.length).toBeGreaterThanOrEqual(4);
    const bottomOnly = new Router(40, 20).route(from, to, "a", {
      exit: { bottom: 1 },
      entry: { left: 0 },
      lead: 2,
    });
    expect(both).toEqual(bottomOnly);
  });

  test("a lead is 1 or 2, which the type check holds to", () => {
    // @ts-expect-error only leads of 1 and 2 are kept straight at both ends
    const options: RouteOptions = { lead: 3 };
    expect(Object.keys(options)).toEqual(["lead"]);
  });

  test("with a lead of 2, a route between boxes three cells apart is four cells or none", () => {
    const router = new Router(20, 12);
    const cells = router.route({ x: 2, y: 2, w: 5, h: 3 }, { x: 10, y: 2, w: 5, h: 3 }, "a", {
      exit: { right: 0 },
      entry: { left: 0 },
      lead: 2,
    });
    expect(cells === null || cells.length >= 4).toBe(true);
  });

  test("goes round a wall", () => {
    const router = new Router(30, 15);
    router.block({ x: 0, y: 6, w: 12, h: 2 });
    const cells = router.route({ x: 2, y: 1, w: 5, h: 3 }, { x: 2, y: 11, w: 5, h: 3 }, "a");
    expect(cells).not.toBeNull();
    expect(cells?.some(([x]) => x >= 12)).toBe(true);
    for (const [x, y] of cells ?? []) expect(y >= 6 && y < 8 && x < 12).toBe(false);
  });

  test("crosses another net's line only straight across it", () => {
    const router = new Router(30, 20);
    const across = router.route({ x: 0, y: 8, w: 3, h: 3 }, { x: 26, y: 8, w: 3, h: 3 }, "a", {
      exit: { right: 0 },
      entry: { left: 0 },
    });
    const down = router.route({ x: 12, y: 0, w: 5, h: 3 }, { x: 12, y: 16, w: 5, h: 3 }, "b");
    expect(across).not.toBeNull();
    expect(down).not.toBeNull();
    const row = new Set((across ?? []).map(([x, y]) => `${x},${y}`));
    const shared = (down ?? []).filter(([x, y]) => row.has(`${x},${y}`));
    expect(shared).toHaveLength(1);
    const k = (down ?? []).findIndex(
      ([x, y]) => `${x},${y}` === `${shared[0]?.[0]},${shared[0]?.[1]}`,
    );
    expect(down?.[k - 1]?.[0]).toBe(down?.[k + 1]?.[0]);
  });

  test("one net's edges share cells; another net's never runs along them", () => {
    const router = new Router(40, 20);
    const a = { x: 15, y: 1, w: 5, h: 3 };
    const down = { exit: { bottom: 0 } };
    const left = router.route(a, { x: 6, y: 15, w: 5, h: 3 }, "a", down);
    const right = router.route(a, { x: 26, y: 15, w: 5, h: 3 }, "a", down);
    const cellsOf = (route: typeof left) => new Set((route ?? []).map(([x, y]) => `${x},${y}`));
    const leftCells = cellsOf(left);
    expect([...cellsOf(right)].filter((cell) => leftCells.has(cell)).length).toBeGreaterThan(5);
    const other = router.route({ x: 30, y: 1, w: 5, h: 3 }, { x: 2, y: 15, w: 5, h: 3 }, "b");
    expect(other).not.toBeNull();
    // A run of two cells in one axis, from either route of net "a".
    const runs = new Set<string>();
    for (const route of [left, right]) {
      (route ?? []).forEach(([x, y], k) => {
        const next = route?.[k + 1];
        if (next !== undefined) runs.add([x, y, next[0], next[1]].join(","));
      });
    }
    (other ?? []).forEach(([x, y], k) => {
      const next = other?.[k + 1];
      if (next === undefined) return;
      expect(runs.has([x, y, next[0], next[1]].join(","))).toBe(false);
      expect(runs.has([next[0], next[1], x, y].join(","))).toBe(false);
    });
  });

  test("no route when a wall cuts the target off, after searching every cell it can reach", () => {
    const router = new Router(20, 20);
    router.block({ x: 0, y: 8, w: 20, h: 1 });
    expect(router.route({ x: 5, y: 1, w: 3, h: 3 }, { x: 5, y: 14, w: 3, h: 3 }, "a")).toBeNull();
    expect(router.expanded).toBeGreaterThan(100);
  });

  test("no route, and no search, when every way into the target is taken", () => {
    const router = new Router(20, 20);
    const target = { x: 8, y: 12, w: 3, h: 3 };
    // The ring of cells around the target, where every way in arrives.
    router.reserve({ x: 7, y: 11, w: 5, h: 1 });
    router.reserve({ x: 7, y: 15, w: 5, h: 1 });
    router.reserve({ x: 7, y: 12, w: 1, h: 3 });
    router.reserve({ x: 11, y: 12, w: 1, h: 3 });
    expect(router.route({ x: 8, y: 1, w: 3, h: 3 }, target, "a")).toBeNull();
    expect(router.expanded).toBe(0);
  });

  test("no route when the search runs out of steps", () => {
    const open = new Router(20, 20);
    expect(
      open.route({ x: 5, y: 1, w: 3, h: 3 }, { x: 5, y: 14, w: 3, h: 3 }, "a", {}, 3),
    ).toBeNull();
    expect(open.expanded).toBe(3);
    expect(open.route({ x: 5, y: 1, w: 3, h: 3 }, { x: 5, y: 14, w: 3, h: 3 }, "a")).not.toBeNull();
  });
});
