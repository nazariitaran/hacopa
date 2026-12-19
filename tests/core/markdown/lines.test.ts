import { describe, expect, test } from "bun:test";
import { Parser } from "commonmark";
import { tests as commonmarkExamples } from "commonmark-spec";
import type { Block } from "../../../src/core/markdown/blocks.ts";
import {
  blocksOf,
  parseDocument,
  parsePage,
  type TextBlock,
  toggleTask,
} from "../../../src/core/markdown/segments.ts";
import { ALL_PAGES } from "../../fixtures/markdown/samples.ts";
import { dumpBlock } from "./dump.ts";
import { pages } from "./gen.ts";

const startLines = (source: string) =>
  blocksOf(parsePage(source)).map((block) =>
    block.line === undefined ? undefined : block.line + 1,
  );

describe("block lines", () => {
  // Cases built to defeat a line locator; the 1-based lines are written by hand.
  const cases: [string, string, (number | undefined)[]][] = [
    ["entity first", "one\n\n&copy; 2026 text\n\nthree", [1, 3, 5]],
    ["entity only", "one\n\n&copy;\n\nthree", [1, 3, 5]],
    ["escape first", "one\n\n\\*not em\\* tail\n\n- \\# item", [1, 3, 5]],
    ["repeated paragraphs", "same\n\nsame\n\nsame", [1, 3, 5]],
    ["text also in a definition line", "[foo]: /url\n\nfoo", [3]],
    ["text also in an earlier url", "[x](http://beta.example)\n\nbeta", [1, 3]],
    ["text also in an earlier HTML comment", "<!--\nbeta\n-->\n\nbeta", [1, 5]],
    ["short repeated text in a paragraph", "a b\na c\n\na", [1, 4]],
    ["next paragraph is a prefix of an earlier line", "Alpha\nBeta gamma\n\nBeta", [1, 4]],
    ["table escaped pipe first", "| a \\| b | c |\n|---|---|\n| 1 | 2 |\n\nafter", [1, 5]],
    ["setext then rule", "Title\n---\n\n---\n\ntext", [1, 4, 6]],
    ["rule in quote and list", "> ---\n\n- ***\n\n___", [1, 3, 3, 5]],
    ["empty items", "-\n- a\n-\n", [1, 2, 3]],
    ["image only", "![](a.png)\n\n![](b.png)", [1, 3]],
    ["hard break then same text", "x  \ny\n\ny", [1, 4]],
    ["code span across lines", "a `b\nc` d\n\nd", [1, 4]],
    ["indented code after list", "- a\n\n      code in item\n\n    top code?\n", [1, 3, 5]],
    ["HTML block then text", "<div>\nx\n</div>\n\nx", [1, 5]],
    ["two-digit list", "9. a\n10. b\n11. c", [1, 2, 3]],
    ["nested item on marker line", "- - a\n  - b", [1, 1, 2]],
    ["heading closing hashes", "## a ##\n\n# a", [1, 3]],
    ["crlf", "a\r\n\r\nb\r\n", [1, 3]],
    ["tab indented", "-\ta\n\n\tb", [1, 3]],
    ["autolink first", "one\n\nhttps://x.example rest", [1, 3]],
    ["lazy quote", "> a\nb\n\nb", [1, 4]],
    ["duplicate items", "- x\n- x\n- x", [1, 2, 3]],
    ["numbers only", "1\n\n2\n\n1", [1, 3, 5]],
    ["ref link text in definition", "[the docs][d]\n\n[d]: /docs\n\ndocs", [1, 5]],
  ];
  for (const [title, source, expected] of cases) {
    test(title, () => {
      expect(startLines(source)).toEqual(expected);
    });
  }

  // The oracle is slow but independent: parse every line prefix of the page and note at which line
  // the n-th block first exists for good.
  function oracle(content: string): number[] {
    const lines = content.replace(/\r\n?/g, "\n").split("\n");
    // A prefix that ends inside the front matter would read it as content.
    const front = parsePage(content, { locate: false }).frontMatterLines;
    const counts = lines.map((_, index) =>
      index < front
        ? 0
        : blocksOf(parsePage(lines.slice(0, index + 1).join("\n"), { locate: false })).length,
    );
    const total = counts.at(-1) ?? 0;
    const starts: number[] = [];
    for (let block = 0; block < total; block++) {
      let line = lines.length - 1;
      while (line > 0 && (counts[line - 1] ?? 0) > block) line--;
      starts.push(line);
    }
    return starts;
  }

  test("every block of the torture and sample pages starts where the prefix oracle says", () => {
    for (const { name, text } of ALL_PAGES) {
      const expected = oracle(text);
      const wrong = blocksOf(parsePage(text)).flatMap((block, index) =>
        block.line === expected[index]
          ? []
          : [`${name}: oracle ${(expected[index] ?? -1) + 1}, ours ${dumpBlock(block)}`],
      );
      expect(wrong).toEqual([]);
    }
  }, 30_000);
});

describe("block lines against commonmark.js sourcepos", () => {
  const KIND: Record<string, string> = {
    paragraph: "paragraph",
    heading: "heading",
    code_block: "code",
    html_block: "html",
    thematic_break: "hr",
    block_quote: "quote",
    list: "list",
    item: "item",
  };
  interface Row {
    kind: string;
    start: number;
    end: number;
  }
  function theirs(md: string): Row[] {
    const rows: Row[] = [];
    const walker = new Parser().parse(md).walker();
    for (let e = walker.next(); e !== null; e = walker.next()) {
      const kind = KIND[e.node.type];
      if (!e.entering || kind === undefined) continue;
      // commonmark.js keeps an empty paragraph where only link definitions were.
      if (e.node.type === "paragraph" && !e.node.firstChild) continue;
      const [[start], [end]] = e.node.sourcepos;
      rows.push({ kind, start: start - 1, end: end - 1 });
    }
    return rows;
  }
  function ours(md: string): Row[] {
    const rows: Row[] = [];
    const stack: Block[] = [...parseDocument(md, { gfm: false }).root.children].reverse();
    for (let b = stack.pop(); b !== undefined; b = stack.pop()) {
      if (b.kind !== "defs") rows.push({ kind: b.kind, start: b.line, end: b.endLine });
      for (let i = b.children.length - 1; i >= 0; i--) {
        const child = b.children[i];
        if (child !== undefined) stack.push(child);
      }
    }
    return rows;
  }

  test("the spec examples, the sample pages and 5,000 random pages agree, GFM off", () => {
    const inputs = [
      ...commonmarkExamples.map((ex) => ex.markdown.replace(/→/g, "\t")),
      ...ALL_PAGES.map((page) => page.text),
      ...pages(5_000, 7),
    ];
    const differences: string[] = [];
    let blocks = 0;
    let afterDefinitions = 0;
    for (const md of inputs) {
      const a = theirs(md);
      const b = ours(md);
      if (a.length !== b.length || a.some((row, i) => row.kind !== b[i]?.kind)) {
        differences.push(`shape: ${JSON.stringify(md)}`);
        continue;
      }
      const lines = md.split(/\r\n|\r|\n/);
      for (const [i, r] of a.entries()) {
        const m = b[i] ?? r;
        blocks++;
        // On purpose: a paragraph or heading after link definitions starts on its text line.
        const deliberate =
          (m.kind === "paragraph" || m.kind === "heading") &&
          m.start > r.start &&
          /^ {0,3}\[/.test(lines[r.start] ?? "") &&
          lines.slice(r.start, m.start).every((l) => /\S/.test(l));
        if (r.start !== m.start) {
          if (deliberate) afterDefinitions++;
          else
            differences.push(
              `start ${r.kind}: ${JSON.stringify(md)} cm=${r.start} ours=${m.start}`,
            );
        }
        if (r.end !== m.end) {
          differences.push(`end ${r.kind}: ${JSON.stringify(md)} cm=${r.end} ours=${m.end}`);
        }
      }
    }
    expect(differences.slice(0, 10)).toEqual([]);
    expect(blocks).toBeGreaterThan(20_000);
    expect(afterDefinitions).toBeGreaterThan(0);
  });
});

describe("ticking a task", () => {
  const tasks = (s: string) =>
    blocksOf(parsePage(s)).filter(
      (b): b is TextBlock => b.kind === "item" && b.checked !== undefined,
    );

  test("rewrites exactly the line of its box, in lists, quotes and blocks", () => {
    const page = [
      "- [ ] top",
      "  - [x] nested",
      "> 1. [ ] quoted",
      ">    - [X] deeper",
      "::: tabs",
      "::: tab A",
      "* [ ] in a tab",
      ":::",
      ":::",
      "::: details D",
      "> + [ ] quoted in a block",
      ":::",
    ].join("\n");
    const lines = page.split("\n");
    const expected = [
      "- [x] top",
      "  - [ ] nested",
      "> 1. [x] quoted",
      ">    - [ ] deeper",
      "* [x] in a tab",
      "> + [x] quoted in a block",
    ];
    const found = tasks(page);
    expect(found.map((t) => t.taskLine)).toEqual([0, 1, 2, 3, 6, 10]);
    for (const [i, task] of found.entries()) {
      const line = task.taskLine ?? -1;
      const next = toggleTask(page, line).split("\n");
      expect(next[line]).toBe(expected[i] ?? "");
      expect(next.filter((text, n) => text !== lines[n])).toEqual([expected[i] ?? ""]);
    }
  });

  test("a task's box on a later line than its item, after a lazy start", () => {
    const page = "- \n  [ ] late box";
    expect(tasks(page).map((t) => t.taskLine)).toEqual([1]);
    expect(toggleTask(page, 1)).toBe("- \n  [x] late box");
  });

  test("changes nothing for a line that holds no task", () => {
    for (const page of [
      "- [ ] a\n\n    - [ ] code",
      "`- [ ] x`",
      "[ ] loose box",
      "```\n- [ ] x\n```",
    ]) {
      for (let line = 0; line < 4; line++) {
        if (tasks(page).some((t) => t.taskLine === line)) continue;
        expect(toggleTask(page, line)).toBe(page);
      }
    }
  });

  test("keeps every line ending and a leading byte order mark", () => {
    expect(toggleTask("a\r\n- [ ] b\r\n\r\nc\rd\n", 1)).toBe("a\r\n- [x] b\r\n\r\nc\rd\n");
    expect(toggleTask("x\r- [ ] y", 1)).toBe("x\r- [x] y");
    expect(toggleTask("﻿- [ ] a\n- [x] b", 0)).toBe("﻿- [x] a\n- [x] b");
  });

  test("the sample pages and 5,000 random pages: each tick changes only its line and flips only its task", () => {
    const all = [...ALL_PAGES.map((page) => page.text), ...pages(5_000, 20261121)];
    const bad: string[] = [];
    let ticked = 0;
    for (const content of all) {
      const before = tasks(content);
      for (const [index, task] of before.entries()) {
        ticked++;
        const line = task.taskLine ?? -1;
        const next = toggleTask(content, line);
        const a = content.split("\n");
        const b = next.split("\n");
        const changed = a.flatMap((text, i) => (text === b[i] ? [] : [i]));
        const after = tasks(next);
        const flipped =
          after.length === before.length &&
          after.every((t, i) => {
            const was = before[i];
            return (
              t.checked === (i === index ? !was?.checked : was?.checked) &&
              t.taskLine === was?.taskLine &&
              t.text === was?.text
            );
          });
        const ok = changed.length === 1 && changed[0] === line && a.length === b.length && flipped;
        if (!ok) bad.push(`${JSON.stringify(content)} task ${index} on line ${line + 1}`);
      }
    }
    expect(ticked).toBeGreaterThan(2_000);
    expect(bad.slice(0, 5)).toEqual([]);
  });
});
