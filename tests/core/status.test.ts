import { expect, test } from "bun:test";
import { isStatusCategory, STATUS_CATEGORIES } from "../../src/core/status.ts";

test("a status category is one of the four", () => {
  expect(STATUS_CATEGORIES).toEqual(["backlog", "unstarted", "started", "complete"]);
  for (const category of STATUS_CATEGORIES) expect(isStatusCategory(category)).toBe(true);
  for (const other of ["someday", "Backlog", ""]) expect(isStatusCategory(other)).toBe(false);
});
