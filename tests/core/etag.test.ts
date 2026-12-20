import { describe, expect, test } from "bun:test";
import { isEtag, newEtag, type RandomBytes } from "../../src/core/etag.ts";

test("an etag is 6 letters or digits", () => {
  for (const etag of ["aB3dE9", "000000", "ZZZZZZ"]) expect(isEtag(etag)).toBe(true);
  for (const bad of ["abc", "abcdefg", "ab-cd!", "abcdé1", "", "abcde\n"]) {
    expect(isEtag(bad)).toBe(false);
  }
});

/** Hands out bytes from a deterministic byte stream regardless of chunk size requested. */
function byteStream(values: readonly number[]): RandomBytes {
  let cursor = 0;
  return (length) => {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      const value = values[cursor++];
      if (value === undefined) throw new Error("ran out of test bytes");
      out[i] = value;
    }
    return out;
  };
}

describe("a new etag", () => {
  test("can be any letter or digit", () => {
    const random = byteStream(Array.from({ length: 66 }, (_, i) => i));
    const chars = new Set<string>();
    for (let n = 0; n < 11; n++) {
      const etag = newEtag(undefined, random);
      expect(isEtag(etag)).toBe(true);
      for (const char of etag) chars.add(char);
    }
    expect(chars.size).toBe(62);
  });

  test("skips a byte that would make some characters likelier than others", () => {
    const plain = newEtag(undefined, byteStream([0, 1, 2, 3, 4, 5]));
    const skipped = newEtag(undefined, byteStream([255, 0, 1, 2, 3, 4, 5, 0, 0, 0, 0, 0]));
    expect(skipped).toBe(plain);
  });

  test("is never the previous etag, even if the first draw collides", () => {
    const seed = Array.from({ length: 24 }, (_, i) => i);
    const first = newEtag(undefined, byteStream(seed));
    expect(isEtag(first)).toBe(true);
    // Repeat the same byte sequence so the first candidate matches `first`, then supply different bytes.
    const next = newEtag(
      first,
      byteStream([...seed.slice(0, 6), ...seed.map((b) => (b + 17) % 62)]),
    );
    expect(isEtag(next)).toBe(true);
    expect(next).not.toBe(first);
  });
});
