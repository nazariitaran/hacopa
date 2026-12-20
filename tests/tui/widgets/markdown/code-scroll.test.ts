import { describe, expect, test } from "bun:test";
import type { TokenSpan } from "../../../../src/core/markdown/syntax/scanner.ts";
import {
  CODE,
  indexedRuns,
  isBarOnly,
  regionRuns,
  splicedRuns,
  thumbOf,
} from "../../../../src/tui/widgets/markdown/code-scroll.ts";
import type { LayoutOptions } from "../../../../src/tui/widgets/markdown/layout.ts";
import {
  cells,
  type HScrollActions,
  type PageLayout,
  type PageLine,
  type Run,
  runsWidth,
  type ScrollRegion,
  type Stop,
  sliceViewportRuns,
  stopColumns,
} from "../../../../src/tui/widgets/markdown/runs.ts";
import { HOSTILE } from "../../../fixtures/markdown/hostile.ts";
import { laidOut, lineText, stylesOf, texts } from "./helpers.ts";

/** A scroll that keeps its offsets in `at`, as a reader does. */
function scroller(at: Record<string, number> = {}): HScrollActions {
  return {
    offset: (key) => at[key] ?? 0,
    scrollBy(key, delta, most) {
      const was = at[key] ?? 0;
      at[key] = Math.max(0, Math.min(most, was + delta));
      return at[key] !== was;
    },
  };
}

const scrolling = (source: string, width: number, options: Partial<LayoutOptions> = {}) =>
  laidOut(source, width, { hscroll: scroller(), ...options });

const fence = (...lines: string[]) => ["```", ...lines, "```"].join("\n");

const regionsOf = (layout: PageLayout): ScrollRegion[] =>
  layout.lines.flatMap((line) => line.regions ?? []);

const barOf = (layout: PageLayout): number =>
  layout.lines.findIndex((line) => line.regions?.some((region) => region.kind === "bar"));

const codeStops = (layout: PageLayout): Stop[] =>
  layout.stops.filter((stop) => stop.key.endsWith(":hscroll"));

/** The line as it draws with every region at `offset`. */
const at = (line: PageLine | undefined, offset: number): string =>
  line === undefined
    ? ""
    : lineText({ runs: splicedRuns(line, (region) => regionRuns(region, offset, false)) });

const textOf = (runs: readonly Run[]) => runs.map((run) => run.text).join("");

describe("a slice of a line's indexed runs", () => {
  const slice = (text: string, from: number, width: number) =>
    sliceViewportRuns(indexedRuns([{ text, style: CODE }], "s"), from, width, CODE);

  test("cuts across runs, each piece with its column", () => {
    const runs = indexedRuns(
      [
        { text: "const", style: { fg: "syntaxKeyword" } },
        { text: " a = ", style: CODE },
        { text: "12345", style: { fg: "syntaxNumber" } },
      ],
      "s",
    );
    expect(
      sliceViewportRuns(runs, 3, 9, CODE).map((run) => [run.text, run.column, run.style.fg]),
    ).toEqual([
      ["st", 3, "syntaxKeyword"],
      [" a = ", 5, "text"],
      ["12", 10, "syntaxNumber"],
    ]);
    expect(sliceViewportRuns(runs, 15, 9, CODE)).toEqual([]);
    expect(sliceViewportRuns([], 0, 9, CODE)).toEqual([]);
  });

  test("a wide grapheme cut by an edge leaves blank cells there, with no column", () => {
    // 日 covers 1-2, 本 3-4, 語 5-6.
    expect(slice("a日本語b", 2, 4).map((run) => [run.text, run.column])).toEqual([
      [" ", undefined],
      ["本", 3],
      [" ", undefined],
    ]);
    expect(textOf(slice("a日本語b", 1, 6))).toBe("日本語");
    expect(textOf(slice("👩‍👩‍👧x", 1, 2))).toBe(" x");
    expect(textOf(slice("日本", 1, 1))).toBe(" ");
  });

  test("does not draw a long run of characters with no width", () => {
    const text = `x${"\u200b".repeat(100_000)}yz`;
    for (const from of [0, 1]) {
      const runs = slice(text, from, 8);
      expect(runs.length).toBeLessThan(5);
      expect(textOf(runs).replaceAll("\u200b", "")).toBe("xyz".slice(from));
    }
  });

  test("at every offset and width it keeps to its cells and each grapheme to its column", () => {
    const text = `a日b👍🏽c${"語e\u0301".repeat(80)}👩‍👩‍👧 end`;
    const total = cells(text);
    const whole = indexedRuns([{ text, style: CODE }], "s");
    expect(whole.at(-1)).toMatchObject({ start: total - (whole.at(-1)?.width ?? 0) });
    const columnOf = new Map<number, string>();
    let column = 0;
    for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(
      text,
    )) {
      columnOf.set(column, segment);
      column += Bun.stringWidth(segment);
    }
    for (let width = 4; width <= 9; width++) {
      for (let from = 0; from < total; from++) {
        const runs = sliceViewportRuns(whole, from, width, CODE);
        expect(runsWidth(runs)).toBe(Math.min(width, total - from));
        let cell = from;
        for (const run of runs) {
          if (run.column !== undefined) {
            expect(run.column).toBe(cell);
            expect(run.text.startsWith(columnOf.get(cell) ?? "?")).toBe(true);
          }
          cell += cells(run.text);
        }
      }
    }
  });
});

describe("the bar's thumb", () => {
  test("is at an end only when the code is", () => {
    expect(thumbOf(0, 20, 40)).toEqual({ at: 0, width: 10 });
    expect(thumbOf(1, 20, 40)).toEqual({ at: 1, width: 10 });
    expect(thumbOf(10, 20, 40)).toEqual({ at: 5, width: 10 });
    expect(thumbOf(19, 20, 40)).toEqual({ at: 9, width: 10 });
    expect(thumbOf(20, 20, 40)).toEqual({ at: 10, width: 10 });
  });

  test("leaves a cell to move over, which it takes at the very end", () => {
    expect(thumbOf(0, 20, 21)).toEqual({ at: 0, width: 19 });
    expect(thumbOf(1, 20, 21)).toEqual({ at: 1, width: 19 });
    expect(thumbOf(1, 20, 22)).toEqual({ at: 1, width: 18 });
    expect(thumbOf(1, 4, 6)).toEqual({ at: 0, width: 3 });
    expect(thumbOf(2, 4, 6)).toEqual({ at: 1, width: 3 });
  });

  test("is a cell on a track it has no room on, and over very long code", () => {
    expect(thumbOf(5, 1, 10)).toEqual({ at: 0, width: 1 });
    expect(thumbOf(500_000, 20, 1_000_000).width).toBe(1);
  });
});

describe("laid out to scroll", () => {
  const LONG = "0123456789abcdefghij";

  test("a block that fits, or is too narrow for a bar, draws as it does with no scroll", () => {
    for (const [source, width] of [
      [fence("short", "lines"), 20],
      [fence(LONG), 22],
      [fence(LONG), 5],
      [fence(LONG), 2],
      [fence(LONG), 1],
    ] as const) {
      expect(scrolling(source, width)).toEqual(laidOut(source, width));
    }
    expect(regionsOf(scrolling(fence(LONG), 6))).not.toEqual([]);
  });

  test("a wider one keeps its lines whole over a bar; with no scroll it wraps", () => {
    const layout = scrolling(`\`\`\`ts\n${LONG}\n\nab\n\`\`\``, 12);
    expect(layout.lines.map(lineText)).toEqual([
      "         ts ",
      " 0123456789 ",
      "            ",
      " ab         ",
      " ━━━━━───── ",
    ]);
    expect(regionsOf(layout).map((region) => [region.kind, region.contentWidth])).toEqual([
      ["code", 20],
      ["code", 20],
      ["code", 20],
      ["bar", 20],
    ]);
    expect(regionsOf(layout)[1]?.fullRuns).toEqual([]);
    expect(laidOut(`\`\`\`ts\n${LONG}\n\nab\n\`\`\``, 12).lines.map(lineText)).toEqual([
      "         ts ",
      " 0123456789 ",
      " abcdefghij ",
      "            ",
      " ab         ",
    ]);
  });

  test("an indented block scrolls as a fenced one does", () => {
    const layout = scrolling(`    ${LONG}`, 12);
    expect(texts(layout)).toEqual([" 0123456789", " ━━━━━─────"]);
    expect(at(layout.lines[0], 7)).toBe(" 789abcdefg ");
    expect(at(layout.lines[1], 10)).toBe(" ─────━━━━━ ");
  });

  test("its one stop covers every line, but only the bar's cells", () => {
    const layout = scrolling(`Text.\n\n\`\`\`ts\n${LONG}\nab\n\`\`\``, 12);
    const [stop] = codeStops(layout);
    if (stop === undefined) throw new Error("no stop");
    expect(stop).toMatchObject({ line: 2, height: 4 });
    expect([2, 3, 4, 5].map((line) => stopColumns(stop, line))).toEqual([
      { from: 0, to: 0 },
      { from: 0, to: 0 },
      { from: 0, to: 0 },
      { from: 0, to: 12 },
    ]);
  });

  test("the stop's actions scroll by a step, half the room, and a page on the track", () => {
    const offsets: Record<string, number> = {};
    const layout = laidOut(fence("x".repeat(50)), 22, { hscroll: scroller(offsets) });
    const [stop] = codeStops(layout);
    const act = (name: string) => {
      expect(stop?.actions[name]?.()).not.toBe(false);
      return offsets["0:0"];
    };
    expect(act("previous")).toBe(0);
    expect(act("next")).toBe(4);
    expect(act("scrollFastRight")).toBe(14);
    expect(act("scrollFastLeft")).toBe(4);
    const click = (column: number) => {
      stop?.actions.click?.({ line: 1, column });
      return offsets["0:0"];
    };
    // The thumb of 8 cells is at 2 on the track, which starts after a cell of padding.
    expect(thumbOf(4, 20, 50)).toEqual({ at: 2, width: 8 });
    expect([click(3), click(10), click(0), click(21)]).toEqual([4, 4, 4, 4]);
    expect(click(11)).toBe(22);
    expect(click(1)).toBe(4);
    expect(click(2)).toBe(0);
    for (let i = 0; i < 9; i++) act("next");
    expect(act("next")).toBe(30);
  });

  test("tabs are 4 spaces, and the runs keep their column", () => {
    const layout = scrolling(fence("\tab\tcdefghijkl"), 12);
    expect(at(layout.lines[0], 3)).toBe("  ab    cde ");
    const [line] = layout.lines;
    const runs =
      line === undefined ? [] : splicedRuns(line, (region) => regionRuns(region, 5, false));
    expect(runs.map((run) => [run.text, run.segment, run.column])).toEqual([
      [" ", undefined, undefined],
      ["b    cdefg", "0:0:0", 5],
      [" ", undefined, undefined],
    ]);
  });

  test("the code's colours hold where a token is cut", () => {
    const spans: TokenSpan[] = [
      { start: 0, end: 5, token: "syntaxKeyword" },
      { start: 15, end: 22, token: "syntaxString" },
    ];
    const layout = scrolling("```ts\nconst greeting='hello'; more text\n```", 14, {
      code: () => spans,
    });
    const line = layout.lines[1];
    if (line === undefined) throw new Error("no line");
    const shown = (offset: number) => ({
      ...layout,
      lines: [{ runs: splicedRuns(line, (region) => regionRuns(region, offset, false)) }],
    });
    expect(stylesOf(shown(2), "nst")).toEqual(["syntaxKeyword on surface"]);
    expect(stylesOf(shown(17), "ello'")).toEqual(["syntaxString on surface"]);
    expect(stylesOf(shown(19), "more")).toEqual(["text on surface"]);
  });

  test("the thumb takes the focus colour with the stop", () => {
    const bar = regionsOf(scrolling(fence(LONG), 12)).at(-1);
    if (bar === undefined) throw new Error("no bar");
    const colours = (focused: boolean) =>
      regionRuns(bar, 0, focused).map((run) => [run.text.trim(), run.style.fg]);
    expect(colours(false)).toContainEqual(["━━━━━", "mutedText"]);
    expect(colours(true)).toContainEqual(["━━━━━", "focus"]);
  });
});

describe("inside other blocks", () => {
  const LONG = "0123456789".repeat(8);

  /** Each code line and bar shows its own cells at an offset, and the stop covers the bar's. */
  function expectMoved(layout: PageLayout, from: number, line: string) {
    const bar = barOf(layout);
    const code = layout.lines[bar - 1];
    expect(code?.regions?.map((region) => region.from)).toContain(from);
    expect(at(code, 3)).toBe(line);
    for (const each of layout.lines) expect(runsWidth(each.runs)).toBeLessThanOrEqual(layout.width);
    const stop = codeStops(layout)[0];
    if (stop === undefined) throw new Error("no stop");
    expect(stop.line + stop.height - 1).toBe(bar);
    const region = layout.lines[bar]?.regions?.find((each) => each.from === from);
    expect(stopColumns(stop, bar)).toEqual({ from, to: from + (region?.room ?? 0) });
    const above = stopColumns(stop, bar - 1);
    expect(above.to).toBe(above.from);
  }

  test("a quote, nested lists, a callout and an expander", () => {
    expectMoved(scrolling(`> \`\`\`\n> ${LONG}\n> \`\`\``, 16), 2, "│  345678901234 ");
    expectMoved(
      scrolling(`- one\n  - two\n\n    \`\`\`\n    ${LONG}\n    \`\`\``, 18),
      4,
      "     345678901234 ",
    );
    expectMoved(scrolling(`::: callout\n${fence(LONG)}\n:::`, 16), 2, "┃  345678901234 ");
    expectMoved(
      scrolling(`::: details More open=yes\n${fence(LONG)}\n:::`, 16),
      2,
      "   345678901234 ",
    );
  });

  test("the open tab", () => {
    const tabs = `::: tabs\n::: tab One\n${fence(LONG)}\n:::\n:::`;
    expectMoved(scrolling(tabs, 14), 0, " 345678901234 ");
  });

  test("columns: each block scrolls in its own cells", () => {
    const source = [
      "::: columns",
      "::: column",
      "Left text",
      "",
      fence(LONG),
      ":::",
      "::: column",
      fence(`R${LONG}`),
      "",
      "- right item",
      ":::",
      ":::",
    ].join("\n");
    const layout = scrolling(source, 61);
    expect(codeStops(layout).map((stop) => [stop.line, stop.from])).toEqual([
      [2, 0],
      [0, 31],
    ]);
    // Row 2 holds the left block's code beside the right column's blank row or text.
    const left = layout.lines[2];
    expect(left?.regions?.map((region) => [region.kind, region.from])).toEqual([["code", 0]]);
    const right = layout.lines[0];
    expect(right?.regions?.map((region) => [region.kind, region.from])).toEqual([["code", 31]]);
    expect(at(right, 1)).toBe(`Left text${" ".repeat(22)} ${LONG.slice(0, 28)} `);
    for (const line of layout.lines) expect(runsWidth(line.runs)).toBeLessThanOrEqual(61);
  });

  test("a mermaid fence that shows its source, and one drawn as code", () => {
    const label = "L".repeat(60);
    const source = `\`\`\`mermaid\nflowchart TD\n  a[${label}]\n\`\`\``;
    const shown = scrolling(source, 24, {
      state: {
        get: (key, initial) => (key === "0:0:source" ? (true as never) : initial),
        set() {},
      },
    });
    expect(codeStops(shown)).toHaveLength(1);
    expect(at(shown.lines[barOf(shown) - 1], 4)).toBe(` ${"L".repeat(22)} `);
    const unknown = scrolling(`\`\`\`mermaid\nnothing ${label}\n\`\`\``, 24);
    expect(codeStops(unknown)).toHaveLength(1);
  });
});

test("a bar alone on its line has no text to copy; one beside a column's text has", () => {
  const long = "x".repeat(60);
  const bars = (source: string, width = 20) => {
    const layout = scrolling(source, width);
    return layout.lines
      .filter((line) => line.regions?.some((region) => region.kind === "bar"))
      .map(isBarOnly);
  };
  expect(bars(fence(long))).toEqual([true]);
  expect(bars(`> ${fence(long).replaceAll("\n", "\n> ")}`)).toEqual([true]);
  expect(bars(`::: callout\n${fence(long)}\n:::`)).toEqual([true]);
  const beside = (right: string) =>
    `::: columns\n::: column\n${fence(long)}\n:::\n::: column\n${right}\n:::\n:::`;
  expect(bars(beside("one\n\ntwo"), 60)).toEqual([true]);
  expect(bars(beside("one  \ntwo"), 60)).toEqual([false]);
  expect(scrolling(fence(long), 20).lines.map(isBarOnly)).toEqual([false, true]);
});

describe("the hostile pages as code", () => {
  for (const [title, source] of HOSTILE) {
    if (!title.includes("1 MB")) continue;
    test(`${title}: no line passes the width at any offset`, () => {
      const body = /[`\n]/.test(source)
        ? `~~~~\n${source.replaceAll("~", "-")}\n~~~~`
        : fence(source);
      const layout = scrolling(body, 40);
      // The first lines and the bar; a page of many lines draws each of them alike.
      for (const line of [...layout.lines.slice(0, 3), ...layout.lines.slice(-1)]) {
        const [region] = line.regions ?? [];
        if (region === undefined) continue;
        const most = region.contentWidth - region.inner;
        for (const offset of [0, 1, 2, 3, Math.floor(most / 2), most - 1, most]) {
          expect(runsWidth(splicedRuns(line, (each) => regionRuns(each, offset, false)))).toBe(40);
        }
      }
    });
  }
});
