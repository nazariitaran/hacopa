import { describe, expect, test } from "bun:test";
import { labelSpot, worseDrawing } from "../../../../src/core/markdown/diagram/graph-scene.ts";
import { Router } from "../../../../src/core/markdown/diagram/router.ts";

/** Two one-row boxes side by side, joined by a short line along row 5 from (9,5) to (12,5). */
function shortRun(): { router: Router; cells: Array<readonly [number, number]> } {
  const router = new Router(30, 10);
  const from = { x: 2, y: 5, w: 7, h: 1 };
  const to = { x: 13, y: 5, w: 6, h: 1 };
  router.block(from);
  router.block(to);
  const cells = router.route(from, to, "a", { exit: { right: 0 }, entry: { left: 0 } });
  if (cells === null) throw new Error("no route");
  return { router, cells };
}

describe("label spots", () => {
  test("a label goes off-centre over the line when the centred spots are taken", () => {
    const { router, cells } = shortRun();
    expect(cells).toEqual([
      [9, 5],
      [10, 5],
      [11, 5],
      [12, 5],
    ]);
    router.reserve({ x: 11, y: 4, w: 19, h: 1 });
    router.reserve({ x: 0, y: 6, w: 30, h: 1 });
    expect(labelSpot(router, cells, 8, true)).toEqual({ x: 2, y: 4, onLine: false });
  });

  test("a label goes beside the first cell of a vertical line before it goes on the line", () => {
    const router = new Router(40, 20);
    const from = { x: 10, y: 1, w: 5, h: 3 };
    const to = { x: 10, y: 12, w: 5, h: 3 };
    router.block(from);
    router.block(to);
    const cells = router.route(from, to, "a", { exit: { bottom: 0 }, entry: { top: 0 } });
    if (cells === null) throw new Error("no route");
    expect(cells[0]).toEqual([12, 4]);
    expect(cells.at(-1)).toEqual([12, 11]);
    // Rows 5 to 11 are taken on both sides; row 4 is free to the right.
    router.reserve({ x: 0, y: 5, w: 12, h: 7 });
    router.reserve({ x: 13, y: 5, w: 27, h: 7 });
    expect(labelSpot(router, cells, 6, false)).toEqual({ x: 14, y: 4, onLine: false });
  });

  test("a label goes on its line only when no spot along it is free", () => {
    const { router, cells } = shortRun();
    router.reserve({ x: 0, y: 4, w: 30, h: 1 });
    router.reserve({ x: 0, y: 6, w: 30, h: 1 });
    expect(labelSpot(router, cells, 1, true)).toEqual({ x: 10, y: 5, onLine: true });
  });

  test("a label goes on its line only clear of the lead cells that hold a marked route's marks", () => {
    const router = new Router(20, 10);
    const from = { x: 2, y: 3, w: 5, h: 3 };
    const to = { x: 12, y: 3, w: 5, h: 3 };
    router.block(from);
    router.block(to);
    const cells = router.route(from, to, "a", { exit: { right: 0 }, entry: { left: 0 }, lead: 2 });
    expect(cells).toEqual([
      [7, 4],
      [8, 4],
      [9, 4],
      [10, 4],
      [11, 4],
    ]);
    if (cells === null) return;
    router.reserve({ x: 0, y: 3, w: 20, h: 1 });
    router.reserve({ x: 0, y: 5, w: 20, h: 1 });
    expect(labelSpot(router, cells, 3, false)).toEqual({ x: 8, y: 4, onLine: true });
    expect(labelSpot(router, cells, 3, false, 2)).toBeNull();
    expect(labelSpot(router, cells, 1, false, 2)).toBeNull();
  });

  test("a route of one cell takes a label above, below or beside it", () => {
    const router = new Router(30, 10);
    const from = { x: 2, y: 5, w: 3, h: 1 };
    const to = { x: 6, y: 5, w: 3, h: 1 };
    router.block(from);
    router.block(to);
    const cells = router.route(from, to, "a", { exit: { right: 0 }, entry: { left: 0 } });
    expect(cells).toEqual([[5, 5]]);
    if (cells === null) return;
    expect(labelSpot(router, cells, 4, true)).toEqual({ x: 3, y: 4, onLine: false });

    // Between two boxes one above the other, only beside it is free.
    const stacked = new Router(30, 10);
    const top = { x: 5, y: 1, w: 3, h: 2 };
    const bottom = { x: 5, y: 4, w: 3, h: 2 };
    stacked.block(top);
    stacked.block(bottom);
    const down = stacked.route(top, bottom, "a", { exit: { bottom: 0 }, entry: { top: 0 } });
    expect(down).toEqual([[6, 3]]);
    if (down === null) return;
    expect(labelSpot(stacked, down, 4, true)).toEqual({ x: 8, y: 3, onLine: false });
  });
});

describe("choosing between two drawings", () => {
  const drawing = (unrouted: number, roomless: number, onLine: number) => ({
    unrouted,
    roomless,
    onLine,
  });

  test("fewer edges with no route wins, whatever the labels", () => {
    expect(worseDrawing(drawing(0, 1, 1), drawing(1, 0, 0))).toBe(false);
    expect(worseDrawing(drawing(1, 0, 0), drawing(0, 1, 1))).toBe(true);
    expect(worseDrawing(drawing(0, 3, 0), drawing(1, 0, 0))).toBe(false);
  });

  test("then fewer labels with no room, then fewer on their lines; a tie is not worse", () => {
    expect(worseDrawing(drawing(0, 1, 0), drawing(0, 0, 2))).toBe(true);
    expect(worseDrawing(drawing(0, 0, 1), drawing(0, 0, 0))).toBe(true);
    expect(worseDrawing(drawing(0, 1, 1), drawing(0, 1, 1))).toBe(false);
  });
});
