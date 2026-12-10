import { expect, test } from "bun:test";
import {
  createSearch,
  cutAround,
  LINE_CUT,
  PARAGRAPH_CUT,
  type SearchItem,
  type SearchOptions,
  searchTerms,
} from "../../src/core/search.ts";

const page = (id: number, title: string, body: string): SearchItem => ({
  kind: "page",
  id,
  title,
  body,
  meta: undefined,
});
const ticket = (id: number, title: string, body: string | null): SearchItem => ({
  kind: "ticket",
  id,
  title,
  body,
  meta: undefined,
});
const comment = (id: number, body: string): SearchItem => ({
  kind: "ticket-comment",
  id,
  body,
  meta: undefined,
});

function search(query: string, items: readonly SearchItem[], options: Partial<SearchOptions> = {}) {
  const run = createSearch(searchTerms(query), options);
  for (const item of items) run.add(item);
  return run.result();
}

const ids = (query: string, items: readonly SearchItem[]) =>
  search(query, items).matches.map((match) => `${match.kind} ${match.id}`);

test("the query's words are folded and kept once each", () => {
  expect(searchTerms("  Linux  SUPPORT linux\tПІДТРИМКА ")).toEqual([
    "linux",
    "support",
    "підтримка",
  ]);
});

test("case folds in every script and diacritics stay", () => {
  const items = [ticket(1, "Підтримка Linux", null), ticket(2, "ПІДТРИМКА macOS", null)];
  expect(ids("підтримка", items)).toEqual(["ticket 1", "ticket 2"]);
  const accents = [page(1, "Menu", "Café opening"), page(2, "Other", "cafe list")];
  expect(ids("cafe", accents)).toEqual(["page 2"]);
  expect(ids("CAFÉ", accents)).toEqual(["page 1"]);
});

test("a two-character term and a substring inside a word both match", () => {
  const items = [page(1, "Build", "Run CI on push"), page(2, "Ids", "the ticket's id field")];
  expect(ids("ci", items)).toEqual(["page 1"]);
  const inside = search("rollba", [page(3, "Widgets", "the scrollbar\nnothing")]);
  expect(inside.matches[0]?.hits).toEqual([{ line: 1, text: "the scrollbar", headings: [] }]);
});

test("body lines count from 1, a title hit has no line, and comments match their body only", () => {
  const result = search("linux", [
    ticket(7, "Linux builds", "first\n\nthird mentions linux\n"),
    comment(3, "no\nLinux here"),
  ]);
  expect(result.matches.map((match) => match.hits.map((hit) => hit.line))).toEqual([
    [null, 3],
    [2],
  ]);
  expect(result.matches[0]?.titleHit).toBe(true);
  expect(result.matches[1]?.title).toBeUndefined();
});

test("an item matches on any word, items holding every word first, with items per word", () => {
  const items = [
    page(1, "One", "linux\nlinux\nlinux"),
    page(2, "Two", "linux support"),
    page(3, "Three", "support only"),
    page(4, "Four", "nothing"),
  ];
  const result = search("linux support", items);
  expect(result.matches.map((match) => match.id)).toEqual([2, 1, 3]);
  expect(result.matches.map((match) => match.allTerms)).toEqual([true, false, false]);
  expect(result.termItems).toEqual([2, 2]);
  expect(result.items).toBe(3);
  expect(result.hits).toBe(5);
});

test("after every word, a hit in a title or heading comes first, then the hit count, then input order", () => {
  const items = [
    page(1, "Plain", "scroll\nscroll\nscroll"),
    page(2, "Plain too", "scroll"),
    page(3, "Scroll title", "other"),
    page(4, "Headed", "## Scrolling\nbody"),
    page(5, "Plain three", "scroll"),
  ];
  expect(ids("scroll", items)).toEqual(["page 3", "page 4", "page 1", "page 2", "page 5"]);
  const result = search("scroll", items);
  expect(result.matches.find((match) => match.id === 4)?.headingHit).toBe(true);
});

test("a hit carries the headings above it, and a # line in a fence is not a heading", () => {
  const body = [
    "# Install",
    "## Linux",
    "```sh",
    "# not a heading",
    "```",
    "### Packages ###",
    "apt install linux-tools",
    "~~~~",
    "## also code",
    "```",
    "~~~~",
    "## Windows",
    "linux subsystem",
  ].join("\n");
  const hits = search("linux", [page(1, "Guide", body)], { perItem: 10 }).matches[0]?.hits;
  expect(hits?.map((hit) => [hit.line, hit.headings])).toEqual([
    [2, ["Install"]],
    [7, ["Install", "Linux", "Packages"]],
    [13, ["Install", "Windows"]],
  ]);
  const fenced = search("heading", [page(2, "Fence", body)]).matches[0];
  expect(fenced?.headingHit).toBe(false);
  expect(fenced?.hits[0]?.headings).toEqual(["Install", "Linux"]);
  const sibling = search("windows", [page(3, "Sibling", body)]).matches[0];
  expect(sibling?.headingHit).toBe(true);
  expect(sibling?.hits[0]?.headings).toEqual(["Install"]);
});

test("a line opening with inline code in triple backticks does not open a fence", () => {
  const body = ["```x``` is inline code", "## Later", "a needle"].join("\n");
  const hit = search("needle", [page(1, "Inline", body)]).matches[0]?.hits[0];
  expect(hit?.headings).toEqual(["Later"]);
});

test("a long line is cut to 200 characters around its first match", () => {
  const line = `${"a".repeat(500)} needle ${"b".repeat(500)}`;
  const text = search("needle", [page(1, "Long", line)]).matches[0]?.hits[0]?.text ?? "";
  expect(text.startsWith("…")).toBe(true);
  expect(text.endsWith("…")).toBe(true);
  expect(text.length).toBe(LINE_CUT + 2);
  expect(text.indexOf("needle")).toBe(Math.floor(LINE_CUT / 3) + 1);
  const short = search("needle", [page(2, "Short", `needle ${"c".repeat(300)}`)]).matches[0];
  expect(short?.hits[0]?.text).toBe(`needle ${"c".repeat(LINE_CUT - 7)}…`);
});

test("a cut never splits a surrogate pair", () => {
  const text = cutAround("😀".repeat(20), 9, 7);
  expect(text.replaceAll("…", "")).toMatch(/^(😀)+$/u);
});

test("the paragraph is the blank-line block around a hit, cut to 600, only when asked", () => {
  const body = ["intro", "", "first line", "the linux line", "last line", "", "after"].join("\n");
  expect(search("linux", [page(1, "P", body)]).matches[0]?.hits[0]?.paragraph).toBeUndefined();
  const hit = search("linux", [page(1, "P", body)], { paragraphs: true }).matches[0]?.hits[0];
  expect(hit?.paragraph).toEqual({ from: 3, to: 5, text: "first line\nthe linux line\nlast line" });

  const long = [..."x".repeat(40)].map((_, index) => `line ${index} ${"w".repeat(40)}`);
  long[30] = "here is linux";
  const cut = search("linux", [page(2, "L", long.join("\n"))], { paragraphs: true }).matches[0];
  const paragraph = cut?.hits[0]?.paragraph;
  expect(paragraph?.from).toBe(1);
  expect(paragraph?.to).toBe(40);
  expect(paragraph?.text.length).toBe(PARAGRAPH_CUT + 2);
  expect(paragraph?.text).toContain("here is linux");
});

const many = () => [
  page(1, "A", "w\nw\nw\nw\nw"),
  page(2, "B", "w\nw\nw\nw"),
  ticket(3, "C", "w\nw"),
  comment(4, "w"),
];

test("3 hits per item and 20 in all by default, counting what was cut per kind", () => {
  const items = [
    ...many(),
    ...Array.from({ length: 10 }, (_, index) => comment(10 + index, "w\nw")),
  ];
  const result = search("w", items);
  expect(result.shownHits).toBe(20);
  expect(result.hits).toBe(5 + 4 + 2 + 1 + 20);
  expect(result.matches.map((match) => match.hits.length)).toEqual([3, 3, 2, 2, 2, 2, 2, 2, 2]);
  expect(result.byKind.page).toEqual({ items: 2, hits: 9, shownItems: 2, shownHits: 6 });
  expect(result.byKind.ticket).toEqual({ items: 1, hits: 2, shownItems: 1, shownHits: 2 });
  expect(result.byKind["ticket-comment"]).toEqual({
    items: 11,
    hits: 21,
    shownItems: 6,
    shownHits: 12,
  });
  expect(result.byKind["page-comment"]).toEqual({ items: 0, hits: 0, shownItems: 0, shownHits: 0 });
  expect(result.matches[0]?.hitCount).toBe(5);
  expect(result.next).toBe(20);
});

test("the caps can be raised and lowered", () => {
  const result = search("w", many(), { perItem: 1, limit: 2 });
  expect(result.matches.map((match) => [match.id, match.hits.length])).toEqual([
    [1, 1],
    [2, 1],
  ]);
  expect(result.next).toBe(2);
  expect(result.pastPerItem).toBe(8);
  expect(result.mostHits).toBe(5);
  const every = search("w", many(), { perItem: 10, limit: 100 });
  expect(every.shownHits).toBe(12);
  expect(every.pastPerItem).toBe(0);
});

test("the offset skips hits in result order after the per-item cap", () => {
  const first = search("w", many(), { limit: 4 });
  expect(first.matches.map((match) => match.hits.map((hit) => `${match.id}:${hit.line}`))).toEqual([
    ["1:1", "1:2", "1:3"],
    ["2:1"],
  ]);
  expect(first.next).toBe(4);
  const second = search("w", many(), { limit: 4, offset: 4 });
  expect(second.matches.map((match) => match.hits.map((hit) => `${match.id}:${hit.line}`))).toEqual(
    [
      ["2:2", "2:3"],
      ["3:1", "3:2"],
    ],
  );
  expect(second.offset).toBe(4);
  expect(second.next).toBe(8);
  const last = search("w", many(), { limit: 4, offset: 8 });
  expect(last.shownHits).toBe(1);
  expect(last.next).toBeNull();
  expect(last.byKind["ticket-comment"].shownHits).toBe(1);
  expect(last.byKind.page.shownHits).toBe(0);
});

test("an offset past the end shows nothing and keeps the totals", () => {
  const result = search("w", many(), { offset: 50 });
  expect(result.matches).toEqual([]);
  expect(result.shownHits).toBe(0);
  expect(result.next).toBeNull();
  expect(result.items).toBe(4);
  expect(result.hits).toBe(12);
});

test("no match gives empty results, and meta passes through untouched", () => {
  expect(search("absent", many()).matches).toEqual([]);
  const run = createSearch<{ status: string }>(["linux"]);
  run.add({ kind: "ticket", id: 1, title: "Linux", body: null, meta: { status: "Done" } });
  expect(run.result().matches[0]?.meta).toEqual({ status: "Done" });
});

test("the cut finds the match where folding changes a character's length", () => {
  const line = `${"İ".repeat(300)} needle ${"b".repeat(300)}`;
  const text = search("needle", [page(1, "Dotted", line)]).matches[0]?.hits[0]?.text ?? "";
  expect(text.indexOf("needle")).toBe(Math.floor(LINE_CUT / 3) + 1);
});
