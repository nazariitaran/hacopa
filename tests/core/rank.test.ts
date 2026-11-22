import { describe, expect, test } from "bun:test";
import { HacopaError } from "../../src/core/errors.ts";
import {
  evenRanks,
  FIRST_RANK,
  placeAnchor,
  RANK_DIGITS,
  rankAfter,
  rankBefore,
  rankBetween,
  rankParts,
} from "../../src/core/rank.ts";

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
    for (const bad of ["", "0", "a", "b0", "a0-", "a00", "a0V0", "é0", `A${"0".repeat(26)}`]) {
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

/** A small seeded generator, so a failing case is the same on every run. */
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

function isValid(rank: string): boolean {
  try {
    rankParts(rank);
    return true;
  } catch {
    return false;
  }
}

/** Expects `lower < rank < upper` byte by byte, null being the open end, and a valid rank. */
function expectBetween(lower: string | null, rank: string, upper: string | null): void {
  const fits =
    isValid(rank) &&
    (lower === null || byteOrder(lower, rank) < 0) &&
    (upper === null || byteOrder(rank, upper) < 0);
  expect({ lower, rank, upper, fits }).toEqual({ lower, rank, upper, fits: true });
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

function digitsOf(random: () => number, length: number, edges: string): string {
  const pick = (chars: string) => chars.charAt(Math.floor(random() * chars.length));
  return Array.from({ length }, () => pick(random() < 0.3 ? edges : RANK_DIGITS)).join("");
}

/** A valid rank whose first `keep` characters are `prefix`'s, with digits near the edges. */
function rankFrom(random: () => number, prefix: string, keep: number): string {
  const head = prefix.charAt(0);
  const code = head.charCodeAt(0);
  const integerLength = head >= "a" ? code - 95 : 92 - code;
  let rank = prefix.slice(0, keep);
  if (rank.length < integerLength) rank += digitsOf(random, integerLength - rank.length, "0z");
  rank += digitsOf(random, Math.floor(random() * 7), "01yz");
  rank = rank.replace(/0+$/, "");
  while (!isValid(rank)) rank += "V";
  return rank;
}

/** Two random ranks: unrelated, or sharing a prefix so they differ late or only in the fraction. */
function randomPair(random: () => number): [string, string] {
  const heads = random() < 0.5 ? "ABYZabyz" : LETTERS;
  const first = rankFrom(random, heads.charAt(Math.floor(random() * heads.length)), 1);
  if (random() < 0.3) return [first, rankFrom(random, LETTERS.charAt(random() * 52), 1)];
  return [first, rankFrom(random, first, 1 + Math.floor(random() * first.length))];
}

describe("a rank before the first", () => {
  test("takes the previous integer part, or drops the fraction", () => {
    expect(rankBefore("a1")).toBe("a0");
    expect(rankBefore("a0")).toBe("Zz");
    expect(rankBefore("aA")).toBe("a9");
    expect(rankBefore("b00")).toBe("az");
    expect(rankBefore("Z0")).toBe("Yzz");
    expect(rankBefore("a5V")).toBe("a5");
  });

  test("reaches below the smallest integer part with a fraction", () => {
    const smallest = `A${"0".repeat(26)}`;
    expect(rankBefore(`A${"0".repeat(25)}1`)).toBe(`${smallest}V`);
    expectBetween(null, rankBefore(`${smallest}V`), `${smallest}V`);
    expectBetween(null, rankBefore(`${smallest}01`), `${smallest}01`);
  });

  test("10,000 in a row each sort before the one after, and stay short", () => {
    let first = FIRST_RANK;
    for (let n = 0; n < 10_000; n++) {
      const next = rankBefore(first);
      expectBetween(null, next, first);
      first = next;
    }
    expect(first.length).toBe(4);
  });
});

describe("a rank between two others", () => {
  test("with null ends is the first rank, a rank before, or a rank after", () => {
    expect(rankBetween(null, null)).toBe(FIRST_RANK);
    expect(rankBetween(null, "a5")).toBe("a4");
    expect(rankBetween("a5", null)).toBe("a6");
  });

  test("of adjacent integer parts adds a fraction digit", () => {
    expect(rankBetween("a0", "a1")).toBe("a0V");
    expect(rankBetween("az", "b00")).toBe("azV");
    expect(rankBetween("Zz", "a0")).toBe("ZzV");
    expect(rankBetween("a0", "a2")).toBe("a1");
  });

  test("of ranks that differ only in the fraction", () => {
    for (const [lower, upper] of [
      ["a0", "a0V"],
      ["a0V", "a0W"],
      ["a0V", "a0V1"],
      ["a01", "a02"],
      ["a0z", "a1"],
      ["a0zzz", "a1"],
      ["a00001", "a00002"],
    ] as const) {
      expectBetween(lower, rankBetween(lower, upper), upper);
    }
  });

  test("refuses ranks out of order or equal", () => {
    expect(() => rankBetween("a1", "a0")).toThrow(HacopaError);
    expect(() => rankBetween("a1", "a1")).toThrow(HacopaError);
  });

  test("fits strictly between 100,000 random pairs of valid ranks", () => {
    const random = generator(7);
    const kinds = { sameInteger: 0, adjacentIntegers: 0, other: 0 };
    for (let n = 0; n < 100_000; n++) {
      const [lower, upper] = randomPair(random).sort(byteOrder);
      if (lower === undefined || upper === undefined || lower === upper) continue;
      expectBetween(lower, rankBetween(lower, upper), upper);
      const low = rankParts(lower).integer;
      const high = rankParts(upper).integer;
      if (low === high) kinds.sameInteger++;
      else if (rankAfter(low) === high) kinds.adjacentIntegers++;
      else kinds.other++;
    }
    expect(kinds.sameInteger).toBeGreaterThan(10_000);
    expect(kinds.adjacentIntegers).toBeGreaterThan(100);
    expect(kinds.other).toBeGreaterThan(10_000);
  });

  test("1,000 in a row into the same gap grow about one digit per 6", () => {
    let upper = "a1";
    for (let n = 0; n < 1000; n++) {
      const next = rankBetween("a0", upper);
      expectBetween("a0", next, upper);
      upper = next;
    }
    expect(upper.length).toBeGreaterThan(160);
    expect(upper.length).toBeLessThan(180);
  });
});

describe("even ranks", () => {
  test("are the ranks appending gives", () => {
    expect(evenRanks(0)).toEqual([]);
    expect(evenRanks(3)).toEqual(["a0", "a1", "a2"]);
    expect(evenRanks(63).at(-1)).toBe("b00");
  });
});

describe("a ticket's place", () => {
  test("names the anchor, none for the top or the bottom", () => {
    expect(placeAnchor(1, "top")).toBeUndefined();
    expect(placeAnchor(1, "bottom")).toBeUndefined();
    expect(placeAnchor(1, { before: 2 })).toBe(2);
    expect(placeAnchor(1, { after: 3 })).toBe(3);
  });

  test("next to the ticket itself is refused", () => {
    for (const place of [{ before: 4 }, { after: 4 }]) {
      const error = (() => {
        try {
          placeAnchor(4, place);
        } catch (thrown) {
          return thrown;
        }
      })();
      expect(error).toBeInstanceOf(HacopaError);
      expect((error as HacopaError).details).toEqual({ rule: "same-ticket", id: 4 });
    }
  });
});
