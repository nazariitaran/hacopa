import { expect, test } from "bun:test";
import { matchScore, queryTerms, rankMatches, termScore } from "../../src/core/match.ts";

const titles = (query: string, items: readonly string[]) =>
  rankMatches(query, items, (item) => [item]);

test("matches rank by prefix, word start, substring, then letters in order", () => {
  expect(titles("check", ["Chain deck", "Spellchecker", "Release check", "Checkout flow"])).toEqual(
    ["Checkout flow", "Release check", "Spellchecker", "Chain deck"],
  );
});

test("a word start counts after a space, a hyphen, an underscore, a slash, a dot or a colon", () => {
  const prefix = termScore("check", "check");
  const substring = termScore("acheck", "check");
  expect(prefix).toBeGreaterThan(substring);
  expect(substring).toBeGreaterThan(0);
  for (const text of ["a check", "a-check", "a_check", "a/check", "a.check", "a:check"]) {
    const wordStart = termScore(text, "check");
    expect(wordStart).toBeGreaterThan(substring);
    expect(wordStart).toBeLessThan(prefix);
  }
});

test("a word start later in the text beats a substring before it", () => {
  expect(termScore("spellcheck check", "check")).toBeGreaterThan(termScore("spellcheck", "check"));
  expect(termScore("spellcheck check", "check")).toBe(termScore("a check", "check"));
});

test("letters closer together rank higher", () => {
  expect(titles("rlc", ["release a long checklist", "release checklist"])).toEqual([
    "release checklist",
    "release a long checklist",
  ]);
  expect(termScore("abc", "abd")).toBe(0);
});

test("matching ignores case, letters outside ASCII included", () => {
  expect(titles("ÜBER", ["über alles", "nothing"])).toEqual(["über alles"]);
  expect(queryTerms("  Two   WORDS ")).toEqual(["two", "words"]);
});

test("every term must match one of the texts", () => {
  const items = [
    { title: "Auth service", tag: "backend" },
    { title: "Auth screen", tag: "frontend" },
  ];
  const texts = (item: (typeof items)[number]) => [item.title, item.tag];
  const found = (query: string) => rankMatches(query, items, texts).map((item) => item.title);
  expect(found("auth backend")).toEqual(["Auth service"]);
  expect(found("auth nobody")).toEqual([]);
});

test("a match in an earlier text outranks any match in a later one", () => {
  const items = [
    { title: "Quit", id: "app.refresh" },
    { title: "Prefreshed", id: "app.other" },
    { title: "Refresh", id: "app.again" },
  ];
  const ranked = rankMatches("refresh", items, (item) => [item.title, item.id]);
  expect(ranked.map((item) => item.title)).toEqual(["Refresh", "Prefreshed", "Quit"]);
  expect(matchScore(["q"], ["Quit", "app.quit"])).toBeGreaterThan(
    matchScore(["q"], ["Other", "quit"]) ?? Infinity,
  );
  expect(matchScore(["q"], ["Other", "nothing"])).toBeUndefined();
});

test("a match scores by the place of its text, whatever the number of texts", () => {
  const items = [
    { name: "Spellchecker", texts: ["Spellchecker", "one", "two", "three"] },
    { name: "Checkout", texts: ["Checkout"] },
    { name: "Other", texts: ["Other", "check"] },
  ];
  const ranked = rankMatches("check", items, (item) => item.texts);
  expect(ranked.map((item) => item.name)).toEqual(["Checkout", "Spellchecker", "Other"]);
  expect(matchScore(["check"], ["Checkout"])).toBe(matchScore(["check"], ["Checkout", "x", "y"]));
});

test("ties and an empty query keep the given order", () => {
  expect(titles("", ["b", "a", "c"])).toEqual(["b", "a", "c"]);
  expect(titles("o", ["one", "open", "other"])).toEqual(["one", "open", "other"]);
});
