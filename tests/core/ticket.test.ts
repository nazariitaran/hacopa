import { describe, expect, test } from "bun:test";
import { isEtag, newEtag, type RandomBytes } from "../../src/core/ticket.ts";

test("an etag is 6 letters or digits", () => {
  for (const etag of ["aB3dE9", "000000", "ZZZZZZ"]) expect(isEtag(etag)).toBe(true);
  for (const bad of ["abc", "abcdefg", "ab-cd!", "abcdé1", "", "abcde\n"]) {
    expect(isEtag(bad)).toBe(false);
  }
});

/** Hands out the given byte batches in turn. */
function bytesFrom(...batches: number[][]): RandomBytes {
  let next = 0;
  return (length) => {
    const batch = batches[next++];
    if (batch === undefined || batch.length !== length) throw new Error("ran out of test bytes");
    return Uint8Array.from(batch);
  };
}

describe("a new etag", () => {
  test("is 6 letters or digits", () => {
    for (let n = 0; n < 1000; n++) expect(isEtag(newEtag())).toBe(true);
  });

  test("maps each byte to one character of the alphabet", () => {
    expect(newEtag(undefined, bytesFrom([0, 25, 26, 51, 52, 61]))).toBe("AZaz09");
    expect(newEtag(undefined, bytesFrom([62, 123, 185, 186, 247, 0]))).toBe("A99A9A");
  });

  test("skips the bytes that would favour some characters", () => {
    const random = bytesFrom([248, 255, 0, 1, 2, 3], [4, 5, 250, 251, 252, 253]);
    expect(newEtag(undefined, random)).toBe("ABCDEF");
  });

  test("is never the previous etag", () => {
    const random = bytesFrom([0, 1, 2, 3, 4, 5], [5, 4, 3, 2, 1, 0]);
    expect(newEtag("ABCDEF", random)).toBe("FEDCBA");
  });
});
