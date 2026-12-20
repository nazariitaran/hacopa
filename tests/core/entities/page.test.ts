import { describe, expect, test } from "bun:test";
import {
  checkPageName,
  MAX_PAGE_NAME_LENGTH,
  storedBody,
} from "../../../src/core/entities/page.ts";
import { expectHacopaError } from "../../hacopa-error.ts";

describe("a page name", () => {
  test("follows the rules of every name", () => {
    for (const name of ["", " ", "a\nb", "a\tb", "\u001b[1m", "\u0085"]) {
      expectHacopaError(() => checkPageName(name), { code: "validation", rule: "page-name" });
    }
  });

  test("holds no /, |, [ or ], and does not start with #", () => {
    for (const name of ["a/b", "a|b", "a[b", "a]b", "#12", "# heading"]) {
      expectHacopaError(() => checkPageName(name), { code: "validation", rule: "page-name" });
    }
    for (const name of ["C#", "a # b", "a\\b", "(a) {b} <c>", "Ärger"]) {
      expect(() => checkPageName(name)).not.toThrow();
    }
  });

  test("holds at most 80 Unicode code points", () => {
    expect(MAX_PAGE_NAME_LENGTH).toBe(80);
    for (const unit of ["x", "é", "🙂"]) {
      expect(() => checkPageName(unit.repeat(80))).not.toThrow();
      expectHacopaError(() => checkPageName(unit.repeat(81)), {
        code: "validation",
        rule: "page-name",
      });
    }
    // A skin-toned thumb is two code points.
    expect(() => checkPageName("\u{1f44d}\u{1f3fd}".repeat(40))).not.toThrow();
    expectHacopaError(() => checkPageName(`${"\u{1f44d}\u{1f3fd}".repeat(40)}x`), {
      code: "validation",
      rule: "page-name",
    });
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
