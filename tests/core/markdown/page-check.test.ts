import { describe, expect, test } from "bun:test";
import {
  checkPage,
  PAGE_CHECK_RULES,
  pageCheckProject,
  pageReferences,
} from "../../../src/core/markdown/page-check.ts";
import { parsePage } from "../../../src/core/markdown/segments.ts";

const PROJECT = pageCheckProject({
  statuses: ["Backlog", "To do", "In progress", "Done"],
  pages: ["Setup", "Release plan"],
  tickets: [1, 12],
});

const rulesOf = (source: string) =>
  checkPage(parsePage(source), PROJECT).map(({ line, rule }) => ({ line, rule }));

describe("checkPage()", () => {
  test("every rule has a failing case with its line and a passing counterpart", () => {
    const cases: Record<
      (typeof PAGE_CHECK_RULES)[number],
      { bad: string; line: number; good: string }
    > = {
      "unknown-block": {
        bad: "Intro\n\n::plan Release\n",
        line: 3,
        good: "Intro\n\n::progress\n",
      },
      "stray-close": {
        bad: "Line 1\n:::\n",
        line: 2,
        good: "::: callout\nLine 1\n:::\n",
      },
      "unclosed-block": {
        bad: "Intro\n::: callout\nBody\n",
        line: 2,
        good: "Intro\n::: callout\nBody\n:::\n",
      },
      "unclosed-fence": {
        bad: "Intro\n```ts\nconst x = 1;\n",
        line: 2,
        good: "Intro\n```ts\nconst x = 1;\n```\n",
      },
      "unclosed-html": {
        bad: "Intro\n<!-- open\n",
        line: 2,
        good: "Intro\n<!-- closed -->\n",
      },
      "too-deep": {
        bad: `${"> ".repeat(101)}deep\n`,
        line: 1,
        good: `${"> ".repeat(10)}ok\n`,
      },
      "unknown-attribute": {
        bad: "::: callout size=big\n:::\n",
        line: 1,
        good: "::: callout tone=tip\n:::\n",
      },
      "bad-value": {
        bad: "::ticket-table columns=id,id\n",
        line: 1,
        good: "::ticket-table columns=id,title\n",
      },
      "misplaced-block": {
        bad: "::: tabs\nLoose\n:::\n",
        line: 2,
        good: "::: tabs\n::: tab One\nLoose\n:::\n:::\n",
      },
      "unknown-status": {
        bad: '\n::ticket-list status="No such"\n',
        line: 2,
        good: '\n::ticket-list status="in progress"\n',
      },
      "unknown-page": {
        bad: "Line 1\n\nSee [[Missing]] here.\n",
        line: 3,
        good: "Line 1\n\nSee [[setup|the guide]] here.\n",
      },
      "unknown-ticket": {
        bad: "Line 1\n\nSee [[#999]] here.\n",
        line: 3,
        good: "Line 1\n\nSee [[#012|the fix]] here.\n",
      },
    };

    for (const rule of PAGE_CHECK_RULES) {
      const { bad, line, good } = cases[rule];
      expect(rulesOf(bad)).toEqual([{ line, rule }]);
      expect(rulesOf(good)).toEqual([]);
    }
  });

  test("order is parser problems, block spec problems, unknown statuses, then broken links", () => {
    const source = [
      "See [[Missing]] and [[#99]].",
      '::ticket-list status="Ghost" bogus=1',
      "::nope",
    ].join("\n");
    expect(rulesOf(source)).toEqual([
      { line: 3, rule: "unknown-block" },
      { line: 2, rule: "unknown-attribute" },
      { line: 2, rule: "unknown-status" },
      { line: 1, rule: "unknown-page" },
      { line: 1, rule: "unknown-ticket" },
    ]);
  });

  test("pageReferences reports only what the page actually references", () => {
    expect(pageReferences(parsePage("# Plain\n\nNothing here.\n"))).toEqual({
      hasStatus: false,
      hasPageLink: false,
      ticketIds: new Set(),
    });
    expect(
      pageReferences(
        parsePage('::progress status="To do"\n\nSee [[Setup]] and [[#12]] and [[#012]].\n'),
      ),
    ).toEqual({
      hasStatus: true,
      hasPageLink: true,
      ticketIds: new Set([12]),
    });
  });

  test("broken wiki links in multi-line paragraphs, hard breaks, raw HTML and list items report their exact line", () => {
    const source = [
      "First line of paragraph",
      "second line with [[MissingA]]",
      "third line with hard break\\",
      "fourth line with [[#999]]",
      "",
      "- list item line 6",
      "  continuation line 7 with [[MissingB]]",
      "",
      "Before <span",
      '  class="x">after [[MissingC]]</span>',
    ].join("\n");
    expect(rulesOf(source)).toEqual([
      { line: 2, rule: "unknown-page" },
      { line: 4, rule: "unknown-ticket" },
      { line: 7, rule: "unknown-page" },
      { line: 10, rule: "unknown-page" },
    ]);
  });
});
