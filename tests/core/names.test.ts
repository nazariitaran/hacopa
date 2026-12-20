import { expect, test } from "bun:test";
import { tagSet } from "../../src/core/entities/ticket.ts";
import { compareNames, foldName, sameName } from "../../src/core/names.ts";

test("names are compared ignoring case, letters outside ASCII included", () => {
  expect(sameName("Über", "über")).toBe(true);
  expect(sameName("Élodie", "ÉLODIE")).toBe(true);
  expect(sameName("uber", "über")).toBe(false);
  expect(foldName("ÜBER")).toBe("über");
});

test("names sort by their folded form", () => {
  expect(["zebra", "Über", "apple", "Éclair", "Apple2"].sort(compareNames)).toEqual([
    "apple",
    "Apple2",
    "zebra",
    "Éclair",
    "Über",
  ]);
});

test("a tag set keeps one of Über and über", () => {
  expect(tagSet(["Über", "über", "ÜBER"])).toEqual(["Über"]);
});
