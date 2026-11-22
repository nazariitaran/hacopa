import { describe, expect, test } from "bun:test";
import { HacopaError } from "../../src/core/errors.ts";
import {
  checkStatusCategory,
  checkStatusName,
  DEFAULT_STATUSES,
  isStatusCategory,
  NEW_STATUS_CATEGORIES,
  reorderedIds,
  STATUS_CATEGORIES,
  type StatusRecord,
  sameStatusName,
} from "../../src/core/status.ts";

function errorOf(run: () => unknown): HacopaError {
  try {
    run();
  } catch (error) {
    if (error instanceof HacopaError) return error;
    throw error;
  }
  throw new Error("expected a HacopaError");
}

test("a status category is one of the four", () => {
  expect(STATUS_CATEGORIES).toEqual(["backlog", "unstarted", "started", "complete"]);
  for (const category of STATUS_CATEGORIES) expect(isStatusCategory(category)).toBe(true);
  for (const other of ["someday", "Backlog", ""]) expect(isStatusCategory(other)).toBe(false);
});

test("a new project's statuses: Backlog is fixed and Todo is the starting status", () => {
  expect(DEFAULT_STATUSES.map((s) => [s.name, s.category])).toEqual([
    ["Backlog", "backlog"],
    ["Todo", "unstarted"],
    ["In progress", "started"],
    ["Done", "complete"],
    ["Won't do", "complete"],
  ]);
  expect(DEFAULT_STATUSES.filter((s) => s.isFixed).map((s) => s.name)).toEqual(["Backlog"]);
  expect(DEFAULT_STATUSES.filter((s) => s.isStarting).map((s) => s.name)).toEqual(["Todo"]);
});

describe("a status's category", () => {
  test("is accepted when it is unstarted, started or complete", () => {
    for (const category of ["unstarted", "started", "complete"]) {
      expect(checkStatusCategory(category)).toBe(category as never);
    }
  });

  test("anything else is a validation error that lists only the categories a new status may have", () => {
    const error = errorOf(() => checkStatusCategory("someday"));
    expect(error.code).toBe("validation");
    expect(error.message).toBe("a new status's category is one of: unstarted, started, complete");
    expect(error.details).toEqual({
      rule: "status-category",
      category: "someday",
      categories: ["unstarted", "started", "complete"],
    });
    expect(NEW_STATUS_CATEGORIES).toEqual(["unstarted", "started", "complete"]);
  });

  test("backlog is refused, since Backlog is the only status in it", () => {
    expect(errorOf(() => checkStatusCategory("backlog")).details.rule).toBe("backlog-category");
  });
});

test("a status name is not blank and holds no control character", () => {
  for (const name of ["Review", "Won't do", " padded ", "Готово"]) {
    expect(() => checkStatusName(name)).not.toThrow();
  }
  for (const name of ["", "  ", "\t", "a\nb", "a\tb", "\u001b[31mred", "a\u007f", "a\u009b"]) {
    const error = errorOf(() => checkStatusName(name));
    expect([error.code, error.details]).toEqual(["validation", { rule: "status-name" }]);
  }
});

test("status names are compared ignoring case", () => {
  expect(sameStatusName("In progress", "IN PROGRESS")).toBe(true);
  expect(sameStatusName("Done", "Done ")).toBe(false);
});

describe("the order after a move", () => {
  const statuses = [1, 2, 3, 4].map((id) => ({ id }) as StatusRecord);

  test("places the status before or after the anchor", () => {
    expect(reorderedIds(statuses, 4, "before", 2)).toEqual([1, 4, 2, 3]);
    expect(reorderedIds(statuses, 1, "after", 3)).toEqual([2, 3, 1, 4]);
    expect(reorderedIds(statuses, 1, "after", 4)).toEqual([2, 3, 4, 1]);
    expect(reorderedIds(statuses, 4, "before", 1)).toEqual([4, 1, 2, 3]);
  });

  test("a move to where the status already is keeps the order", () => {
    expect(reorderedIds(statuses, 2, "after", 1)).toEqual([1, 2, 3, 4]);
    expect(reorderedIds(statuses, 2, "before", 3)).toEqual([1, 2, 3, 4]);
  });

  test("a status or an anchor that is not in the list is refused", () => {
    expect(errorOf(() => reorderedIds(statuses, 9, "before", 1)).code).toBe("unexpected");
    expect(errorOf(() => reorderedIds(statuses, 1, "after", 9)).code).toBe("unexpected");
  });
});
