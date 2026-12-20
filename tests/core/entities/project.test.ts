import { expect, test } from "bun:test";
import {
  checkHideDoneAfterDays,
  checkProjectName,
  DEFAULT_STARTUP_PAGE,
  defaultProjectName,
  hideDoneAfterDaysFromText,
  hideDoneBefore,
  isStartupPage,
  MAX_HIDE_DONE_DAYS,
} from "../../../src/core/entities/project.ts";
import { expectHacopaError } from "../../hacopa-error.ts";

test("the default name is the folder's name with every character outside [A-Za-z0-9-] made a -", () => {
  expect(defaultProjectName("/Users/x/code/hacopa-src")).toBe("hacopa-src");
  expect(defaultProjectName("/private/tmp/x/My Proj")).toBe("My-Proj");
  expect(defaultProjectName("/a/b/")).toBe("b");
  expect(defaultProjectName("/Ünï_cödé.v2")).toBe("-n--c-d--v2");
  expect(defaultProjectName("/emoji😀")).toBe("emoji-");
  expect(defaultProjectName("/")).toBe("project");
});

test("the startup page is board or docs, and docs by default", () => {
  expect(["board", "docs"].map(isStartupPage)).toEqual([true, true]);
  expect(["tickets", "Board", ""].map(isStartupPage)).toEqual([false, false, false]);
  expect(DEFAULT_STARTUP_PAGE).toBe("docs");
});

test("Done tickets hide after a whole number of days from 1 to the most", () => {
  for (const days of [1, 30, MAX_HIDE_DONE_DAYS]) expect(checkHideDoneAfterDays(days)).toBe(days);
  for (const days of [0, -1, 1.5, MAX_HIDE_DONE_DAYS + 1, Number.NaN, "7", null]) {
    expectHacopaError(() => checkHideDoneAfterDays(days), {
      code: "validation",
      rule: "hide-done-days",
    });
  }
  expect(hideDoneAfterDaysFromText("14")).toBe(14);
  expect(hideDoneAfterDaysFromText("007")).toBe(7);
  for (const text of ["", " 7", "7 ", "1e3", "0x10", "+7", "7.0", "10000", "0"]) {
    expectHacopaError(() => hideDoneAfterDaysFromText(text), { rule: "hide-done-days" });
  }
});

test("the cut-off is the days before now, and none while the setting is unset", () => {
  const now = Date.parse("2026-12-06T12:00:00.000Z");
  expect(hideDoneBefore(2, now)).toBe(Date.parse("2026-12-04T12:00:00.000Z"));
  expect(hideDoneBefore(undefined, now)).toBeNull();
});

test("a project name is not blank and holds no control character", () => {
  for (const name of ["demo", "my project", " padded ", "café"]) {
    expect(() => checkProjectName(name)).not.toThrow();
  }
  for (const name of ["", " ", "\t", "a\nb", "a\tb", "a\rb", "\u001b[2J", "a\u007f", "a\u0085"]) {
    expectHacopaError(() => checkProjectName(name), {
      code: "validation",
      details: { rule: "project-name" },
    });
  }
});
