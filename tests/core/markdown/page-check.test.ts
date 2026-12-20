import { describe, expect, test } from "bun:test";
import { checkDiagram } from "../../../src/core/markdown/diagram/check.ts";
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
  checkPage(parsePage(source), PROJECT, checkDiagram).map(({ line, rule }) => ({ line, rule }));

const mermaid = (...lines: string[]) => ["```mermaid", ...lines, "```"].join("\n");

/** One line with 15 × 14 = 210 edges, past the edge limit. */
const LETTERS = "abcdefghijklmnopqrstuvwxyzABC";
const TOO_MANY_EDGES = `${[...LETTERS.slice(0, 15)].join(" & ")} --> ${[...LETTERS.slice(15)].join(" & ")}`;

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
      "diagram-syntax": {
        bad: `Intro\n\n${mermaid("flowchart TD", "  A ?? B")}\n`,
        line: 5,
        good: `Intro\n\n${mermaid("flowchart TD", "  A --> B")}\n`,
      },
      "diagram-too-large": {
        bad: `Intro\n\n${mermaid("flowchart TD", TOO_MANY_EDGES)}\n`,
        line: 5,
        good: `Intro\n\n${mermaid("flowchart TD", "  a & b --> c & d")}\n`,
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

  test("a page link names the page's path, its folders then its name, ignoring case", () => {
    const project = pageCheckProject({
      pages: [
        "Setup",
        { name: "Install", folder: "guides" },
        { name: "Tune", folder: "guides/deep" },
      ],
    });
    const problems = (source: string) =>
      checkPage(parsePage(source), project, null).map(({ message }) => message);
    expect(problems("[[setup]] [[GUIDES/install]] [[guides/Deep/tune|tuning]]")).toEqual([]);
    expect(problems("[[Install]]\n\n[[deep/Tune]]\n\n[[guides/Setup]]\n\n[[Ghost]]")).toEqual([
      'no page is at "Install"; a page of that name is at "guides/Install"',
      'no page is at "deep/Tune"; a page of that name is at "guides/deep/Tune"',
      'no page is at "guides/Setup"; a page of that name is at "Setup"',
      'no page is at "Ghost"',
    ]);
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
    const problems = checkPage(parsePage(source), PROJECT, null);
    expect(problems).toEqual([
      { line: 1, rule: "missing-attribute", message: '"plan" needs name=<plan>' },
      { line: 2, rule: "unknown-plan", message: 'plan "Ghost" does not exist' },
      { line: 3, rule: "unknown-plan", message: 'plan "launch" does not exist' },
    ]);
    expect(
      checkPage(parsePage(source), pageCheckProject({ milestones: [] }), null).map((p) => p.rule),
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
    expect(checkPage(parsePage(source), pageCheckProject({ statuses: [] }), null)).toEqual([]);
    expect(checkPage(parsePage(source), PROJECT, null)[0]?.message).toBe(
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

describe("checkPage() on Mermaid fences", () => {
  test("a bad line of each drawn kind is diagram-syntax at its page line, with the parser's message", () => {
    const source = [
      "# Diagrams",
      "",
      mermaid("flowchart TD", "  A --> B", "  A ?? B"),
      "",
      mermaid("stateDiagram-v2", "  [*] --> Idle", "  Idle => Busy"),
      "",
      mermaid("C4Context", '  Person(user, "User")', "  Banana"),
      "",
      mermaid("sequenceDiagram", "  Alice->>Bob: Hi", "  Alice says hi"),
      "",
      mermaid("erDiagram", "  CUSTOMER ||--o{ ORDER : places", "  CUSTOMER ||--o{ ORDER"),
      "",
      mermaid("mindmap", "  root", "    a[never closed"),
    ].join("\n");
    expect(checkPage(parsePage(source), PROJECT, checkDiagram)).toEqual([
      {
        line: 6,
        rule: "diagram-syntax",
        message: "this line is not flowchart syntax hacopa reads",
      },
      {
        line: 12,
        rule: "diagram-syntax",
        message: "this line is not state diagram syntax hacopa reads",
      },
      { line: 18, rule: "diagram-syntax", message: "this line is not C4 syntax hacopa reads" },
      {
        line: 24,
        rule: "diagram-syntax",
        message: "this line is not sequence diagram syntax hacopa reads",
      },
      {
        line: 30,
        rule: "diagram-syntax",
        message: "this line is not ER diagram syntax hacopa reads",
      },
      { line: 36, rule: "diagram-syntax", message: "a node's shape is never closed with `]`" },
    ]);
  });

  test("a fence inside a tab is checked", () => {
    const source = [
      "::: tabs",
      "::: tab Flow",
      mermaid("flowchart TD", "  A --> B", "  end"),
      ":::",
      ":::",
    ].join("\n");
    expect(rulesOf(source)).toEqual([{ line: 6, rule: "diagram-syntax" }]);
  });

  test("a fence over a limit is one diagram-too-large on the line that passes it", () => {
    const source = `Intro\n\n${mermaid("flowchart TD", "  A --> B", TOO_MANY_EDGES, "  A ?? B")}\n`;
    expect(checkPage(parsePage(source), PROJECT, checkDiagram)).toEqual([
      {
        line: 6,
        rule: "diagram-too-large",
        message: "more than 200 edges: the diagram is too large to draw",
      },
    ]);
  });

  test("a clean diagram, another Mermaid kind and an empty fence are no problem", () => {
    const source = [
      mermaid("flowchart LR", "  A[Start] --> B{Ready?}", "  B -->|yes| C([Done])"),
      mermaid("pie", '  "Dogs" : 3', "  this is no flowchart"),
      mermaid(),
      mermaid("", "   "),
      "~~~MERMAID",
      "classDiagram",
      "  A ?? B",
      "~~~",
    ].join("\n");
    expect(rulesOf(source)).toEqual([]);
  });

  test("the page's front matter and the fence's own count toward the line", () => {
    const source = [
      "---",
      "title: Flows",
      "---",
      "",
      mermaid("---", "title: Order", "---", "flowchart TD", "  A ?? B"),
    ].join("\n");
    expect(rulesOf(source)).toEqual([{ line: 10, rule: "diagram-syntax" }]);
  });

  test("an uppercase or entity-encoded fence name is read", () => {
    for (const fence of ["```Mermaid", "```&#109;ermaid"]) {
      const source = [fence, "flowchart TD", "  A ?? B", "```"].join("\n");
      expect(rulesOf(source)).toEqual([{ line: 3, rule: "diagram-syntax" }]);
    }
  });

  test("with no checker, a page with a mermaid fence of any kind throws and one without is checked", () => {
    for (const kind of ["flowchart TD", "pie", ""]) {
      const page = parsePage(`Intro\n\n${mermaid(kind)}\n`);
      expect(() => checkPage(page, PROJECT, null)).toThrow(/diagram checker/);
    }
    const prose = parsePage("A mermaid swims.\n\n```ts\nconst mermaid = 1;\n```\n::nope\n");
    expect(checkPage(prose, PROJECT, null).map((problem) => problem.rule)).toEqual([
      "unknown-block",
    ]);
  });
});
