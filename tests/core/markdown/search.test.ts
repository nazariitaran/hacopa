import { describe, expect, test } from "bun:test";
import { DocumentSearchIndex } from "../../../src/core/markdown/search.ts";
import { parsePage, segmentsOf } from "../../../src/core/markdown/segments.ts";

function indexOf(markdown: string): DocumentSearchIndex {
  return new DocumentSearchIndex(segmentsOf(parsePage(markdown)));
}

describe("DocumentSearchIndex", () => {
  test("returns empty results for an empty query or empty document", () => {
    const idx = indexOf("Hello world");
    expect(idx.search("").count).toBe(0);
    expect(idx.search("").at(0)).toBeUndefined();
    expect(idx.search("").nearestFrom(0, 0)).toBe(-1);

    const empty = indexOf("");
    expect(empty.search("hello").count).toBe(0);
  });

  test("matches case-insensitively across headings, paragraphs, lists, code and tables", () => {
    const md = [
      "# Auth Overview",
      "",
      "The **auth** service checks tokens.",
      "",
      "- Configure auth timeout",
      "",
      "```ts",
      "const AUTH_KEY = 'auth';",
      "```",
      "",
      "| Service | Role |",
      "| --- | --- |",
      "| auth-api | validates auth |",
    ].join("\n");
    const idx = indexOf(md);
    const res = idx.search("auth");
    expect(res.count).toBe(7);

    const texts = Array.from({ length: res.count }, (_, i) => {
      const m = res.at(i);
      if (m === undefined) return "";
      const seg = idx.segments[m.segment];
      return seg?.text.slice(m.start, m.end) ?? "";
    });
    expect(texts).toEqual(["Auth", "auth", "auth", "AUTH", "auth", "auth", "auth"]);
  });

  test("finds non-overlapping occurrences only", () => {
    const idx = indexOf("aaaa aaaaa");
    const res = idx.search("aa");
    expect(res.count).toBe(4);
    const ranges = Array.from({ length: res.count }, (_, i) => {
      const m = res.at(i);
      return [m?.start, m?.end];
    });
    expect(ranges).toEqual([
      [0, 2],
      [2, 4],
      [5, 7],
      [7, 9],
    ]);
  });

  test("does not match across segment boundaries", () => {
    const idx = indexOf("alpha\n\nbeta");
    expect(idx.search("alpha beta").count).toBe(0);
    expect(idx.search("alphabeta").count).toBe(0);
    expect(idx.search("alpha").count).toBe(1);
    expect(idx.search("beta").count).toBe(1);
  });

  test("matches phrases across inline formatting and soft line breaks inside one paragraph", () => {
    const idx = indexOf("hello **bold**\nworld");
    const res = idx.search("hello bold world");
    expect(res.count).toBe(1);
    const match = res.at(0);
    expect(match?.start).toBe(0);
    expect(match?.end).toBe("hello bold world".length);
  });

  test("preserves literal whitespace in queries without trimming", () => {
    const idx = indexOf("foobar foo bar");
    const res = idx.search("foo ");
    expect(res.count).toBe(1);
    expect(res.at(0)?.start).toBe(7);
    expect(res.at(0)?.end).toBe(11);
  });

  test("handles Unicode case-folding length drift (Turkish dotted capital I)", () => {
    const idx = indexOf("İstanbul and tanbul");
    const res = idx.search("tanbul");
    expect(res.count).toBe(2);
    const seg = idx.segments[0];
    expect(seg).toBeDefined();
    const first = res.at(0);
    const second = res.at(1);
    expect(seg?.text.slice(first?.start, first?.end)).toBe("tanbul");
    expect(seg?.text.slice(second?.start, second?.end)).toBe("tanbul");
  });

  test("handles CJK and emoji text accurately", () => {
    const idx = indexOf("🚀 launch 検索テスト launch");
    const res = idx.search("検索");
    expect(res.count).toBe(1);
    const m = res.at(0);
    expect(idx.segments[0]?.text.slice(m?.start, m?.end)).toBe("検索");
  });

  test("normalizes Greek final sigma (ς/σ) on both text and query", () => {
    const idx = indexOf("ΟΔΟΣ και ΟΔΟΣΑ και λόγος");
    const res = idx.search("ΟΔΟΣ");
    expect(res.count).toBe(2);
    expect(idx.segments[0]?.text.slice(res.at(0)?.start, res.at(0)?.end)).toBe("ΟΔΟΣ");
    expect(idx.segments[0]?.text.slice(res.at(1)?.start, res.at(1)?.end)).toBe("ΟΔΟΣ");

    const sigmas = idx.search("σ");
    expect(sigmas.count).toBe(3);
    expect(idx.search("ς").count).toBe(3);
  });

  test("forSegment visits only matches in the requested segment", () => {
    const idx = indexOf("foo one foo\n\nbar two\n\nfoo three");
    const res = idx.search("foo");
    expect(res.count).toBe(3);

    const firstKey = idx.segments[0]?.key ?? "";
    const secondKey = idx.segments[1]?.key ?? "";
    const thirdKey = idx.segments[2]?.key ?? "";

    const hits = (key: string) => {
      const found: [number, number, number][] = [];
      res.forSegment(key, (index, start, end) => found.push([index, start, end]));
      return found;
    };

    expect(hits(firstKey)).toEqual([
      [0, 0, 3],
      [1, 8, 11],
    ]);
    expect(hits(secondKey)).toEqual([]);
    expect(hits(thirdKey)).toEqual([[2, 0, 3]]);
    expect(hits("nonexistent")).toEqual([]);
  });

  test("nearestFrom finds the first match at or after the anchor and wraps around", () => {
    const idx = indexOf("match A\n\nmatch B match C\n\nmatch D");
    const res = idx.search("match");
    expect(res.count).toBe(4);
    // Match 0: seg 0 @ 0
    // Match 1: seg 1 @ 0
    // Match 2: seg 1 @ 8
    // Match 3: seg 2 @ 0
    expect(res.nearestFrom(0, 0)).toBe(0);
    expect(res.nearestFrom(0, 1)).toBe(1);
    expect(res.nearestFrom(1, 0)).toBe(1);
    expect(res.nearestFrom(1, 1)).toBe(2);
    expect(res.nearestFrom(1, 8)).toBe(2);
    expect(res.nearestFrom(1, 9)).toBe(3);
    expect(res.nearestFrom(2, 0)).toBe(3);
    // Past the last match wraps back to 0.
    expect(res.nearestFrom(2, 1)).toBe(0);
    expect(res.nearestFrom(99, 0)).toBe(0);
  });

  test("filter keeps only matches whose segments pass the predicate and evaluates once per segment", () => {
    const idx = indexOf("Alpha alpha.\n\nBeta alpha.\n\nGamma alpha.");
    const results = idx.search("alpha");
    expect(results.count).toBe(4);

    const calls: string[] = [];
    const filtered = results.filter((key) => {
      calls.push(key);
      return key !== idx.segments[0]?.key;
    });
    expect(calls).toHaveLength(3);
    expect(filtered.count).toBe(2);
    expect(filtered.at(0)?.segment).toBe(1);
    expect(filtered.at(1)?.segment).toBe(2);
    expect(results.filter(() => true)).toBe(results);
    expect(results.filter(() => false).count).toBe(0);
  });

  test("includes segments inside closed details and inactive tabs", () => {
    const md = [
      "::: details Hidden",
      "secret needle here",
      ":::",
      "",
      "::: tabs",
      "::: tab First",
      "first tab",
      ":::",
      "::: tab Second",
      "second needle here",
      ":::",
      ":::",
    ].join("\n");
    const idx = indexOf(md);
    const res = idx.search("needle");
    expect(res.count).toBe(2);
  });
});
