import { describe, expect, test } from "bun:test";
import { fuzzCommonMark, fuzzGfm } from "./differential.ts";

// A bounded run with fixed seeds; scripts/fuzz-markdown.ts runs the full one.
describe("differential fuzz", () => {
  test("CommonMark: every difference from commonmark.js is a listed deviation", () => {
    for (const seed of [11, 12]) {
      const run = fuzzCommonMark(10_000, seed);
      expect(run.threw).toEqual([]);
      expect(run.unexplained.slice(0, 5)).toEqual([]);
    }
  });

  test("GFM: every difference from micromark with its GFM extension is a listed deviation", () => {
    const run = fuzzGfm(10_000, 13);
    expect(run.threw).toEqual([]);
    expect(run.differences.slice(0, 5)).toEqual([]);
  }, 30_000);
});
