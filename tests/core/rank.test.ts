import { describe, expect, test } from "bun:test";
import { HacopaError } from "../../src/core/errors.ts";
import { FIRST_RANK, RANK_DIGITS, rankAfter, rankParts } from "../../src/core/rank.ts";

/** Byte order, as SQLite compares text with its default collation. */
function byteOrder(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

describe("the rank digits", () => {
  test("are the 62 letters and digits in ASCII order", () => {
    expect(RANK_DIGITS.length).toBe(62);
    expect([...RANK_DIGITS].sort(byteOrder).join("")).toBe(RANK_DIGITS);
  });
});

describe("appending", () => {
  test("starts at the first rank", () => {
    expect(rankAfter(null)).toBe(FIRST_RANK);
  });

  test("10,000 appends each sort after the one before, and stay short", () => {
    const ranks = [rankAfter(null)];
    for (let n = 1; n < 10_000; n++) ranks.push(rankAfter(ranks.at(-1) ?? null));
    for (let n = 1; n < ranks.length; n++) {
      expect(byteOrder(ranks[n - 1] ?? "", ranks[n] ?? "")).toBe(-1);
    }
    expect(Math.max(...ranks.slice(0, 4000).map((r) => r.length))).toBe(4);
    expect(Math.max(...ranks.map((r) => r.length))).toBe(4);
  });

  test("grows the integer part by one digit when it runs out", () => {
    expect(rankAfter("a0")).toBe("a1");
    expect(rankAfter("a9")).toBe("aA");
    expect(rankAfter("az")).toBe("b00");
    expect(rankAfter("bzz")).toBe("c000");
  });

  test("crosses from the ranks below the first one up to it", () => {
    expect(rankAfter("Zz")).toBe("a0");
    expect(rankAfter("Yzz")).toBe("Z0");
    expect(rankAfter("Z5")).toBe("Z6");
  });

  test("after a rank with a fraction, takes the next integer part", () => {
    expect(rankAfter("a0V")).toBe("a1");
    expect(byteOrder("a0V", rankAfter("a0V"))).toBe(-1);
  });

  test("refuses a malformed rank", () => {
    for (const bad of ["", "0", "a", "b0", "a0-", "a00", "a0V0", "é0"]) {
      expect(() => rankAfter(bad)).toThrow(HacopaError);
    }
  });

  test("refuses to go past the largest integer part", () => {
    expect(() => rankAfter(`z${"z".repeat(26)}`)).toThrow(HacopaError);
  });
});

describe("a rank's parts", () => {
  test("split at the length its first character gives", () => {
    expect(rankParts("a0")).toEqual({ integer: "a0", fraction: "" });
    expect(rankParts("b0Vx")).toEqual({ integer: "b0V", fraction: "x" });
    expect(rankParts("Zz5")).toEqual({ integer: "Zz", fraction: "5" });
  });
});
