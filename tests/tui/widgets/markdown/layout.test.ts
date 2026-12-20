import { describe, expect, test } from "bun:test";
import { parsePage, segmentsOf } from "../../../../src/core/markdown/segments.ts";
import type { TokenSpan } from "../../../../src/core/markdown/syntax/scanner.ts";
import { MOST_HIGHLIGHTED_CHARS } from "../../../../src/tui/widgets/markdown/layout.ts";
import {
  type BlockViews,
  cells,
  cutRuns,
  type Laid,
  prefixed,
  runsWidth,
  segmentAt,
  sliceRuns,
  stacked,
} from "../../../../src/tui/widgets/markdown/runs.ts";
import { SAMPLES } from "../../../fixtures/markdown/samples.ts";
import { laidOut, lineText, stylesOf, texts } from "./helpers.ts";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The text between two display columns, as a selection's columns name it. */
function columns(text: string, from: number, to: number): string {
  let at = 0;
  let out = "";
  for (const { segment } of graphemes.segment(text)) {
    const width = Bun.stringWidth(segment);
    if (at >= from && at + width <= to) out += segment;
    at += width;
  }
  return out;
}

/** The display columns at which `char` stands on a line. */
function columnsOf(line: string, char: string): number[] {
  const out: number[] = [];
  let at = 0;
  for (const { segment } of graphemes.segment(line)) {
    if (segment === char) out.push(at);
    at += Bun.stringWidth(segment);
  }
  return out;
}

describe("the blocks", () => {
  test("heading levels differ: h1 and h2 bold accent, h3 and below bold text", () => {
    const h1 = laidOut("# Plan *now*", 40);
    expect(texts(h1)).toEqual(["Plan now"]);
    expect(stylesOf(h1, "Plan")).toEqual(["accent bold"]);
    expect(stylesOf(h1, "now")).toEqual(["accent bold italic"]);

    const levels = laidOut("## Section\n\n### Subsection\n\n#### Deep", 40);
    expect(texts(levels)).toEqual(["Section", "", "Subsection", "", "Deep"]);
    expect(stylesOf(levels, "Section")).toEqual(["accent bold"]);
    expect(stylesOf(levels, "Subsection")).toEqual(["text bold"]);
    expect(stylesOf(levels, "Deep")).toEqual(["text bold"]);
  });

  test("a paragraph wraps at word boundaries; a word wider than the line is cut", () => {
    expect(texts(laidOut("one two three four five six", 10))).toEqual([
      "one two",
      "three four",
      "five six",
    ]);
    expect(texts(laidOut("abcdefghij and more", 4))).toEqual(["abcd", "efgh", "ij", "and", "more"]);
    expect(texts(laidOut("**bold**ness stays one word", 9))).toEqual([
      "boldness",
      "stays one",
      "word",
    ]);
    expect(texts(laidOut("a hard  \nbreak", 40))).toEqual(["a hard", "break"]);
  });

  test("bold, italic, strikethrough and code spans; a link in accent, underlined", () => {
    const layout = laidOut("**b** *i* ~~s~~ `c` [l](https://x.y) ![alt](p.png)", 60);
    expect(texts(layout)).toEqual(["b i s c l alt"]);
    expect(stylesOf(layout, "b")).toEqual(["text bold"]);
    expect(stylesOf(layout, "i")).toEqual(["text italic"]);
    expect(stylesOf(layout, "s")).toEqual(["text strike"]);
    expect(stylesOf(layout, "c")).toEqual(["text on surface"]);
    expect(stylesOf(layout, "l")).toEqual(["accent underline"]);
    expect(stylesOf(layout, "alt")).toEqual(["mutedText italic"]);
  });

  test("a web link's runs carry its URL, on every line it wraps over; other links carry none", () => {
    const source = [
      "[inline](https://x.y/a) [ref][r] <https://x.y/auto> https://x.y/bare www.x.y me@x.io",
      "[relative](Install) [js](javascript:alert(1)) [[Page]] [[#3]]",
      "",
      "[r]: https://x.y/ref",
      "",
      "| cell |",
      "| --- |",
      "| [in a table](https://x.y/t) |",
    ].join("\n");
    const linked = new Map<string, string | undefined>();
    for (const line of laidOut(source, 30).lines) {
      for (const run of line.runs) {
        const text = run.text.trim();
        if (text !== "" && run.style.underline === true) {
          linked.set(text, run.style.link);
        }
      }
    }
    expect(Object.fromEntries(linked)).toEqual({
      inline: "https://x.y/a",
      ref: "https://x.y/ref",
      "https://x.y/auto": "https://x.y/auto",
      "https://x.y/bare": "https://x.y/bare",
      "www.x.y": "http://www.x.y",
      "me@x.io": "mailto:me@x.io",
      relative: undefined,
      js: undefined,
      Page: undefined,
      "#3": undefined,
      "in a table": "https://x.y/t",
    });

    const wrapped = laidOut("[a link that wraps](https://x.y/w)", 8).lines.map((line) =>
      line.runs.map((run) => run.style.link),
    );
    expect(wrapped).toEqual([["https://x.y/w"], ["https://x.y/w"], ["https://x.y/w"]]);
  });

  test("bullet and numbered lists nest by indent; a wrapped item hangs under its text", () => {
    const source = "- a\n  - b\n    - c\n- d\n\n1. one\n2. two\n   - under\n\n- a long item text";
    expect(texts(laidOut(source, 24))).toEqual([
      "• a",
      "  ◦ b",
      "    ▪ c",
      "• d",
      "",
      "1. one",
      "2. two",
      "   ◦ under",
      "",
      "• a long item text",
    ]);
    expect(texts(laidOut("- a long item text", 10))).toEqual(["• a long", "  item", "  text"]);
    expect(stylesOf(laidOut("- a", 10), "•")).toEqual(["mutedText"]);
  });

  test("a list in a quote and a list outside it are two lists", () => {
    expect(texts(laidOut("> - a\n\n- b", 20))).toEqual(["│ • a", "", "• b"]);
    expect(texts(laidOut("- a\n\n> - b", 20))).toEqual(["• a", "", "│ • b"]);
  });

  test("the task hook makes a task item a stop, over its box and its text", () => {
    const seen: number[] = [];
    const layout = laidOut(
      "Intro.\n\n- plain\n- [ ] first task\n  - [x] nested and long enough to wrap",
      20,
      {
        markdownStops: {
          task: (item) => {
            seen.push(item.taskLine);
            return item.checked ? { act: () => true } : {};
          },
        },
      },
    );
    expect(texts(layout)).toEqual([
      "Intro.",
      "",
      "• plain",
      "",
      "□ first task",
      "  ▣ nested and long",
      "    enough to wrap",
    ]);
    expect(seen).toEqual([3, 4]);
    expect(layout.stops.map(({ actions, ...stop }) => stop)).toEqual([
      { key: "0:2:task", line: 4, height: 1, from: 0, to: 12 },
      { key: "0:3:task", line: 5, height: 2, from: 2, to: 19 },
    ]);
    expect(laidOut("- [ ] t", 20, { markdownStops: { task: () => undefined } }).stops).toEqual([]);
  });

  test("task items draw the checkbox icons with open and done colours, including inside quotes", () => {
    const layout = laidOut(
      "- [x] done\n- [ ] open\n1. [ ] numbered\n\n> - [ ] quoted open\n> - [x] quoted done",
      30,
    );
    expect(texts(layout)).toEqual([
      "▣ done",
      "□ open",
      "",
      "1. □ numbered",
      "",
      "│ □ quoted open",
      "│ ▣ quoted done",
    ]);
    expect(stylesOf(layout, "▣")).toEqual(["success", "success"]);
    expect(stylesOf(layout, "□")).toEqual(["accent", "accent", "accent"]);
    expect(stylesOf(layout, "done")).toEqual(["mutedText", "mutedText"]);
    expect(stylesOf(layout, "quoted done")).toEqual(["mutedText"]);
    expect(stylesOf(layout, "open")).toEqual(["text", "text"]);
    expect(stylesOf(layout, "numbered")).toEqual(["text"]);
  });

  test("a quote is behind a bar in mutedText with italic text, a quote in an item under the item's text", () => {
    const layout = laidOut("> quoted\n>\n> more\n> > deep", 20);
    expect(texts(layout)).toEqual(["│ quoted", "│", "│ more", "│", "│ │ deep"]);
    expect(stylesOf(layout, "│")).toEqual(Array(6).fill("mutedText"));
    expect(stylesOf(layout, "│ │")).toEqual(["mutedText"]);
    expect(stylesOf(layout, "quoted")).toEqual(["text italic"]);
    expect(texts(laidOut("- item\n\n  > inner", 20))).toEqual(["• item", "", "  │ inner"]);
    expect(texts(laidOut("> - a\n>   - b", 20))).toEqual(["│ • a", "│   ◦ b"]);
  });

  test("refused and unknown blocks carry an inline warning mark", () => {
    const unknown = laidOut("::bogus thing", 60);
    expect(texts(unknown)).toEqual(['▲ unknown block "bogus" is shown as text', "::bogus thing"]);
    expect(stylesOf(unknown, '▲ unknown block "bogus" is shown as text')).toEqual(["warning"]);

    const badAttr = laidOut("::: callout tone=loud Shout\nbody\n:::", 80);
    const warningLine = texts(badAttr)[0] ?? "";
    expect(warningLine).toContain('▲ tone="loud" is not allowed on "callout"');
    expect(stylesOf(badAttr, warningLine)).toEqual(["warning"]);
    expect(texts(badAttr).slice(-2)).toEqual(["┃ ℹ Shout", "┃ body"]);

    const embedded = laidOut("First line\n::bogus thing\nlast line", 60);
    expect(texts(embedded)).toEqual([
      '▲ unknown block "bogus" is shown as text',
      "First line ::bogus thing last line",
    ]);

    const unclosed = laidOut("::: details Open open=yes\nbody", 60);
    expect(texts(unclosed)).toEqual([
      "▲ \"details\" is never closed with ':::'",
      "▾ Open",
      "  body",
    ]);
  });

  test("a code block is on surface, its language tagged at its right, its lines cut to fit", () => {
    const layout = laidOut("```ts\nconst a = 1;\n\nlong line of code\n```\n\n```\nplain\n```", 14);
    expect(layout.lines.map(lineText)).toEqual([
      "           ts ",
      " const a = 1; ",
      "              ",
      " long line of ",
      "  code        ",
      "",
      " plain        ",
    ]);
    expect(layout.lines[0]?.runs.map((run) => [run.text, run.style.bg])).toEqual([
      ["          ", "surface"],
      [" ts ", "codeLabel"],
    ]);
    expect(stylesOf(layout, "ts")).toEqual(["text on codeLabel"]);
    expect(stylesOf(layout, "const a = 1;")).toEqual(["text on surface"]);
    for (const line of layout.lines.slice(1)) {
      for (const run of line.runs) expect(run.style.bg).toBe("surface");
    }
  });

  test("a code block's language longer than its room is cut with an ellipsis, still at the right", () => {
    const source = "```typescript\nx\n```";
    expect(laidOut(source, 8).lines.map(lineText)[0]).toBe("  type… ");
    expect(laidOut(source, 13).lines.map(lineText)[0]).toBe(" typescript ".padStart(13));
    expect(laidOut(source, 12).lines.map(lineText)[0]).toBe("  typescri… ");
    expect(laidOut(source, 4).lines.map(lineText)[0]).toBe(" ty…");
    expect(laidOut("```c\nx\n```", 4).lines.map(lineText)[0]).toBe("  c ");
    expect(laidOut(source, 3).lines.map(lineText)[0]).toBe(" t…");
    expect(laidOut(source, 2).lines.map(lineText)[0]).toBe("t…");
    expect(laidOut(source, 1).lines.map(lineText)[0]).toBe("…");
    for (const width of [1, 3, 4, 8]) {
      const label = laidOut(source, width).lines[0]?.runs.at(-1);
      expect(label?.text.trimEnd().endsWith("…")).toBe(true);
      expect(label?.style).toEqual({ fg: "text", bg: "codeLabel" });
    }
  });

  test("a table keeps its alignment and the header in bold, and wraps a long cell, ruling off its rows", () => {
    const source = "| L | C | R |\n|:--|:-:|--:|\n| a | b | c |\n| long | x | yy |";
    expect(texts(laidOut(source, 40))).toEqual([
      "L    │ C │  R",
      "─────┼───┼───",
      "a    │ b │  c",
      "long │ x │ yy",
    ]);
    const layout = laidOut(source, 40);
    expect(stylesOf(layout, "L")).toEqual(["text bold"]);
    expect(stylesOf(layout, "│")).toEqual(Array(6).fill("border"));
    expect(texts(laidOut("| a | b |\n|---|---|\n| a very long cell | x |\n| c | d |", 12))).toEqual(
      [
        "a        │ b",
        "─────────┼──",
        "a very   │ x",
        "long     │",
        "cell     │",
        "─────────┼──",
        "c        │ d",
      ],
    );
  });

  test("a thematic break is a line in border; raw HTML is text", () => {
    const layout = laidOut("a\n\n---\n\n<div>raw *html*</div>\n\nb", 10);
    expect(texts(layout)).toEqual([
      "a",
      "",
      "──────────",
      "",
      "<div>raw *",
      "html*</div",
      ">",
      "",
      "b",
    ]);
    expect(stylesOf(layout, "──────────")).toEqual(["border"]);
    expect(stylesOf(layout, "<div>raw *")).toEqual(["mutedText"]);
  });

  test("a block with no view draws what it holds; a one-line block its line, in mutedText", () => {
    const layout = laidOut(
      "::: callout tone=tip Title\ninside\n:::\n\n::progress status=done",
      40,
      {
        views: {},
      },
    );
    expect(texts(layout)).toEqual(["inside", "", "::progress status=done"]);
    expect(stylesOf(layout, "::progress status=done")).toEqual(["mutedText"]);
  });

  test("a view from the table draws its block, and its stops move with the lines above", () => {
    const views: BlockViews = {
      callout: {
        layout(node, context) {
          const title: Laid = {
            lines: [{ runs: [{ text: node.title, style: { fg: "accent" } }] }],
            stops: [{ key: node.id, line: 0, height: 1, from: 0, to: 5, actions: {} }],
          };
          const body = context.nodes(node.kind === "container" ? node.children : [], 10);
          return prefixed(stacked([title, body]), [{ text: "┃ ", style: { fg: "accent" } }]);
        },
      },
    };
    const layout = laidOut("Before.\n\n::: callout Title\none two three\n:::", 40, { views });
    expect(texts(layout)).toEqual(["Before.", "", "┃ Title", "┃ one two", "┃ three"]);
    expect(layout.stops).toEqual([{ key: "1", line: 2, height: 1, from: 2, to: 7, actions: {} }]);
  });
});

test("a page of markdown and hacopa blocks lays each block out in turn", () => {
  const source = [
    "# Release",
    "",
    "Ship the **ledger** after [[setup]].",
    "",
    "::: callout tone=warning Freeze",
    "- [ ] tag the build",
    ":::",
    "",
    "::: details Why open=yes",
    "```",
    "make release",
    "```",
    ":::",
    "",
    "::: columns",
    "::: column",
    "Left",
    ":::",
    "::: column",
    "Right",
    ":::",
    ":::",
  ].join("\n");
  const layout = laidOut(source, 60);
  expect(texts(layout)).toEqual([
    "Release",
    "",
    "Ship the ledger after setup.",
    "",
    "┃ ▲ Freeze",
    "┃ □ tag the build",
    "",
    "▾ Why",
    "   make release",
    "",
    `${"Left".padEnd(30)}Right`,
  ]);
  expect(stylesOf(layout, "▲")).toEqual(["warning"]);
  expect(stylesOf(layout, "make release")).toEqual(["text on surface"]);
});

describe("display width", () => {
  test("CJK text and emoji wrap within the width", () => {
    const source = "日本語のテキストはスペースなしで折り返されます 👩‍💻👩‍💻👩‍💻 and café";
    for (const width of [5, 10, 17]) {
      const layout = laidOut(source, width);
      for (const line of layout.lines) expect(runsWidth(line.runs)).toBeLessThanOrEqual(width);
      expect(texts(layout).join("").replace(/ /g, "")).toBe(source.replace(/ /g, ""));
    }
  });

  test("a table that holds CJK and emoji keeps its columns aligned", () => {
    const source = [
      "| Name | 名前 | Mood |",
      "|---|:-:|--:|",
      "| ascii | 日本語テキスト | 👩‍💻 |",
      "| 👩‍💻👩‍💻 | x | plain |",
      "| café | 本 | 日本 |",
    ].join("\n");
    for (const width of [80, 24]) {
      const lines = texts(laidOut(source, width));
      const bars = columnsOf(lines[0] ?? "", "│");
      expect(bars).toHaveLength(2);
      for (const line of lines)
        expect(columnsOf(line, line.includes("┼") ? "┼" : "│")).toEqual(bars);
      for (const line of lines) expect(Bun.stringWidth(line)).toBeLessThanOrEqual(width);
    }
  });
});

describe("stored content", () => {
  test("escape sequences in a heading, a paragraph, a code block, a table cell and a link's text draw as plain characters", () => {
    const red = "\x1b[31m";
    const reset = "\x1b[0m";
    const osc = "\x1b]52;c;aGk=\x07";
    const source = [
      `# A ${red}red${reset} heading${osc}`,
      "",
      `A ${osc}paragraph with ${red}colour${reset}.`,
      "",
      "```",
      `code ${red}here${reset}${osc}`,
      "```",
      "",
      "| cell |",
      "|---|",
      `| ${red}in${reset} a ${osc}cell |`,
      "",
      // An ESC sequence holds a bracket, which would end the link's text, so these are the 8-bit forms.
      "[link \x9b31mtext\x9b0m\x9d52;c;aGk=\x9c](https://x.y)",
    ].join("\n");
    const layout = laidOut(source, 60);
    const all = layout.lines.flatMap((line) => line.runs.map((run) => run.text)).join("\n");
    // biome-ignore lint/suspicious/noControlCharactersInRegex: it finds control characters.
    expect(all).not.toMatch(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/);
    expect(stylesOf(layout, "link text")).toEqual(["accent underline"]);
    expect(texts(layout)).toEqual(
      [
        "A red heading",
        "",
        "A paragraph with colour.",
        "",
        ` code here${" ".repeat(49)}`,
        "",
        "cell",
        "─────────",
        "in a cell",
        "",
        "link text",
      ].map((line) => line.trimEnd()),
    );
  });
});

describe("segments", () => {
  test("each run carries its segment's key and the column in its text where it starts", () => {
    for (const { name, text } of SAMPLES) {
      const page = parsePage(text);
      const segments = new Map(segmentsOf(page).map((segment) => [segment.key, segment.text]));
      const layout = laidOut(text, 80);
      let checked = 0;
      for (const line of layout.lines) {
        for (const run of line.runs) {
          if (run.segment === undefined || run.column === undefined) continue;
          const segment = segments.get(run.segment);
          expect({ name, key: run.segment, known: segment !== undefined }).toEqual({
            name,
            key: run.segment,
            known: true,
          });
          if (segment === undefined || segment.includes("\t")) continue;
          // A space between words is drawn as one, whatever the text holds.
          const shown = columns(segment, run.column, run.column + cells(run.text));
          if (run.text.trim() === "") expect(shown.trim()).toBe("");
          else expect({ name, text: shown }).toEqual({ name, text: run.text });
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(0);
    }
  });

  test("segmentAt gives the segment and column under a cell of a line", () => {
    const layout = laidOut("> some **bold** text", 40);
    const line = layout.lines[0];
    if (line === undefined) throw new Error("no line");
    expect(lineText(line)).toBe("│ some bold text");
    expect(segmentAt(line.runs, 0)).toBeUndefined();
    expect(segmentAt(line.runs, 2)).toEqual({ segment: "0:0:0", column: 0 });
    expect(segmentAt(line.runs, 8)).toEqual({ segment: "0:0:0", column: 6 });
    expect(segmentAt(line.runs, 40)).toBeUndefined();
    expect(segmentAt(line.runs, -1)).toBeUndefined();
  });

  test("slices that meet hold every grapheme once, a wide one across the edge on its starting side", () => {
    const runs = [{ text: "a日本b", style: { fg: "text" as const } }];
    const parts = [sliceRuns(runs, 0, 2), sliceRuns(runs, 2, 5), sliceRuns(runs, 5, 99)];
    expect(parts.map((part) => part.map((run) => run.text).join(""))).toEqual(["a日", "本", "b"]);
  });

  test("a cut with … drops every space before it, across runs", () => {
    const style = { fg: "text" as const };
    const runs = [
      { text: "ab  ", style },
      { text: "   ", style },
      { text: "cdef", style },
    ];
    expect(cutRuns(runs, 8, true).map((run) => run.text)).toEqual(["ab", "…"]);
  });
});

describe("every line fits its width", () => {
  test("on the sample pages at 20, 40, 80 and 120 columns", () => {
    for (const { text } of SAMPLES) {
      for (const width of [20, 40, 80, 120]) {
        for (const line of laidOut(text, width).lines) {
          expect(runsWidth(line.runs)).toBeLessThanOrEqual(width);
        }
      }
    }
  });

  test("at the narrowest widths, every block included", () => {
    const blocks = [
      "# 日本語 heading",
      "A paragraph of 日本語 and 👩‍💻 words.",
      "- [ ] a task\n  1. nested 日本",
      "> > quoted 語",
      "```ts\ncode 日本\n```",
      "| 日本 | b |\n|---|--:|\n| 👩‍💻 | longer |",
      "---",
      "<div>日本</div>",
      "::progress status=日本",
    ].join("\n\n");
    for (const source of [blocks, ...SAMPLES.map((sample) => sample.text)]) {
      for (let width = 1; width <= 6; width++) {
        for (const line of laidOut(source, width).lines) {
          expect({ width, cells: runsWidth(line.runs) <= width }).toEqual({ width, cells: true });
        }
      }
    }
  });
});

describe("code colours", () => {
  const SOURCE = "```ts\nconst a = 1; // one\n\tlet b;\n```";
  const SPANS: readonly TokenSpan[] = [
    { start: 0, end: 5, token: "syntaxKeyword" },
    { start: 10, end: 11, token: "syntaxNumber" },
    { start: 13, end: 19, token: "syntaxComment" },
    { start: 24, end: 27, token: "syntaxKeyword" },
  ];

  test("a fence in a highlighted language is asked for once, with its text, tabs made spaces", () => {
    const asked: [string, string][] = [];
    laidOut(
      `${SOURCE}\n\n\`\`\`python\nx = 1\n\`\`\`\n\n\`\`\`ruby\ny = 2\n\`\`\`\n\n\`\`\`\nplain\n\`\`\`\n\n    indented`,
      40,
      {
        code: (filetype, text) => {
          asked.push([filetype, text]);
          return undefined;
        },
      },
    );
    expect(asked).toEqual([
      ["typescript", "const a = 1; // one\n    let b;"],
      ["python", "x = 1"],
    ]);
  });

  test("the spans paint the code's runs in their tokens on surface; the rest stays text", () => {
    const layout = laidOut(SOURCE, 40, { code: () => SPANS });
    expect(texts(layout)).toEqual([`${" ".repeat(37)}ts`, " const a = 1; // one", "     let b;"]);
    expect(stylesOf(layout, "const")).toEqual(["syntaxKeyword on surface"]);
    expect(stylesOf(layout, "a =")).toEqual(["text on surface"]);
    expect(stylesOf(layout, "1")).toEqual(["syntaxNumber on surface"]);
    expect(stylesOf(layout, "// one")).toEqual(["syntaxComment on surface"]);
    expect(stylesOf(layout, "let")).toEqual(["syntaxKeyword on surface"]);
  });

  test("each run keeps its segment and its column in the line, as plain code does", () => {
    const plain = laidOut(SOURCE, 12);
    const coloured = laidOut(SOURCE, 12, { code: () => SPANS });
    expect(texts(coloured)).toEqual(texts(plain));
    const cellsOf = (layout: typeof plain) =>
      layout.lines.flatMap((line) =>
        Array.from({ length: runsWidth(line.runs) }, (_, column) => segmentAt(line.runs, column)),
      );
    expect(cellsOf(coloured)).toEqual(cellsOf(plain));
  });

  test("a block with no colours yet, or past the most the highlighter is given, draws plain", () => {
    expect(laidOut(SOURCE, 40, { code: () => undefined }).lines).toEqual(laidOut(SOURCE, 40).lines);
    const long = `\`\`\`ts\n${"x".repeat(MOST_HIGHLIGHTED_CHARS + 1)}\n\`\`\``;
    let asked = 0;
    laidOut(long, 40, {
      code: () => {
        asked++;
        return SPANS;
      },
    });
    expect(asked).toBe(0);
  });
});
