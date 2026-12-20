import { describe, expect, test } from "bun:test";
import type { TicketComment } from "../../../../src/core/entities/comment.ts";
import type { MilestoneRecord } from "../../../../src/core/entities/milestone.ts";
import type { PlanRecord } from "../../../../src/core/entities/plan.ts";
import type { StatusRecord } from "../../../../src/core/entities/status.ts";
import type { TicketRecord } from "../../../../src/core/entities/ticket.ts";
import { checkDiagram } from "../../../../src/core/markdown/diagram/check.ts";
import { mermaidFences } from "../../../../src/core/markdown/diagram/fences.ts";
import {
  exportMarkdown,
  exportTicketMarkdown,
} from "../../../../src/core/markdown/export/export.ts";
import {
  exportRequirements,
  mergeExportRequirements,
} from "../../../../src/core/markdown/export/requirements.ts";
import { parsePage } from "../../../../src/core/markdown/segments.ts";

function ticket(partial: Partial<TicketRecord> & { id: number; title: string }): TicketRecord {
  return {
    description: null,
    status: "To do",
    category: "unstarted",
    tags: [],
    assignee: null,
    milestone: null,
    dependsOn: [],
    created: "2026-11-20T10:00:00.000Z",
    updated: "2026-11-23T14:05:00.000Z",
    etag: "abc123",
    ...partial,
  };
}

const STATUSES: StatusRecord[] = [
  { id: 1, name: "Backlog", category: "backlog", position: 0, isStarting: false, isFixed: true },
  { id: 2, name: "To do", category: "unstarted", position: 1, isStarting: true, isFixed: false },
  {
    id: 3,
    name: "In progress",
    category: "started",
    position: 2,
    isStarting: false,
    isFixed: false,
  },
  { id: 4, name: "Done", category: "complete", position: 3, isStarting: false, isFixed: false },
];

const MILESTONES: MilestoneRecord[] = [
  {
    id: 1,
    name: "Alpha",
    description: null,
    date: "2026-12-01",
    position: 0,
    tickets: 2,
    complete: 1,
    etag: "m11111",
  },
  {
    id: 2,
    name: "Beta",
    description: null,
    date: "2027-01-15",
    position: 1,
    tickets: 1,
    complete: 0,
    etag: "m22222",
  },
];

const TICKETS: TicketRecord[] = [
  ticket({
    id: 1,
    title: "Parse CLI flags",
    status: "Done",
    category: "complete",
    tags: ["cli"],
    assignee: "ada",
    milestone: "Alpha",
    updated: "2026-11-21T09:00:00.000Z",
  }),
  ticket({
    id: 2,
    title: "Write | help",
    status: "In progress",
    category: "started",
    tags: ["cli", "docs"],
    assignee: "grace",
    milestone: "Alpha",
    dependsOn: [1],
    updated: "2026-11-24T12:30:00.000Z",
  }),
  ticket({
    id: 3,
    title: "Ship release",
    status: "To do",
    category: "unstarted",
    tags: ["release"],
    assignee: null,
    milestone: "Beta",
    dependsOn: [1, 2],
    updated: "2026-11-22T08:15:00.000Z",
  }),
];

describe("source preservation", () => {
  test("preserves ordinary markdown, front matter, code fences and link definitions verbatim", () => {
    const source = [
      "---",
      "title: Guide",
      "---",
      "",
      "# Guide",
      "",
      "See [the spec][s], **bold**, *italic*, ~~old~~, and `code`.",
      "",
      "- [x] Done",
      "- [ ] Todo",
      "",
      "```ts",
      "::: callout",
      "::ticket-list",
      "[[#1]]",
      "```",
      "",
      "[s]: https://commonmark.org",
    ].join("\n");

    expect(exportMarkdown(source, { tickets: TICKETS })).toBe(source);
  });

  test("handles UTF-8 BOM, CRLF, front-matter-only pages, and ANSI sanitization", () => {
    expect(exportMarkdown("\uFEFF---\r\nkind: note\r\n---\r\n")).toBe("---\nkind: note\n---");
    expect(exportMarkdown("\uFEFFHello \x1b[31mworld\x1b[0m\r\n\r\nNext")).toBe(
      "Hello world\n\nNext",
    );
    expect(exportMarkdown("")).toBe("");
    expect(exportMarkdown("   \n\n  ")).toBe("");
  });
});

describe("container blocks (:::)", () => {
  test("transforms callout tones to GFM alerts with optional bold title", () => {
    const source = [
      "::: callout",
      "Default note.",
      ":::",
      "",
      "::: callout tone=tip Pro tip",
      "Use `--json`.",
      ":::",
      "",
      "::: callout tone=warning Freeze",
      "Only blockers land.",
      "",
      "Second paragraph.",
      ":::",
      "",
      "::: callout tone=danger",
      "Drops data.",
      ":::",
    ].join("\n");

    expect(exportMarkdown(source)).toBe(
      [
        "> [!NOTE]",
        "> Default note.",
        "",
        "> [!TIP]",
        "> **Pro tip**",
        ">",
        "> Use `--json`.",
        "",
        "> [!WARNING]",
        "> **Freeze**",
        ">",
        "> Only blockers land.",
        ">",
        "> Second paragraph.",
        "",
        "> [!CAUTION]",
        "> Drops data.",
      ].join("\n"),
    );
  });

  test("transforms details into HTML details/summary with open attribute, empty body and escaping", () => {
    const source = [
      "::: details Why <this> & that",
      "Hidden body.",
      ":::",
      "",
      "::: details open=yes",
      "Open default title.",
      ":::",
      "",
      "::: details Empty",
      ":::",
    ].join("\n");

    expect(exportMarkdown(source)).toBe(
      [
        "<details>",
        "<summary>Why &lt;this&gt; &amp; that</summary>",
        "",
        "Hidden body.",
        "",
        "</details>",
        "",
        "<details open>",
        "<summary>Details</summary>",
        "",
        "Open default title.",
        "",
        "</details>",
        "",
        "<details>",
        "<summary>Empty</summary>",
        "</details>",
      ].join("\n"),
    );
  });

  test("transforms tabs into contextual subheadings, handles misplaced children and stray tabs", () => {
    const source = [
      "## Architecture",
      "",
      "::: tabs",
      "Loose misplaced text.",
      "::: tab Overview",
      "Summary text.",
      ":::",
      "::: tab",
      "Second tab body.",
      ":::",
      ":::",
      "",
      "::: tab Stray",
      "### Inner heading",
      ":::",
    ].join("\n");

    expect(exportMarkdown(source)).toBe(
      [
        "## Architecture",
        "",
        "### Overview",
        "",
        "Summary text.",
        "",
        "### Tab 2",
        "",
        "Second tab body.",
        "",
        "Loose misplaced text.",
        "",
        "### Stray",
        "",
        "### Inner heading",
      ].join("\n"),
    );
  });

  test("isolates heading levels inside callout, details, stray tab, tabs, and columns", () => {
    const source = [
      "# Top",
      "",
      "::: details Deep details",
      "#### Heading inside details",
      ":::",
      "",
      "::: callout",
      "##### Heading inside callout",
      ":::",
      "",
      "::: tabs",
      "::: tab Still H2",
      "Body.",
      ":::",
      ":::",
    ].join("\n");

    expect(exportMarkdown(source)).toContain("## Still H2");
  });

  test("clamps tab headings to h2..h6 and restores outer heading level after tabs", () => {
    const topTabs = ["::: tabs", "::: tab First", "Body.", ":::", ":::"].join("\n");
    expect(exportMarkdown(topTabs)).toBe("## First\n\nBody.");

    const deep = ["###### Deep", "", "::: tabs", "::: tab Clamped", "Body.", ":::", ":::"].join(
      "\n",
    );
    expect(exportMarkdown(deep)).toBe("###### Deep\n\n###### Clamped\n\nBody.");
  });

  test("linearizes columns sequentially, renders titled/misplaced columns, and isolates heading levels", () => {
    const source = [
      "# Release",
      "",
      "::: columns",
      "Loose text.",
      "::: column",
      "## Goals",
      "",
      "- Fast",
      ":::",
      "::: column Right",
      "::: tabs",
      "::: tab Scope",
      "Still h2.",
      ":::",
      ":::",
      ":::",
      ":::",
    ].join("\n");

    expect(exportMarkdown(source)).toBe(
      [
        "# Release",
        "",
        "## Goals",
        "",
        "- Fast",
        "",
        "**Right**",
        "",
        "## Scope",
        "",
        "Still h2.",
        "",
        "Loose text.",
      ].join("\n"),
    );
  });

  test("handles nested containers (details inside callout)", () => {
    const source = [
      "::: callout tone=warning Risks",
      "::: details Migration details",
      "Check backups.",
      ":::",
      ":::",
    ].join("\n");

    expect(exportMarkdown(source)).toBe(
      [
        "> [!WARNING]",
        "> **Risks**",
        ">",
        "> <details>",
        "> <summary>Migration details</summary>",
        ">",
        "> Check backups.",
        ">",
        "> </details>",
      ].join("\n"),
    );
  });

  test("keeps adjacent blocks separate when dropping stray ::: and renders unclosed blocks cleanly", () => {
    const separated = ["Paragraph 1", ":::", "Paragraph 2", ":::", "---"].join("\n");
    expect(exportMarkdown(separated)).toBe("Paragraph 1\n\nParagraph 2\n\n---");

    const unclosed = ["Before.", "", ":::", "", "::: callout", "Unclosed note."].join("\n");
    expect(exportMarkdown(unclosed)).toBe(
      ["Before.", "", "> [!NOTE]", "> Unclosed note."].join("\n"),
    );
  });
});

describe("dynamic blocks (::)", () => {
  test("executes ::ticket-list with filters, limit and empty state, ignoring block title", () => {
    const all = exportMarkdown("::ticket-list Ignored title", { tickets: TICKETS });
    expect(all).toBe(
      [
        "- [x] #1 Parse CLI flags *(Done)* ada",
        "- [ ] #2 Write | help *(In progress)* grace",
        "- [ ] #3 Ship release *(To do)*",
      ].join("\n"),
    );

    const limited = exportMarkdown("::ticket-list tag=cli limit=1", { tickets: TICKETS });
    expect(limited).toBe(["- [x] #1 Parse CLI flags *(Done)* ada", "", "*and 1 more*"].join("\n"));

    const empty = exportMarkdown('::ticket-list status="Missing"', { tickets: TICKETS });
    expect(empty).toBe("*No tickets*");
  });

  test("executes ::ticket-table with columns, sorting by status/milestone/updated, desc, limit and \\| escaping", () => {
    const ticketsWithSlashPipe = [
      ...TICKETS,
      ticket({
        id: 4,
        title: "Keep \\| literal",
        status: "To do",
        category: "unstarted",
        milestone: null,
        updated: "2026-11-25T00:00:00.000Z",
      }),
    ];

    const byStatus = exportMarkdown(
      "::ticket-table columns=id,title,status,milestone,tags,assignee,updated sort=status desc=yes limit=2 All work",
      { tickets: TICKETS, statuses: STATUSES, milestones: MILESTONES },
    );
    expect(byStatus).toBe(
      [
        "| # | Title | Status | Milestone | Tags | Assignee | Updated |",
        "| ---: | :--- | :--- | :--- | :--- | :--- | :--- |",
        "| #1 | Parse CLI flags | Done | Alpha | cli | ada | 2026-11-21 |",
        "| #2 | Write \\| help | In progress | Alpha | cli, docs | grace | 2026-11-24 |",
        "",
        "*and 1 more*",
      ].join("\n"),
    );

    const byUpdated = exportMarkdown("::ticket-table columns=id,title sort=updated limit=1", {
      tickets: ticketsWithSlashPipe,
    });
    expect(byUpdated).toContain("| #4 | Keep \\\\\\| literal |");
    // Verify the exported GFM table parses back with exact 2 columns.
    const parsedTable = parsePage(byUpdated).nodes[0];
    expect(parsedTable?.kind === "markdown" && parsedTable.blocks[0]?.kind === "table").toBe(true);
    if (parsedTable?.kind === "markdown" && parsedTable.blocks[0]?.kind === "table") {
      expect(parsedTable.blocks[0].rows[0]?.length).toBe(2);
    }

    const byMilestone = exportMarkdown("::ticket-table columns=id,milestone sort=milestone", {
      tickets: ticketsWithSlashPipe,
      milestones: MILESTONES,
    });
    expect(byMilestone.indexOf("#1")).toBeLessThan(byMilestone.indexOf("#3"));
    expect(byMilestone.indexOf("#3")).toBeLessThan(byMilestone.indexOf("#4"));
  });

  test("executes ::progress with unicode bar and percentage, ignoring block title", () => {
    const md = exportMarkdown("::progress milestone=alpha Release progress", { tickets: TICKETS });
    expect(md).toBe("`██████████░░░░░░░░░░` **1 of 2 done (50%)**");

    expect(exportMarkdown("::progress tag=none", { tickets: TICKETS })).toBe("*No tickets*");
  });

  test("executes ::plan as Mermaid flowchart LR with lanes, no lanes, empty plan, and special chars", () => {
    const specialTickets = [
      ...TICKETS,
      ticket({
        id: 4,
        title: '100%% <script>"&"</script>',
        status: "To do",
        category: "unstarted",
        assignee: 'a%%"<b>',
        dependsOn: [2],
      }),
    ];
    const plan: PlanRecord = {
      id: 1,
      name: "Launch",
      description: null,
      lanes: "assignee",
      filter: "id in (2, 3, 4)",
      missing: [],
      tickets: 3,
      complete: 0,
      etag: "p11111",
    };

    const md = exportMarkdown("::plan name=launch", { tickets: specialTickets, plans: [plan] });
    expect(md).toContain("**Launch** (0 of 3 complete)");
    expect(md).toContain("```mermaid");
    expect(md).toContain("flowchart LR");
    expect(md).toContain('subgraph lane_0["a&#37;&#37;&quot;&lt;b&gt;"]');
    expect(md).toContain('t1(["● #1 Parse CLI flags (outside)"])');
    expect(md).toContain('t4["⊘ #4 100&#37;&#37; &lt;script&gt;&quot;&amp;&quot;&lt;/script&gt;"]');
    expect(md).toContain("t1 -.-> t2");
    expect(md).toContain("t2 --> t3");

    // Verify the generated Mermaid fence parses cleanly with hacopa's own diagram checker.
    const fences = mermaidFences(parsePage(md));
    expect(fences).toHaveLength(1);
    expect(checkDiagram(fences[0]?.source ?? "").problems).toEqual([]);

    // Plan with lanes: "none" omits subgraphs.
    const flatPlan: PlanRecord = {
      ...plan,
      lanes: "none",
      filter: "id in (1, 2)",
    };
    const flatMd = exportMarkdown("::plan name=launch", { tickets: TICKETS, plans: [flatPlan] });
    expect(flatMd).not.toContain("subgraph");
    expect(flatMd).toContain("t1 --> t2");

    // Empty plan.
    const emptyPlan: PlanRecord = { ...plan, filter: "id = 999" };
    expect(exportMarkdown("::plan name=launch", { tickets: TICKETS, plans: [emptyPlan] })).toBe(
      "**Launch**\n\n*The plan holds no tickets.*",
    );
  });

  test("renders warning callouts for missing ::plan name or unknown plan", () => {
    expect(exportMarkdown("::plan")).toBe("> [!WARNING]\n> `::plan` needs `name=<plan>`.");
    expect(exportMarkdown("::plan name=Ghost", { plans: [] })).toBe(
      '> [!WARNING]\n> Plan "Ghost" does not exist.',
    );
  });
});

describe("wiki links ([[...]])", () => {
  test("resolves bare/labelled links and preserves code, escapes, URLs, images, short comments, and blockquote tags", () => {
    const source = [
      "See [[#1]], [[#1|the parser]], [[#99]], [[guides/Install]], and [[guides/Install|install guide]].",
      "",
      "Keep `[[#1]]`, \\[[#1]], [docs](https://example.com/[[#1]]), and <https://example.com/[[#1]]>.",
      "",
      "Image ![See [[#1]]](https://example.com/[[#2]]) and short <!--> [[#1]] <!---> [[#1]].",
      "",
      "> Multi-line [link](https://example.com",
      '> "[[#1]]") and <a',
      '> href="[[#1]]">x</a>.',
    ].join("\n");

    expect(exportMarkdown(source, { tickets: TICKETS })).toBe(
      [
        "See #1 Parse CLI flags, the parser, #99, guides/Install, and install guide.",
        "",
        "Keep `[[#1]]`, \\[[#1]], [docs](https://example.com/[[#1]]), and <https://example.com/[[#1]]>.",
        "",
        "Image ![See #1 Parse CLI flags](https://example.com/[[#2]]) and short <!--> #1 Parse CLI flags <!---> #1 Parse CLI flags.",
        "",
        "> Multi-line [link](https://example.com",
        '> "[[#1]]") and <a',
        '> href="[[#1]]">x</a>.',
      ].join("\n"),
    );
  });

  test("respects GFM table cell boundaries, \\| wiki-link separators, and per-cell backticks", () => {
    const source = [
      "| A | B | C |",
      "| --- | --- | --- |",
      "| [[#1 | not a link]] | x |",
      "| [[#1\\|labelled]] | [[#2]] | `a | [[#1]] | b` |",
    ].join("\n");

    expect(exportMarkdown(source, { tickets: TICKETS })).toBe(
      [
        "| A | B | C |",
        "| --- | --- | --- |",
        "| [[#1 | not a link]] | x |",
        "| labelled | #2 Write \\| help | `a | #1 Parse CLI flags | b` |",
      ].join("\n"),
    );

    // Requirements scanner also respects table cell boundaries and \| labels.
    expect(
      exportRequirements("| [[#1\\|labelled]] | [[#2 | split]] | [[#3]] |\n| --- | --- | --- |"),
    ).toEqual({
      needsTickets: false,
      needsStatuses: false,
      needsMilestones: false,
      needsPlans: false,
      ticketIds: new Set([3]),
    });
  });

  test("merges both data.tickets and data.ticketsById in exportMarkdown", () => {
    const extra = new Map([[9, ticket({ id: 9, title: "Extra" })]]);
    expect(exportMarkdown("[[#1]] and [[#9]]", { tickets: TICKETS, ticketsById: extra })).toBe(
      "#1 Parse CLI flags and #9 Extra",
    );
  });

  test("handles hostile scanner inputs in linear time", () => {
    const cases = [
      `${"` ".repeat(5000)}[[#1]]`,
      `${Array.from({ length: 400 }, (_, i) => "`".repeat(i + 1)).join(" ")} [[#1]]`,
      `${"<".repeat(20_000)}[[#1]]`,
      `x ${"<!--".repeat(10_000)}[[#1]]`,
      `x ${'<a b="'.repeat(10_000)}[[#1]]`,
      `${'[a](b "'.repeat(10_000)}[[#1]]`,
    ];
    for (const input of cases) {
      const out = exportMarkdown(input, { tickets: TICKETS });
      expect(out.endsWith("#1 Parse CLI flags")).toBe(true);
    }
  });
});

describe("exportRequirements", () => {
  test("reports only the datasets a document actually needs", () => {
    expect(exportRequirements("# Plain\n\nJust markdown.")).toEqual({
      needsTickets: false,
      needsStatuses: false,
      needsMilestones: false,
      needsPlans: false,
      ticketIds: new Set(),
    });

    const withBareAndLabelled = exportRequirements("See [[#1]] and [[#2|custom]] and `[[#3]]`.");
    expect(withBareAndLabelled).toEqual({
      needsTickets: false,
      needsStatuses: false,
      needsMilestones: false,
      needsPlans: false,
      ticketIds: new Set([1]),
    });

    const withTable = exportRequirements("::ticket-table sort=milestone");
    expect(withTable).toEqual({
      needsTickets: true,
      needsStatuses: false,
      needsMilestones: true,
      needsPlans: false,
      ticketIds: new Set(),
    });

    const merged = mergeExportRequirements([withBareAndLabelled, withTable], [4, 5]);
    expect(merged.needsTickets).toBe(true);
    expect(merged.needsMilestones).toBe(true);
    expect([...merged.ticketIds].sort()).toEqual([1, 4, 5]);
  });
});

describe("exportTicketMarkdown", () => {
  test("exports ticket metadata table, transformed description, comments and closes unclosed fences/HTML", () => {
    const item = ticket({
      id: 3,
      title: "Ship release",
      description: [
        "Follow [[#1]] before shipping.",
        "",
        "::: callout tone=tip",
        "Run checks first.",
        ":::",
        "",
        "```sh",
        "bun run check",
      ].join("\n"),
      status: "To do",
      category: "unstarted",
      assignee: "ada",
      milestone: "Beta",
      tags: ["release"],
      dependsOn: [1, 2],
    });
    const comments: TicketComment[] = [
      {
        id: 1,
        ticketId: 3,
        author: "grace",
        body: "Blocked on [[#2]] for now.\n\n<!-- unclosed note",
        created: "2026-11-24T15:30:00.000Z",
      },
      {
        id: 2,
        ticketId: 3,
        author: null,
        body: "::: tabs\n::: tab Details\nStill visible after comment 1.\n:::\n:::",
        created: "2026-11-24T16:00:00.000Z",
      },
    ];

    const md = exportTicketMarkdown(item, comments, { tickets: TICKETS });
    expect(md).toContain("```sh\nbun run check\n```\n\n## Comments");
    expect(md).toContain("<!-- unclosed note\n-->\n\n### Anonymous — 2026-11-24 16:00 UTC");
    expect(md).toContain("#### Details\n\nStill visible after comment 1.");
  });

  test("exports a minimal ticket with no optional fields, description or comments", () => {
    const minimal = ticket({ id: 5, title: "Minimal" });
    expect(exportTicketMarkdown(minimal, [])).toBe(
      [
        "# #5 Minimal",
        "",
        "| Field | Value |",
        "| :--- | :--- |",
        "| Status | To do (unstarted) |",
        "| Created | 2026-11-20 |",
        "| Updated | 2026-11-23 |",
      ].join("\n"),
    );
  });
});
