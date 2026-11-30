import { describe, expect, test } from "bun:test";
import type { PageThreadAnchor } from "../../../src/core/comment.ts";
import {
  CARET_HIGHLIGHT,
  columnToIndex,
  createAnchor,
  createAnchors,
  indexToColumn,
  matchQuote,
  reanchorThreads,
  resolveAnchor,
  resolveThread,
  resolveThreads,
  SELECTION_HIGHLIGHT,
  splitTokens,
} from "../../../src/core/markdown/anchors.ts";
import { type Inline, parsePage, segmentsOf } from "../../../src/core/markdown/segments.ts";

const pageSegments = (source: string) => segmentsOf(parsePage(source));

const thread = (id: number, anchors: PageThreadAnchor[]) => ({ id, anchors });

describe("segments", () => {
  test("every block type, including items, tasks, cells, html, and containers", () => {
    const segments = pageSegments(
      [
        "# Title *now*",
        "",
        "Some **bold** and [a link](http://x.y) text.",
        "",
        "- first `code`",
        "- [x] done task",
        "",
        "3. numbered",
        "",
        "> quoted *words*",
        "",
        "```ts",
        "const a = 1",
        "",
        "return a",
        "```",
        "",
        "| h1 | h2 |",
        "| --- | --- |",
        "| c1 | c2 |",
        "",
        "<div>raw</div>",
        "",
        "::: details More",
        "Inside expander.",
        ":::",
      ].join("\n"),
    );
    expect(segments.map((s) => [s.kind, s.text])).toEqual([
      ["heading", "Title now"],
      ["paragraph", "Some bold and a link text."],
      ["item", "first code"],
      ["task", "done task"],
      ["item", "numbered"],
      ["quote", "quoted words"],
      ["code", "const a = 1"],
      ["code", "return a"],
      ["cell", "h1"],
      ["cell", "h2"],
      ["cell", "c1"],
      ["cell", "c2"],
      ["html", "<div>raw</div>"],
      ["paragraph", "Inside expander."],
    ]);
  });

  test("empty segments are skipped and empty page yields no segments", () => {
    const segments = pageSegments("```\n\nx\n\n```");
    expect(segments.map((s) => [s.key, s.text])).toEqual([["0:0:1", "x"]]);
    expect(pageSegments("")).toEqual([]);
  });
});

describe("display columns", () => {
  test("ascii maps one to one and is clamped", () => {
    expect(columnToIndex("hello", 0)).toBe(0);
    expect(columnToIndex("hello", 3)).toBe(3);
    expect(columnToIndex("hello", 99)).toBe(5);
    expect(columnToIndex("hello", -4)).toBe(0);
    expect(columnToIndex("", 3)).toBe(0);
  });

  test("CJK characters count two columns", () => {
    const text = "a世界b";
    expect(columnToIndex(text, 1)).toBe(1);
    expect(columnToIndex(text, 3)).toBe(2);
    expect(columnToIndex(text, 5)).toBe(3);
    expect(columnToIndex(text, 6)).toBe(4);
    expect(indexToColumn(text, 2)).toBe(3);
    expect(indexToColumn(text, 4)).toBe(6);
  });

  test("a column inside a wide character snaps to its start or end", () => {
    expect(columnToIndex("世界", 1)).toBe(0);
    expect(columnToIndex("世界", 1, "ceil")).toBe(1);
    expect(columnToIndex("世界", 2, "ceil")).toBe(1);
    expect(columnToIndex("世界", 3, "ceil")).toBe(2);
  });

  test("emoji and combining sequences are never split", () => {
    const text = "x👍🏽y";
    expect(text.length).toBeGreaterThan(4);
    const wide = indexToColumn(text, text.length - 1);
    expect(wide).toBe(3);
    expect(columnToIndex(text, 1)).toBe(1);
    expect(columnToIndex(text, 2)).toBe(1);
    expect(columnToIndex(text, 2, "ceil")).toBe(text.length - 1);
    expect(columnToIndex(text, 3)).toBe(text.length - 1);

    const accent = "e\u0301z";
    expect(columnToIndex(accent, 1)).toBe(2);
    expect(columnToIndex("🇺🇦!", 1)).toBe(0);
  });

  test("hard breaks count one display column to match OpenTUI lineInfo", () => {
    const text = "ab\ncd";
    expect(indexToColumn(text, 2)).toBe(2);
    expect(indexToColumn(text, 3)).toBe(3);
    expect(indexToColumn(text, 5)).toBe(5);
    expect(columnToIndex(text, 2)).toBe(2);
    expect(columnToIndex(text, 3)).toBe(3);
    expect(columnToIndex(text, 4)).toBe(4);
  });
});

describe("creating anchors", () => {
  const segments = pageSegments(
    "# Head\n\nThe quick brown fox jumps over the lazy dog, again and again and again.",
  );

  test("clips prefix and suffix at the segment edges", () => {
    const first = createAnchor(segments, 0, 0, 4);
    expect(first).toEqual({
      segmentKey: "0:0:0",
      start: 0,
      end: 4,
      quote: "Head",
      prefix: "",
      suffix: "",
      detached: false,
    });

    const mid = createAnchor(segments, 1, 4, 9);
    expect(mid?.quote).toBe("quick");
    expect(mid?.prefix).toBe("The ");
    expect(mid?.suffix).toBe(" brown fox jumps over the lazy d");
    expect(mid?.suffix.length).toBe(32);

    const text = segments[1]?.text ?? "";
    const end = createAnchor(segments, 1, text.length - 6, text.length);
    expect(end?.suffix).toBe("");
    expect(end?.prefix.length).toBe(32);
  });

  test("reversed indices are normalised and out-of-range ones clamped", () => {
    expect(createAnchor(segments, 0, 4, 0)?.quote).toBe("Head");
    expect(createAnchor(segments, 0, 2, 99)?.quote).toBe("ad");
  });

  test("empty, whitespace-only and unknown selections are rejected", () => {
    expect(createAnchor(segments, 1, 3, 3)).toBeUndefined();
    expect(createAnchor(segments, 1, 3, 4)).toBeUndefined();
    expect(createAnchor(segments, 7, 0, 2)).toBeUndefined();
    expect(createAnchors(segments, { segment: 1, index: 3 }, { segment: 1, index: 4 })).toEqual([]);
  });

  test("context never starts or ends inside a surrogate pair", () => {
    const text = `${"😀".repeat(20)}z target z${"😀".repeat(20)}`;
    const emoji = pageSegments(text);
    const start = text.indexOf("target");
    const anchor = createAnchor(emoji, 0, start, start + 6);
    expect(anchor?.quote).toBe("target");
    expect(anchor?.prefix.isWellFormed()).toBe(true);
    expect(anchor?.suffix.isWellFormed()).toBe(true);
    expect(anchor?.prefix.endsWith("😀z ")).toBe(true);
    expect(anchor?.suffix.startsWith(" z😀")).toBe(true);
  });

  test("a selection over several segments yields one anchor per segment", () => {
    const many = pageSegments("# Title\n\nFirst para.\n\n- one\n- two\n\nLast para.");
    const anchors = createAnchors(many, { segment: 1, index: 6 }, { segment: 4, index: 4 });
    expect(anchors.map((a) => [a.segmentKey, a.start, a.end, a.quote])).toEqual([
      [many[1]?.key ?? "", 6, 11, "para."],
      [many[2]?.key ?? "", 0, 3, "one"],
      [many[3]?.key ?? "", 0, 3, "two"],
      [many[4]?.key ?? "", 0, 4, "Last"],
    ]);
    const reversed = createAnchors(many, { segment: 4, index: 4 }, { segment: 1, index: 6 });
    expect(reversed).toEqual(anchors);
  });

  test("out-of-range selection points are clamped without iterating past the page", () => {
    const anchors = createAnchors(
      segments,
      { segment: -1_000_000, index: 0 },
      { segment: 1_000_000, index: 10 },
    );
    expect(anchors.map((a) => a.segmentKey)).toEqual(segments.map((s) => s.key));
  });
});

describe("resolving and re-anchoring", () => {
  test("the hint wins while the quote is still there", () => {
    const segments = pageSegments("one two\n\ntwo again");
    const anchor: PageThreadAnchor = {
      segmentKey: segments[1]?.key ?? "",
      start: 0,
      end: 3,
      quote: "two",
      prefix: "",
      suffix: " again",
      detached: false,
    };
    expect(resolveAnchor(segments, anchor)).toEqual({
      segment: 1,
      segmentKey: segments[1]?.key ?? "",
      start: 0,
      end: 3,
    });
  });

  test("a moved text is found by search", () => {
    const before = pageSegments("# A\n\nintro\n\nThe plan is to ship on Friday.\n\nbye");
    const at = (before[2]?.text ?? "").indexOf("ship");
    const anchor = createAnchor(before, 2, at, at + 15);
    expect(anchor?.quote).toBe("ship on Friday.");

    const after = pageSegments(
      "# A\n\nbye\n\n> intro\n\n- other\n\nThe plan is to ship on Friday.",
    );
    const found = anchor ? resolveAnchor(after, anchor) : undefined;
    expect(found).toBeDefined();
    expect(after[found?.segment ?? -1]?.text.slice(found?.start, found?.end)).toBe(
      "ship on Friday.",
    );
    expect(found?.segment).toBe(4);
  });

  test("a moved text keeps resolving when it shifts inside the segment", () => {
    const before = pageSegments("Hello brave new world");
    const anchor = createAnchor(before, 0, 6, 11);
    const after = pageSegments("Oh, so very hello brave new world");
    expect(anchor ? resolveAnchor(after, anchor) : undefined).toEqual({
      segment: 0,
      segmentKey: "0:0:0",
      start: 18,
      end: 23,
    });
  });

  test("a repeated phrase is told apart by prefix and suffix", () => {
    const before = pageSegments(
      "Alpha: use the cache.\n\nBeta: use the cache.\n\nGamma: use the cache.",
    );
    const anchor = createAnchor(before, 1, 6, 9);
    expect(anchor?.quote).toBe("use");
    const after = pageSegments(
      "Gamma: use the cache.\n\nZed.\n\nBeta: use the cache.\n\nAlpha: use the cache.",
    );
    const found = anchor ? resolveAnchor(after, anchor) : undefined;
    expect(after[found?.segment ?? -1]?.text).toBe("Beta: use the cache.");
  });

  test("with no context left, the nearest occurrence to the hint wins", () => {
    const segments = pageSegments("same\n\nother\n\nother\n\nother\n\nsame\n\nother\n\nsame");
    const anchor: PageThreadAnchor = {
      segmentKey: segments[2]?.key ?? "",
      start: 0,
      end: 4,
      quote: "same",
      prefix: "xx",
      suffix: "yy",
      detached: false,
    };
    const found = resolveAnchor(segments, anchor);
    expect(found?.segment).toBe(0);
    const near = resolveAnchor(segments, { ...anchor, segmentKey: segments[3]?.key ?? "" });
    expect(near?.segment).toBe(4);
  });

  test("a quote that is gone does not resolve", () => {
    const segments = pageSegments("nothing to see");
    expect(
      resolveAnchor(segments, {
        segmentKey: "0:0:0",
        start: 0,
        end: 7,
        quote: "missing",
        prefix: "",
        suffix: "",
        detached: false,
      }),
    ).toBeUndefined();
  });

  test("a thread is detached when no anchor resolves and partial when some do", () => {
    const segments = pageSegments("alpha beta\n\ngamma");
    const a: PageThreadAnchor = {
      segmentKey: segments[0]?.key ?? "",
      start: 0,
      end: 5,
      quote: "alpha",
      prefix: "",
      suffix: " beta",
      detached: false,
    };
    const gone: PageThreadAnchor = {
      segmentKey: segments[1]?.key ?? "",
      start: 0,
      end: 5,
      quote: "delta",
      prefix: "",
      suffix: "",
      detached: false,
    };
    const c: PageThreadAnchor = {
      segmentKey: segments[1]?.key ?? "",
      start: 0,
      end: 5,
      quote: "gamma",
      prefix: "",
      suffix: "",
      detached: false,
    };

    expect(resolveThread(segments, thread(1, [gone]))).toEqual({
      threadId: 1,
      ranges: [],
      detached: true,
    });

    const partial = resolveThread(segments, thread(2, [a, gone, c]));
    expect(partial.detached).toBe(false);
    expect(partial.ranges).toEqual([
      { anchor: 0, segment: 0, segmentKey: segments[0]?.key ?? "", start: 0, end: 5 },
      { anchor: 2, segment: 1, segmentKey: segments[1]?.key ?? "", start: 0, end: 5 },
    ]);
  });

  test("re-anchoring moves shifted anchors, marks missing detached, stays unchanged on repeat, and re-attaches when text returns", () => {
    const before = pageSegments("intro\n\nkeep this phrase here\n\nlost words");
    const kept = createAnchor(before, 1, 0, 16);
    const lost = createAnchor(before, 2, 0, 4);
    if (!kept || !lost) throw new Error("expected anchors");
    const original = [thread(1, [kept, lost])];

    const after = pageSegments("new first\n\nintro\n\nplease keep this phrase there");
    const result = reanchorThreads(after, original);
    expect(result.changed).toBe(true);
    const [a, b] = result.threads[0]?.anchors ?? [];
    expect(a).toEqual({
      segmentKey: after[2]?.key ?? "",
      start: 7,
      end: 23,
      quote: "keep this phrase",
      prefix: "please ",
      suffix: " there",
      detached: false,
    });
    expect(b).toEqual({ ...lost, detached: true });

    // A second pass with the same page reports nothing changed and keeps references.
    const again = reanchorThreads(after, result.threads);
    expect(again.changed).toBe(false);
    expect(again.threads[0]).toBe(result.threads[0]);

    // When the deleted text returns, the detached anchor re-attaches.
    const restored = pageSegments(
      "new first\n\nintro\n\nplease keep this phrase there\n\nlost words",
    );
    const reattached = reanchorThreads(restored, result.threads);
    expect(reattached.changed).toBe(true);
    expect(reattached.threads[0]?.anchors[1]?.detached).toBe(false);
    expect(reattached.threads[0]?.anchors[1]?.segmentKey).toBe(restored[3]?.key);
  });

  test("a negative hint start falls back to search rather than matching at 0", () => {
    const segments = pageSegments("alpha beta alpha");
    const anchor: PageThreadAnchor = {
      segmentKey: segments[0]?.key ?? "",
      start: -5,
      end: 0,
      quote: "alpha",
      prefix: "beta ",
      suffix: "",
      detached: false,
    };
    expect(resolveAnchor(segments, anchor)).toEqual({
      segment: 0,
      segmentKey: segments[0]?.key ?? "",
      start: 11,
      end: 16,
    });
  });

  test("resolveThreads resolves every thread and reanchorThreads refreshes context-only edits", () => {
    const before = pageSegments("old prefix target old suffix");
    const anchor = createAnchor(before, 0, 11, 17);
    if (!anchor) throw new Error("expected anchor");
    const list = [thread(1, [anchor])];

    expect(resolveThreads(before, list)).toEqual([
      {
        threadId: 1,
        detached: false,
        ranges: [{ anchor: 0, segment: 0, segmentKey: "0:0:0", start: 11, end: 17 }],
      },
    ]);

    // Same offset (11..17), but surrounding context changed.
    const after = pageSegments("new prefix target new suffix");
    const refreshed = reanchorThreads(after, list);
    expect(refreshed.changed).toBe(true);
    expect(refreshed.threads[0]?.anchors[0]).toEqual({
      segmentKey: "0:0:0",
      start: 11,
      end: 17,
      quote: "target",
      prefix: "new prefix ",
      suffix: " new suffix",
      detached: false,
    });
  });
});

describe("quote matching", () => {
  const segments = pageSegments(
    [
      "# Setup Guide",
      "",
      "Run **bun install** and check `bun.lock`.",
      "",
      "See [the docs](https://example.com) and [[Overview|the overview]].",
      "",
      "Use cache here.",
      "",
      "Use cache again.",
      "",
      "Line one  ",
      "Line two",
    ].join("\n"),
  );

  test("matches a unique quote against drawn text", () => {
    const result = matchQuote(segments, "bun install");
    expect(result.kind).toBe("matched");
    if (result.kind !== "matched") return;
    expect(result.occurrence.occurrence).toBe(1);
    expect(result.occurrence.anchor.quote).toBe("bun install");
    expect(result.occurrence.anchor.prefix).toBe("Run ");
    expect(result.occurrence.anchor.suffix).toBe(" and check bun.lock.");
    expect(result.occurrence.anchor.detached).toBe(false);
  });

  test("returns a drawn-form hint when a missing quote contains markdown markers", () => {
    const bold = matchQuote(segments, "**bun install**");
    expect(bold).toEqual({ kind: "not-found", hint: "bun install" });

    const code = matchQuote(segments, "`bun.lock`");
    expect(code).toEqual({ kind: "not-found", hint: "bun.lock" });

    const link = matchQuote(segments, "[the docs](https://example.com)");
    expect(link).toEqual({ kind: "not-found", hint: "the docs" });

    const wiki = matchQuote(segments, "[[Overview|the overview]]");
    expect(wiki).toEqual({ kind: "not-found", hint: "the overview" });

    const heading = matchQuote(segments, "# Setup Guide");
    expect(heading).toEqual({ kind: "not-found", hint: "Setup Guide" });
  });

  test("returns not-found without a hint when neither raw nor drawn text exists", () => {
    expect(matchQuote(segments, "not on this page")).toEqual({ kind: "not-found" });
    expect(matchQuote(segments, "**not on this page**")).toEqual({ kind: "not-found" });
  });

  test("rejects empty or whitespace-only quotes", () => {
    expect(matchQuote(segments, "")).toEqual({ kind: "empty" });
    expect(matchQuote(segments, "   \n\t ")).toEqual({ kind: "empty" });
  });

  test("refuses quotes spanning two blocks, but not single-segment quotes with extra spaces", () => {
    expect(matchQuote(segments, "Use cache here.\n\nUse cache again.")).toEqual({
      kind: "cross-block",
    });
    expect(matchQuote(segments, "Use cache here.\nUse cache again.")).toEqual({
      kind: "cross-block",
    });
    expect(matchQuote(segments, "here. Use cache")).toEqual({ kind: "cross-block" });

    const three = pageSegments("First\n\nSecond\n\nThird");
    const trailing = matchQuote(three, "Second ");
    expect(trailing.kind).toBe("not-found");
    const leading = matchQuote(three, " Second");
    expect(leading.kind).toBe("not-found");
  });

  test("matches a hard break inside a single paragraph", () => {
    const result = matchQuote(segments, "Line one\nLine two");
    expect(result.kind).toBe("matched");
    if (result.kind !== "matched") return;
    expect(result.occurrence.anchor.quote).toBe("Line one\nLine two");
  });

  test("returns numbered occurrences when repeated and picks one with --occurrence", () => {
    const ambiguous = matchQuote(segments, "Use cache");
    expect(ambiguous.kind).toBe("ambiguous");
    if (ambiguous.kind !== "ambiguous") return;
    expect(ambiguous.occurrences.map((o) => [o.occurrence, o.anchor.suffix])).toEqual([
      [1, " here."],
      [2, " again."],
    ]);

    const second = matchQuote(segments, "Use cache", 2);
    expect(second.kind).toBe("matched");
    if (second.kind !== "matched") return;
    expect(second.occurrence.occurrence).toBe(2);
    expect(second.occurrence.anchor.suffix).toBe(" again.");

    const outOfRange = matchQuote(segments, "Use cache", 3);
    expect(outOfRange.kind).toBe("bad-occurrence");
    if (outOfRange.kind !== "bad-occurrence") return;
    expect(outOfRange.count).toBe(2);

    expect(matchQuote(segments, "Use cache", 0).kind).toBe("bad-occurrence");
  });
});

describe("splitting tokens", () => {
  const plain = [{ text: "hello world" }];
  const summary = (pieces: ReturnType<typeof splitTokens>) =>
    pieces.map((p) => [p.token.text, ...p.threads]);

  test("no ranges leaves the tokens whole and unmarked", () => {
    const tokens = pageSegments("a **b** c")[0]?.tokens ?? [];
    expect(splitTokens(tokens, [])).toEqual(
      tokens.map((token, source) => ({ token, threads: [], source })),
    );
  });

  test("a range inside one token splits it in three", () => {
    expect(summary(splitTokens(plain, [{ start: 2, end: 5, thread: 1 }]))).toEqual([
      ["he"],
      ["llo", 1],
      [" world"],
    ]);
  });

  test("overlapping ranges list every covering id, including caret and selection", () => {
    const pieces = splitTokens(plain, [
      { start: 0, end: 7, thread: 1 },
      { start: 4, end: 11, thread: 2 },
      { start: 5, end: 6, thread: CARET_HIGHLIGHT },
      { start: 6, end: 8, thread: SELECTION_HIGHLIGHT },
    ]);
    expect(summary(pieces)).toEqual([
      ["hell", 1],
      ["o", 1, 2],
      [" ", 1, 2, CARET_HIGHLIGHT],
      ["w", 1, 2, SELECTION_HIGHLIGHT],
      ["o", 2, SELECTION_HIGHLIGHT],
      ["rld", 2],
    ]);
  });

  test("a range crossing token boundaries keeps each token's style and link metadata", () => {
    const tokens = pageSegments("one **two** [three](http://x.y) [[#42|four]]")[0]?.tokens ?? [];
    const pieces = splitTokens(tokens, [{ start: 5, end: 11, thread: 9 }]);
    expect(
      pieces.map((p) => [
        Boolean(p.token.bold),
        p.token.href ?? null,
        p.token.ticket ?? null,
        p.token.text,
        p.threads.length,
      ]),
    ).toEqual([
      [false, null, null, "one ", 0],
      [true, null, null, "t", 0],
      [true, null, null, "wo", 1],
      [false, null, null, " ", 1],
      [false, "http://x.y", null, "thr", 1],
      [false, "http://x.y", null, "ee", 0],
      [false, null, null, " ", 0],
      [false, null, 42, "four", 0],
    ]);
    expect(pieces.map((p) => p.token.text).join("")).toBe("one two three four");
  });

  test("touching ranges of one thread do not fragment a token", () => {
    const pieces = splitTokens(plain, [
      { start: 0, end: 3, thread: 1 },
      { start: 3, end: 6, thread: 1 },
    ]);
    expect(summary(pieces)).toEqual([["hello ", 1], ["world"]]);
  });

  test("empty and out-of-range ranges are harmless, and raw code tokens work", () => {
    expect(
      summary(
        splitTokens(plain, [
          { start: 4, end: 4, thread: 1 },
          { start: 50, end: 60, thread: 2 },
        ]),
      ),
    ).toEqual([["hello world"]]);
    const raw = pageSegments("```\nconst x = 1\n```")[0];
    expect(summary(splitTokens(raw?.tokens ?? [], [{ start: 6, end: 7, thread: 3 }]))).toEqual([
      ["const "],
      ["x", 3],
      [" = 1"],
    ]);
  });

  test("preserves every Inline metadata field across split pieces", () => {
    const rich: Inline[] = [
      { text: "ital", italic: true, strike: true, code: true },
      { text: "lnk", href: "https://x.y", title: "Tip" },
      { text: "pic", image: "a.png" },
      { text: "wiki", page: "Home", label: true, lineOffset: 2 },
    ];
    const pieces = splitTokens(rich, [{ start: 2, end: 12, thread: 5 }]);
    const p0 = pieces.filter((p) => p.source === 0);
    const p1 = pieces.filter((p) => p.source === 1);
    const p2 = pieces.filter((p) => p.source === 2);
    const p3 = pieces.filter((p) => p.source === 3);
    expect(p0.length).toBeGreaterThan(0);
    expect(p0.every((p) => p.token.italic && p.token.strike && p.token.code)).toBe(true);
    expect(p1.length).toBeGreaterThan(0);
    expect(p1.every((p) => p.token.href === "https://x.y" && p.token.title === "Tip")).toBe(true);
    expect(p2.length).toBeGreaterThan(0);
    expect(p2.every((p) => p.token.image === "a.png")).toBe(true);
    expect(p3.length).toBeGreaterThan(0);
    expect(
      p3.every(
        (p) => p.token.page === "Home" && p.token.label === true && p.token.lineOffset === 2,
      ),
    ).toBe(true);
    expect(pieces.map((p) => p.token.text).join("")).toBe("itallnkpicwiki");
  });
});
