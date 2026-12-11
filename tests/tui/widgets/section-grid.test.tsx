import { describe, expect, test } from "bun:test";
import { type GridSection, layoutGrid } from "../../../src/tui/widgets/section-grid.tsx";

function section(key: string, count: number): GridSection {
  const rows = Array.from({ length: count }, (_, i) => ({
    key: `${key}.${i}`,
    label: "x",
    text: "Do it",
  }));
  return { key, title: key, rows };
}

const SECTIONS = [section("a", 2), section("b", 5), section("c", 1)];

function keys(width: number) {
  const { rows, halves } = layoutGrid(SECTIONS, section("w", 5), width);
  return {
    rows: rows.map((row) => row.map((each) => each.key)),
    halves: halves.map((half) => half.length),
  };
}

describe("the grid of the sections", () => {
  test("two to a row in reading order, the wide one's rows halved", () => {
    expect(keys(80)).toEqual({ rows: [["a", "b"], ["c"]], halves: [3, 2] });
  });

  test("one to a row when two do not fit the width", () => {
    expect(keys(15)).toEqual({ rows: [["a"], ["b"], ["c"]], halves: [5] });
  });

  test("a row is as tall as its tallest section", () => {
    expect(layoutGrid(SECTIONS, undefined, 80).height).toBe(6 + 1 + 2);
  });
});
