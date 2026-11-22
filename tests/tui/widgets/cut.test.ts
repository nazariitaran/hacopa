import { describe, expect, test } from "bun:test";
import { cut, fit, fitTitle, oneLine } from "../../../src/tui/widgets/cut.ts";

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
