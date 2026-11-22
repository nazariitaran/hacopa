import { describe, expect, test } from "bun:test";
import { sanitize } from "../../src/core/sanitize.ts";

const ESC = "\x1b";
const BEL = "\x07";
const ST = `${ESC}\\`;

describe("escape sequences", () => {
  const cases: [string, string, string][] = [
    ["a colour sequence", `${ESC}[1;31mred${ESC}[0m text`, "red text"],
    ["a 256-colour sequence", `${ESC}[38;5;208morange${ESC}[m`, "orange"],
    ["a cursor move", `a${ESC}[10;20Hb${ESC}[2Ac`, "abc"],
    ["a private mode switch", `${ESC}[?1049hscreen${ESC}[?25l`, "screen"],
    ["an OSC 52 clipboard write", `x${ESC}]52;c;cm0gLXJmIH4=${BEL}y`, "xy"],
    ["an OSC 52 clipboard write ended by ST", `x${ESC}]52;c;cm0gLXJmIH4=${ST}y`, "xy"],
    ["an OSC 8 link", `${ESC}]8;;https://example.com${ST}link${ESC}]8;;${ST}`, "link"],
    ["a title change", `${ESC}]0;pwned${BEL}after`, "after"],
    ["a title change ended by the 8-bit ST", `${ESC}]2;pwned\x9cafter`, "after"],
    ["a DCS string", `a${ESC}Pq#0;2;0;0;0#1;2;100;100;0${ST}b`, "ab"],
    ["an APC string", `a${ESC}_Gf=100;AAAA${ST}b`, "ab"],
    ["a PM string", `a${ESC}^private${ST}b`, "ab"],
    ["an SOS string", `a${ESC}Xstart of string${ST}b`, "ab"],
    ["a lone ESC", `a${ESC}`, "a"],
    ["a lone ESC before a control", `a${ESC}\nb`, "a\nb"],
    ["ESC ESC", `a${ESC}${ESC}[31mb`, "ab"],
    ["BEL", `ding${BEL}dong`, "dingdong"],
    ["an 8-bit CSI", "a\x9b31mred\x9b0m", "ared"],
    ["an 8-bit OSC", "a\x9d0;title\x07b", "ab"],
    ["an 8-bit DCS", "a\x90qdata\x9cb", "ab"],
    ["an 8-bit APC, PM and SOS", "a\x9fx\x9cb\x9ey\x9cc\x98z\x9cd", "abcd"],
    ["a reset", `${ESC}cclear`, "clear"],
    ["a cursor save and restore", `${ESC}7a${ESC}8`, "a"],
    ["a character set switch", `${ESC}(Bascii${ESC})0`, "ascii"],
    ["an unterminated OSC", `before${ESC}]0;title and the rest`, "before"],
    ["an unterminated DCS", `before${ESC}Pdata`, "before"],
    ["an unterminated CSI", `before${ESC}[12;`, "before"],
  ];
  for (const [name, input, expected] of cases) {
    test(name, () => {
      expect(sanitize(input)).toBe(expected);
    });
  }
});

describe("control characters", () => {
  test("newline and tab stay", () => {
    expect(sanitize("a\tb\nc")).toBe("a\tb\nc");
  });

  test("CR, backspace, NUL, DEL and C1 controls go", () => {
    expect(sanitize("a\rb\bc\0d\x7fe\x85f\x8dg")).toBe("abcdefg");
  });
});

describe("plain text", () => {
  test("CJK, emoji and combining marks pass through", () => {
    const text = "漢字かな 한국어 👩‍👩‍👧 🇺🇦 é ñ ẹ̄ 𝔘𝔫𝔦";
    expect(sanitize(text)).toBe(text);
  });

  test("the empty string stays empty", () => {
    expect(sanitize("")).toBe("");
  });
});

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomCodePoint(random: () => number): number {
  const pick = random();
  const range = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
  if (pick < 0.15) return 0x1b;
  if (pick < 0.35) return range(0x00, 0x1f);
  if (pick < 0.45) return range(0x7f, 0x9f);
  if (pick < 0.65) return range(0x20, 0x7e);
  if (pick < 0.75) return range(0x10000, 0x10ffff);
  let point = range(0xa0, 0xffff);
  // A lone surrogate is not a code point.
  while (point >= 0xd800 && point <= 0xdfff) point = range(0xa0, 0xffff);
  return point;
}

function randomString(random: () => number, maxLength: number): string {
  const length = Math.floor(random() * (maxLength + 1));
  const points: number[] = [];
  for (let i = 0; i < length; i++) points.push(randomCodePoint(random));
  return String.fromCodePoint(...points);
}

function isForbidden(char: string): boolean {
  const c = char.codePointAt(0) ?? 0;
  return c <= 0x08 || (c >= 0x0b && c <= 0x1f) || (c >= 0x7f && c <= 0x9f);
}

function hasForbidden(text: string): boolean {
  return [...text].some(isForbidden);
}

describe("properties", () => {
  test("no control character except newline and tab survives in 10,000 random strings", () => {
    const random = mulberry32(0x5eed);
    for (let run = 0; run < 10_000; run++) {
      const input = randomString(random, 64);
      const output = sanitize(input);
      if (hasForbidden(output)) {
        throw new Error(`run ${run}: ${JSON.stringify(input)} gave ${JSON.stringify(output)}`);
      }
    }
  });

  test("a string with no control characters is returned as is", () => {
    const random = mulberry32(0xc1ea);
    for (let run = 0; run < 2_000; run++) {
      const input = [...randomString(random, 64)].filter((char) => !isForbidden(char)).join("");
      expect(sanitize(input)).toBe(input);
    }
  });
});

describe("hostile input", () => {
  const megabyte = 1024 * 1024;

  function timed(input: string): number {
    const start = performance.now();
    sanitize(input);
    return performance.now() - start;
  }

  test("1 MB of repeated CSI introducers finishes within 1 s", () => {
    const input = `${ESC}[`.repeat(megabyte / 2);
    expect(sanitize(input)).toBe("");
    expect(timed(input)).toBeLessThan(1000);
  });

  test("1 MB of OSC introducers with no terminator finishes within 1 s", () => {
    const input = `${ESC}]`.repeat(megabyte / 2);
    expect(sanitize(input)).toBe("");
    expect(timed(input)).toBeLessThan(1000);
  });

  test("1 MB of lone ESC before controls finishes within 1 s", () => {
    const input = `${ESC}\x01`.repeat(megabyte / 2);
    expect(sanitize(input)).toBe("");
    expect(timed(input)).toBeLessThan(1000);
  });
});
