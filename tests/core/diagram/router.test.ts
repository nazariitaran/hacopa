import { describe, expect, test } from "bun:test";
import { Router } from "../../../src/core/diagram/router.ts";

describe("router", () => {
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
