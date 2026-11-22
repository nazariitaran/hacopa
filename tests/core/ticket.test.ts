import { expect, test } from "bun:test";
import { isEtag } from "../../src/core/ticket.ts";

test("an etag is 6 letters or digits", () => {
  for (const etag of ["aB3dE9", "000000", "ZZZZZZ"]) expect(isEtag(etag)).toBe(true);
  for (const bad of ["abc", "abcdefg", "ab-cd!", "abcdé1", "", "abcde\n"]) {
    expect(isEtag(bad)).toBe(false);
  }
});
