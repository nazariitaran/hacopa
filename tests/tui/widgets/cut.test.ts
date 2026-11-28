import { describe, expect, test } from "bun:test";
import { cut, fit, fitParts, fitTitle, oneLine, wrapLines } from "../../../src/tui/widgets/cut.ts";

describe("cut", () => {
  test("leaves text that fits", () => {
    expect(cut("hello", 5)).toBe("hello");
    expect(cut("", 3)).toBe("");
  });

  test("cuts at the end with an ellipsis", () => {
    expect(cut("hello world", 8)).toBe("hello w…");
    expect(cut("hello", 1)).toBe("…");
    expect(cut("hello", 0)).toBe("");
  });

  test("never splits a wide character, and counts it as two cells", () => {
    expect(cut("日本語テキスト", 7)).toBe("日本語…");
    expect(cut("日本語テキスト", 6)).toBe("日本…");
    expect(Bun.stringWidth(cut("日本語テキスト", 6))).toBe(5);
  });

  test("keeps an emoji sequence and a combining accent whole", () => {
    expect(cut("👩‍💻👩‍💻👩‍💻", 5)).toBe("👩‍💻👩‍💻…");
    expect(cut("👩‍💻👩‍💻👩‍💻", 4)).toBe("👩‍💻…");
    expect(cut("café au lait", 5)).toBe("café…");
    expect(cut("café au lait", 5)).toBe("café…");
  });
});

describe("fit", () => {
  test("pads to the width by display cells, on the side the alignment asks", () => {
    expect(fit("ab", 5)).toBe("ab   ");
    expect(fit("ab", 5, "right")).toBe("   ab");
    expect(fit("ab", 5, "center")).toBe(" ab  ");
    expect(fit("日本", 5, "right")).toBe(" 日本");
    expect(fit("日本語テ", 6)).toBe("日本… ");
  });
});

describe("one line", () => {
  test("strips escape sequences and turns line breaks and tabs into spaces", () => {
    expect(oneLine("a\x1b]52;c;aGk=\x07b\x1b[31mc\x1b[0m\nd\te\r")).toBe("abc d e");
  });

  test("a box title is cut to the box's width less its corners and dashes", () => {
    expect(fitTitle("A title that is far too long", 12)).toBe("A title…");
    expect(fitTitle("Fits", 12)).toBe("Fits");
    expect(fitTitle("x\x1b]52;c;aGk=\x07y", 12)).toBe("xy");
  });
});

describe("fitParts", () => {
  const parts = [
    { text: "a1", keep: 2 },
    { text: "b1", keep: 1 },
    { text: "c1", keep: 0 },
    { text: "a2", keep: 2 },
  ];

  test("keeps every part, two spaces apart, when they fit", () => {
    expect(fitParts(parts, 14)).toBe("a1  b1  c1  a2");
  });

  test("leaves out the lowest keep first, keeping the order of the rest", () => {
    expect(fitParts(parts, 13)).toBe("a1  b1  a2");
    expect(fitParts(parts, 9)).toBe("a1  a2");
  });

  test("stops taking a keep level at its first part that does not fit, and goes on to a lower one", () => {
    const wide = [
      { text: "aa", keep: 2 },
      { text: "wide one", keep: 1 },
      { text: "b", keep: 1 },
      { text: "c", keep: 0 },
    ];
    expect(fitParts(wide, 7)).toBe("aa  c");
    expect(fitParts(wide, 6)).toBe("aa  c");
    expect(fitParts(wide, 15)).toBe("aa  wide one  b");
  });

  test("cuts the first part taken when it alone is too wide, and strips escape sequences", () => {
    expect(
      fitParts(
        [
          { text: "abcdef", keep: 0 },
          { text: "x", keep: 1 },
        ],
        3,
      ),
    ).toBe("x");
    expect(fitParts([{ text: "abcdef", keep: 1 }], 4)).toBe("abc…");
    expect(fitParts([{ text: "\x1b[31mred\x1b[0m", keep: 1 }], 10)).toBe("red");
  });
});

describe("wrapLines", () => {
  test("keeps text that fits on one line without truncating", () => {
    expect(wrapLines("hello world", 12, 12, 2)).toEqual({
      lines: ["hello world"],
      truncated: false,
    });
  });

  test("wraps at word boundaries up to maxLines and cuts the last line with an ellipsis", () => {
    expect(wrapLines("Production React internals", 18, 18, 2)).toEqual({
      lines: ["Production React", "internals"],
      truncated: false,
    });
    expect(wrapLines("Performance & Stress Testing Guide", 18, 18, 2)).toEqual({
      lines: ["Performance &", "Stress Testing Gu…"],
      truncated: true,
    });
  });

  test("supports a narrower first line (e.g. beside a badge) and splits unbroken words cleanly", () => {
    expect(wrapLines("Notes for implementation", 10, 18, 2)).toEqual({
      lines: ["Notes for", "implementation"],
      truncated: false,
    });
    expect(wrapLines("abcdefghij", 6, 6, 2)).toEqual({
      lines: ["abcdef", "ghij"],
      truncated: false,
    });
    expect(wrapLines("日本語テキスト長い", 6, 6, 2)).toEqual({
      lines: ["日本語", "テキ…"],
      truncated: true,
    });
  });
});
