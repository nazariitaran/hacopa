import { expect, test } from "bun:test";
import { changedText, columns, counted } from "../../src/cli/output.ts";

test("columns align numbers right and text left, and leave each row's last cell as it is", () => {
  expect(
    columns([
      [9, "Beta", "-", "0/1"],
      [10, "A long name", "2026-03-01", "12/40"],
      [11, "Short row"],
    ]),
  ).toBe(
    [
      " 9  Beta         -           0/1",
      "10  A long name  2026-03-01  12/40",
      "11  Short row",
    ].join("\n"),
  );
  expect(columns([])).toBe("");
});

test("a count spells its word in the singular only for one", () => {
  expect([0, 1, 2].map((count) => counted(count, "page"))).toEqual([
    "0 pages",
    "1 page",
    "2 pages",
  ]);
});

test("the changed ids follow their count", () => {
  expect(changedText("plan", [])).toBe("no plan changed");
  expect(changedText("ticket", [4])).toBe("1 ticket changed: 4");
  expect(changedText("ticket", [4, 12])).toBe("2 tickets changed: 4, 12");
});
