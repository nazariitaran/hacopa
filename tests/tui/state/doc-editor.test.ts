import { expect, test } from "bun:test";
import { pageCheckProject } from "../../../src/core/markdown/page-check.ts";
import { parsePage } from "../../../src/core/markdown/segments.ts";
import { pageProblems, problemsOf, savedNotice } from "../../../src/tui/state/doc-editor.ts";

test("the reader and the save notice count parser, block spec, status, milestone and link problems", () => {
  const project = pageCheckProject({
    statuses: ["To do"],
    milestones: ["Beta"],
    pages: ["Home"],
    tickets: [1],
  });
  const problems = problemsOf(
    parsePage("::: callout tone=loud\n::: nope\n:::\n\n::: tabs\n"),
    project,
  );
  expect(problems.map(({ line, rule }) => ({ line, rule }))).toEqual([
    { line: 2, rule: "unknown-block" },
    { line: 5, rule: "unclosed-block" },
    { line: 1, rule: "bad-value" },
  ]);
  expect(savedNotice("Guide", problems)).toBe(
    'page "Guide" saved; 3 problems, the first on line 1',
  );

  const projectProblems = pageProblems(
    "See [[Missing]] and [[#99]].\n\n::ticket-list status=Ghost\n::progress milestone=Gone\n",
    project,
  );
  expect(projectProblems.map(({ line, rule }) => ({ line, rule }))).toEqual([
    { line: 3, rule: "unknown-status" },
    { line: 4, rule: "unknown-milestone" },
    { line: 1, rule: "unknown-page" },
    { line: 1, rule: "unknown-ticket" },
  ]);
  expect(savedNotice("Guide", projectProblems)).toBe(
    'page "Guide" saved; 4 problems, the first on line 1',
  );
});

test("the reader and the save notice count Mermaid problems", () => {
  const edges = "a & b & c & d & e & f & g & h & i & j & k & l & m & n & o";
  const body = [
    "```mermaid",
    "flowchart TD",
    "  A ?? B",
    "```",
    "",
    "```mermaid",
    "flowchart TD",
    `  ${edges} --> p & q & r & s & t & u & v & w & x & y & z & A & B & C`,
    "```",
  ].join("\n");
  const problems = pageProblems(body, pageCheckProject({}));
  expect(problems.map(({ line, rule }) => ({ line, rule }))).toEqual([
    { line: 3, rule: "diagram-syntax" },
    { line: 8, rule: "diagram-too-large" },
  ]);
  expect(savedNotice("Flows", problems)).toBe(
    'page "Flows" saved; 2 problems, the first on line 3',
  );
});
