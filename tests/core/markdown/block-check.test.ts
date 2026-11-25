import { describe, expect, test } from "bun:test";
import { checkBlocks } from "../../../src/core/markdown/block-check.ts";
import { parsePage } from "../../../src/core/markdown/segments.ts";

const check = (source: string) => checkBlocks(parsePage(source));
const rules = (source: string) => check(source).map(({ line, rule }) => ({ line, rule }));

const EVERY_BLOCK = [
  "::: tabs",
  "::: tab One",
  "Text, a list and a block:",
  "",
  "- [ ] a task",
  "",
  "::: callout tone=tip",
  "inside",
  ":::",
  ":::",
  "::: tab Two",
  ":::",
  ":::",
  "",
  "::: details More open=yes",
  "::: columns",
  "::: column",
  "left",
  ":::",
  "::: column",
  ":::",
  ":::",
  ":::",
  "",
  "::: details Closed open=no",
  ":::",
  "",
  "::: callout tone=danger Careful",
  ":::",
  "",
  '::ticket-list status="To do" category=unstarted tag=docs assignee="Ada L" milestone=Beta limit=5',
  "",
  "::ticket-table milestone=Beta columns=id,title,status,milestone,tags,assignee,updated sort=milestone desc=yes limit=10",
  "",
  '::progress category=started tag=tui milestone="Release 1"',
].join("\n");

describe("the block specs' check", () => {
  test("every block where it may stand, with the attributes it takes, has no problem", () => {
    expect(check(EVERY_BLOCK)).toEqual([]);
    for (const tone of ["note", "tip", "warning", "danger"]) {
      expect(check(`::: callout tone=${tone}\n:::`)).toEqual([]);
    }
  });

  test("unknown-attribute: an attribute the block does not take", () => {
    expect(check("Text.\n\n::: callout size=big Title\n:::")).toEqual([
      { line: 3, rule: "unknown-attribute", message: '"callout" has no attribute "size"' },
    ]);
    expect(rules("::: tabs open=yes\n::: tab A\n:::\n:::")).toEqual([
      { line: 1, rule: "unknown-attribute" },
    ]);
  });

  test("bad-value: a value the attribute does not allow", () => {
    expect(check("::: callout tone=loud\n:::")).toEqual([
      {
        line: 1,
        rule: "bad-value",
        message:
          'tone="loud" is not allowed on "callout": it takes "note", "tip", "warning", "danger"',
      },
    ]);
    expect(rules('::: details Why open="maybe so"\n:::')).toEqual([{ line: 1, rule: "bad-value" }]);
  });

  test("misplaced-block: a block or markdown its parent does not hold, or outside the block it needs", () => {
    expect(check("::: tabs\n::: details X\n:::\n:::")).toEqual([
      {
        line: 2,
        rule: "misplaced-block",
        message: '"tabs" holds only "tab", not "details"',
      },
    ]);
    expect(check("::: columns\nloose text\n::: column\n:::\n:::")).toEqual([
      {
        line: 2,
        rule: "misplaced-block",
        message: '"columns" holds only "column", not markdown',
      },
    ]);
    expect(check("::: tab Alone\n:::\n\n::: callout\n::: column\n:::\n:::")).toEqual([
      { line: 1, rule: "misplaced-block", message: '"tab" stands only in "tabs"' },
      { line: 5, rule: "misplaced-block", message: '"column" stands only in "columns"' },
    ]);
    // A block its parent does not hold is one problem, though it also stands outside its own.
    expect(rules("::: tabs\n::: column\n:::\n:::")).toEqual([{ line: 2, rule: "misplaced-block" }]);
  });

  test("problems come in page order, nested blocks included", () => {
    const source = "::: details A open=x\n::: callout tone=y\n::: tab B\n:::\n:::\n:::";
    expect(rules(source)).toEqual([
      { line: 1, rule: "bad-value" },
      { line: 2, rule: "bad-value" },
      { line: 3, rule: "misplaced-block" },
    ]);
  });

  test("ticket blocks refuse unknown attributes and bad values", () => {
    expect(rules("::ticket-list limit=0")).toEqual([{ line: 1, rule: "bad-value" }]);
    expect(rules("::ticket-list limit=abc")).toEqual([{ line: 1, rule: "bad-value" }]);
    expect(rules("::ticket-list category=nope")).toEqual([{ line: 1, rule: "bad-value" }]);
    expect(rules("::ticket-table columns=id,nope")).toEqual([{ line: 1, rule: "bad-value" }]);
    expect(rules("::ticket-table sort=rank")).toEqual([{ line: 1, rule: "bad-value" }]);
    expect(rules("::ticket-table desc=maybe")).toEqual([{ line: 1, rule: "bad-value" }]);
    expect(rules("::progress limit=5")).toEqual([{ line: 1, rule: "unknown-attribute" }]);
  });
});
