import { describe, expect, test } from "bun:test";
import { HacopaError } from "../../src/core/errors.ts";
import { checkPageName, MAX_PAGE_NAME_LENGTH, storedBody } from "../../src/core/page.ts";

function ruleOf(check: () => void): string | undefined {
  try {
    check();
  } catch (error) {
    if (error instanceof HacopaError && error.code === "validation") {
      return String(error.details.rule);
    }
    throw error;
  }
  return undefined;
}

describe("a page name", () => {
  test("follows the rules of every name", () => {
    for (const name of ["", " ", "a\nb", "a\tb", "\u001b[1m", "\u0085"]) {
      expect(ruleOf(() => checkPageName(name))).toBe("page-name");
    }
  });

  test("holds no /, |, [ or ], and does not start with #", () => {
    for (const name of ["a/b", "a|b", "a[b", "a]b", "#12", "# heading"]) {
      expect(ruleOf(() => checkPageName(name))).toBe("page-name");
    }
    for (const name of ["C#", "a # b", "a\\b", "(a) {b} <c>", "Ärger"]) {
      expect(ruleOf(() => checkPageName(name))).toBeUndefined();
    }
  });

  test("holds at most 80 Unicode code points", () => {
    expect(MAX_PAGE_NAME_LENGTH).toBe(80);
    for (const unit of ["x", "é", "🙂"]) {
      expect(ruleOf(() => checkPageName(unit.repeat(80)))).toBeUndefined();
      expect(ruleOf(() => checkPageName(unit.repeat(81)))).toBe("page-name");
    }
    // A skin-toned thumb is two code points.
    expect(ruleOf(() => checkPageName("\u{1f44d}\u{1f3fd}".repeat(40)))).toBeUndefined();
    expect(ruleOf(() => checkPageName(`${"\u{1f44d}\u{1f3fd}".repeat(40)}x`))).toBe("page-name");
  });
});

test("an empty or missing body is stored as null", () => {
  expect([storedBody(undefined), storedBody(null), storedBody(""), storedBody(" ")]).toEqual([
    null,
    null,
    null,
    " ",
  ]);
});
