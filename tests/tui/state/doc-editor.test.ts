import { expect, test } from "bun:test";
import { parsePage } from "../../../src/core/markdown/segments.ts";
import { problemsOf, savedNotice } from "../../../src/tui/state/doc-editor.ts";

test("the reader and the save notice count the parser's problems, then the block specs'", () => {
  const problems = problemsOf(parsePage("::: callout tone=loud\n::: nope\n:::\n\n::: tabs\n"));
  expect(problems.map(({ line, rule }) => ({ line, rule }))).toEqual([
    { line: 2, rule: "unknown-block" },
    { line: 5, rule: "unclosed-block" },
    { line: 1, rule: "bad-value" },
  ]);
  expect(savedNotice("Guide", problems)).toBe(
    'page "Guide" saved; 3 problems, the first on line 1',
  );
});
