import { describe, expect, test } from "bun:test";
import {
  checkStatusCategory,
  checkStatusName,
  DEFAULT_STATUSES,
  isStatusCategory,
  NEW_STATUS_CATEGORIES,
  STATUS_CATEGORIES,
  sameStatusName,
} from "../../../src/core/entities/status.ts";
import { expectHacopaError } from "../../hacopa-error.ts";

test("a status category is one of the four", () => {
  expect(STATUS_CATEGORIES).toEqual(["backlog", "unstarted", "started", "complete"]);
  for (const category of STATUS_CATEGORIES) expect(isStatusCategory(category)).toBe(true);
  for (const other of ["someday", "Backlog", ""]) expect(isStatusCategory(other)).toBe(false);
});

test("a new project's statuses: Backlog is fixed and To do is the starting status", () => {
  expect(DEFAULT_STATUSES.map((s) => [s.name, s.category])).toEqual([
    ["Backlog", "backlog"],
    ["To do", "unstarted"],
    ["In progress", "started"],
    ["Done", "complete"],
  ]);
  expect(DEFAULT_STATUSES.filter((s) => s.isFixed).map((s) => s.name)).toEqual(["Backlog"]);
  expect(DEFAULT_STATUSES.filter((s) => s.isStarting).map((s) => s.name)).toEqual(["To do"]);
});

describe("a status's category", () => {
  test("is accepted when it is unstarted, started or complete", () => {
    for (const category of ["unstarted", "started", "complete"]) {
      expect(checkStatusCategory(category)).toBe(category as never);
    }
  });

  test("anything else is a validation error that lists only the categories a new status may have", () => {
    expectHacopaError(() => checkStatusCategory("someday"), {
      code: "validation",
      details: {
        rule: "status-category",
        category: "someday",
        categories: ["unstarted", "started", "complete"],
      },
    });
    expect(NEW_STATUS_CATEGORIES).toEqual(["unstarted", "started", "complete"]);
  });

  test("backlog is refused, since Backlog is the only status in it", () => {
    expectHacopaError(() => checkStatusCategory("backlog"), {
      code: "validation",
      rule: "backlog-category",
    });
  });
});

test("a status name is not blank and holds no control character", () => {
  for (const name of ["Review", "Won't do", " padded ", "Готово"]) {
    expect(() => checkStatusName(name)).not.toThrow();
  }
  for (const name of ["", "  ", "\t", "a\nb", "a\tb", "\u001b[31mred", "a\u007f", "a\u009b"]) {
    expectHacopaError(() => checkStatusName(name), {
      code: "validation",
      details: { rule: "status-name" },
    });
  }
});

test("status names are compared ignoring case", () => {
  expect(sameStatusName("In progress", "IN PROGRESS")).toBe(true);
  expect(sameStatusName("Done", "Done ")).toBe(false);
});
