import { describe, expect, test } from "bun:test";
import { fit, oneLine, textWidth, wrap } from "../../../src/core/diagram/text.ts";

describe("text by display width", () => {
  test("wide graphemes take two cells, emoji sequences one grapheme", () => {
    expect(textWidth("abc")).toBe(3);
    expect(textWidth("日本")).toBe(4);
    expect(textWidth("👍🏽")).toBe(2);
    expect(textWidth("👨‍👩‍👧")).toBe(2);
    expect(textWidth("é")).toBe(2 - 1);
  });

  test("fit cuts with … and never splits a grapheme", () => {
    expect(fit("hello world", 5)).toBe("hell…");
    expect(fit("hello", 5)).toBe("hello");
    expect(fit("日本語です", 5)).toBe("日本…");
    expect(fit("👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧", 5)).toBe("👨‍👩‍👧👨‍👩‍👧…");
    expect(fit("anything", 0)).toBe("");
  });

  test("wrap is greedy by width and cuts a word wider than a line", () => {
    expect(wrap("the quick brown fox jumps", 10)).toEqual(["the quick", "brown fox", "jumps"]);
    expect(wrap("supercalifragilistic is long", 8)).toEqual(["superca…", "is long"]);
    expect(wrap("日本語 日本語 日本語", 13)).toEqual(["日本語 日本語", "日本語"]);
    expect(wrap("  \t ", 10)).toEqual([]);
  });

  test("control characters take no cell and break nothing", () => {
    expect(textWidth("a\x07b")).toBe(2);
    expect(wrap("a\x1b[31mb c", 10)).toEqual(["a\x1b[31mb c"]);
    expect(oneLine(" a \t b\n c ")).toBe("a b c");
  });
});
