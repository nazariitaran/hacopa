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
  milestones: ["Beta", "Release 1"],
  plans: ["Launch plan"],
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
        bad: "Intro\n\n::graph Release\n",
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
      "missing-attribute": {
        bad: "Intro\n\n::plan Launch plan\n",
        line: 3,
        good: 'Intro\n\n::plan name="Launch plan"\n',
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
      "unknown-milestone": {
        bad: '\n\n::ticket-table milestone="No such"\n',
        line: 3,
        good: '\n\n::ticket-table milestone="release 1"\n',
      },
      "unknown-plan": {
        bad: "\n::plan name=Ghost\n",
        line: 2,
        good: '\n::plan name="LAUNCH PLAN"\n',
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

  test("reports parser, block spec, project reference and link problems together", () => {
    const source = [
      "See [[Missing]] and [[#99]].",
      "::plan name=Gone",
      '::progress milestone="Gone"',
      '::ticket-list status="Ghost" bogus=1',
      "::nope",
      "::plan",
    ].join("\n");
    const byLineAndRule = (items: { line: number; rule: string }[]) =>
      [...items].sort((a, b) => a.line - b.line || a.rule.localeCompare(b.rule));
    expect(byLineAndRule(rulesOf(source))).toEqual(
      byLineAndRule([
        { line: 1, rule: "unknown-page" },
        { line: 1, rule: "unknown-ticket" },
        { line: 2, rule: "unknown-plan" },
        { line: 3, rule: "unknown-milestone" },
        { line: 4, rule: "unknown-attribute" },
        { line: 4, rule: "unknown-status" },
        { line: 5, rule: "unknown-block" },
        { line: 6, rule: "missing-attribute" },
      ]),
    );
  });

  test("pageReferences reports only what the page actually references", () => {
    expect(pageReferences(parsePage("# Plain\n\nNothing here.\n"))).toEqual({
      hasStatus: false,
      hasMilestone: false,
      hasPlan: false,
      hasPageLink: false,
      ticketIds: new Set(),
    });
    expect(
      pageReferences(
        parsePage('::progress status="To do"\n\nSee [[Setup]] and [[#12]] and [[#012]].\n'),
      ),
    ).toEqual({
      hasStatus: true,
      hasMilestone: false,
      hasPlan: false,
      hasPageLink: true,
      ticketIds: new Set([12]),
    });
    expect(pageReferences(parsePage("::ticket-list milestone=Beta\n")).hasMilestone).toBe(true);
    expect(pageReferences(parsePage("::plan name=Launch\n")).hasPlan).toBe(true);
    expect(pageReferences(parsePage("::plan Launch\n")).hasPlan).toBe(false);
  });

  test("a plan without a name is missing-attribute, and an unknown one says which; neither checked without the list", () => {
    const source = ["::plan", "::plan name=Ghost", "::plan name=launch PLAN"].join("\n");
    const problems = checkPage(parsePage(source), PROJECT);
    expect(problems).toEqual([
      { line: 1, rule: "missing-attribute", message: '"plan" needs name=<plan>' },
      { line: 2, rule: "unknown-plan", message: 'plan "Ghost" does not exist' },
      { line: 3, rule: "unknown-plan", message: 'plan "launch" does not exist' },
    ]);
    expect(
      checkPage(parsePage(source), pageCheckProject({ milestones: [] })).map((p) => p.rule),
    ).toEqual(["missing-attribute"]);
  });

  test("a milestone matches ignoring case on every ticket block, and is unchecked without the list", () => {
    const source = [
      "::ticket-list milestone=beta",
      "::ticket-table milestone=BETA",
      "::progress milestone=Beta",
      "::ticket-list milestone=Gamma",
      "::ticket-table milestone=Gamma",
      "::progress milestone=Gamma",
    ].join("\n");
    expect(rulesOf(source)).toEqual([
      { line: 4, rule: "unknown-milestone" },
      { line: 5, rule: "unknown-milestone" },
      { line: 6, rule: "unknown-milestone" },
    ]);
    expect(checkPage(parsePage(source), pageCheckProject({ statuses: [] }))).toEqual([]);
    expect(checkPage(parsePage(source), PROJECT)[0]?.message).toBe(
      'milestone "Gamma" does not exist',
    );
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
