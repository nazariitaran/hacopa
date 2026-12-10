import { describe, expect, test } from "bun:test";
import { HacopaError } from "../../src/core/errors.ts";
import { parseLineRange, sliceLines } from "../../src/core/line-range.ts";

describe("parseLineRange", () => {
  test("N-M, N- and N", () => {
    expect(parseLineRange("40-80")).toEqual({ from: 40, to: 80 });
    expect(parseLineRange("3-3")).toEqual({ from: 3, to: 3 });
    expect(parseLineRange("40-")).toEqual({ from: 40, to: null });
    expect(parseLineRange("7")).toEqual({ from: 7, to: 7 });
  });

  test.each([
    "",
    "0",
    "0-3",
    "3-0",
    "80-40",
    "abc",
    "3-x",
    "-5",
    "-",
    "05",
    "3--5",
    " 3",
    "3 - 5",
    "1.5",
    "99999999999999999999",
  ])("%p is not a range", (text) => {
    expect(parseLineRange(text)).toBeUndefined();
  });
});

describe("sliceLines", () => {
  const body = "one\ntwo\nthree\nfour\n";

  test("picks the lines and says how many the body has", () => {
    expect(sliceLines(body, { from: 2, to: 3 }, "body")).toEqual({
      from: 2,
      to: 3,
      total: 4,
      text: "two\nthree",
    });
    expect(sliceLines(body, { from: 3, to: null }, "body")).toMatchObject({
      from: 3,
      to: 4,
      text: "three\nfour",
    });
  });

  test("a range past the end stops at the last line", () => {
    expect(sliceLines(body, { from: 4, to: 400 }, "body")).toEqual({
      from: 4,
      to: 4,
      total: 4,
      text: "four",
    });
  });

  test("a start past the end, or any range of an empty body, is refused", () => {
    for (const [text, from, total] of [
      [body, 5, 4],
      [null, 1, 0],
      ["", 1, 0],
    ] as const) {
      let error: unknown;
      try {
        sliceLines(text, { from, to: null }, "body");
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(HacopaError);
      expect(error).toMatchObject({ code: "validation", details: { rule: "line-range", total } });
    }
  });
});
