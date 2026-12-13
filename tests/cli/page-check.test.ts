import { describe, expect, test } from "bun:test";
import { PAGE_CHECK_RULES, type PageCheckRule } from "../../src/core/markdown/page-check.ts";
import SYNTAX_REFERENCE from "../../src/core/markdown/syntax.md" with { type: "text" };
import { createTicket } from "../../src/service/tickets.ts";
import { freshHome, workFolder } from "../workspace.ts";
import {
  databaseHash,
  expectOutcome,
  loggedText,
  newProject,
  ok,
  oneDocument,
  type Place,
  run,
  withHandle,
} from "./project-calls.ts";

const mermaid = (...lines: string[]) => `${["```mermaid", ...lines, "```"].join("\n")}\n`;

/** One line with 15 × 14 = 210 edges, past the edge limit. */
const LETTERS = "abcdefghijklmnopqrstuvwxyzABC";
const TOO_MANY_EDGES = `${[...LETTERS.slice(0, 15)].join(" & ")} --> ${[...LETTERS.slice(15)].join(" & ")}`;

async function projectWithFixture(): Promise<Place> {
  const place = await newProject();
  ok(await run(["ticket", "create", "--title", "Release", "--json"], place));
  ok(await run(["milestone", "create", "Beta", "--json"], place));
  ok(await run(["plan", "create", "Launch", "--filter", "id = 1", "--json"], place));
  ok(await run(["page", "create", "Setup", "--body", "-", "--json"], place, "# Setup\n\nReady.\n"));
  return place;
}

describe("hacopa page check", () => {
  test("every rule has a failing case naming rule and line, and a passing page", async () => {
    const place = await projectWithFixture();
    const cases: Record<PageCheckRule, { bad: string; line: number; good: string }> = {
      "unknown-block": { bad: "Intro\n::graph Release\n", line: 2, good: "Intro\n::progress\n" },
      "stray-close": { bad: "Text\n:::\n", line: 2, good: "::: callout\nText\n:::\n" },
      "unclosed-block": { bad: "Text\n::: callout\nHi\n", line: 2, good: "::: callout\nHi\n:::\n" },
      "unclosed-fence": {
        bad: "Text\n```ts\nconst x = 1;\n",
        line: 2,
        good: "```ts\nconst x = 1;\n```\n",
      },
      "unclosed-html": { bad: "Text\n<!-- open\n", line: 2, good: "<!-- closed -->\n" },
      "too-deep": { bad: `${"> ".repeat(101)}x\n`, line: 1, good: `${"> ".repeat(5)}x\n` },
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
        bad: "Text\n::plan Launch\n",
        line: 2,
        good: "Text\n::plan name=Launch\n",
      },
      "misplaced-block": {
        bad: "::: tabs\nLoose\n:::\n",
        line: 2,
        good: "::: tabs\n::: tab A\nLoose\n:::\n:::\n",
      },
      "diagram-syntax": {
        bad: `Text\n${mermaid("sequenceDiagram", "Alice says hi")}`,
        line: 4,
        good: `Text\n${mermaid("sequenceDiagram", "Alice->>Bob: Hi")}`,
      },
      "diagram-too-large": {
        bad: `Text\n${mermaid("flowchart TD", TOO_MANY_EDGES)}`,
        line: 4,
        good: `Text\n${mermaid("flowchart TD", "a & b --> c")}`,
      },
      "unknown-status": {
        bad: '\n::ticket-list status="Missing"\n',
        line: 2,
        good: '\n::ticket-list status="To do"\n',
      },
      "unknown-milestone": {
        bad: "\n::progress milestone=Gamma\n",
        line: 2,
        good: "\n::progress milestone=beta\n",
      },
      "unknown-plan": {
        bad: "\n\n::plan name=Ghost\n",
        line: 3,
        good: "\n\n::plan name=launch\n",
      },
      "unknown-page": {
        bad: "Line 1\n\nSee [[Missing]].\n",
        line: 3,
        good: "Line 1\n\nSee [[setup]].\n",
      },
      "unknown-ticket": {
        bad: "Line 1\n\nSee [[#999]].\n",
        line: 3,
        good: "Line 1\n\nSee [[#1]].\n",
      },
    };

    for (const rule of PAGE_CHECK_RULES) {
      const { bad, line, good } = cases[rule];
      const badRes = await run(["page", "check", "--body", "-", "--json"], place, bad);
      expect(badRes.exitCode).toBe(1);
      expect(badRes.stdout).toBe("");
      const error = oneDocument(badRes.stderr) as {
        error: {
          code: string;
          details: {
            rule: string;
            problems: { page: string | null; line: number; rule: string }[];
          };
        };
      };
      expect(error.error.code).toBe("validation");
      expect(error.error.details.rule).toBe("page-problems");
      expect(error.error.details.problems).toEqual([
        expect.objectContaining({ page: null, line, rule }),
      ]);

      const goodRes = await run(["page", "check", "--body", "-", "--json"], place, good);
      expect(ok(goodRes)).toEqual({ pages: 1, problems: [] });
    }
  });

  test("checks a named page, every page, and --body - without saving", async () => {
    const place = await projectWithFixture();
    const before = databaseHash(place.home);

    // Clean named page
    const namedJson = await run(["page", "check", "setup", "--json"], place);
    expect(ok(namedJson)).toEqual({ pages: 1, problems: [] });
    const namedText = await run(["page", "check", "setup"], place);
    expect(namedText.exitCode).toBe(0);
    expect(namedText.stdout).toBe("checked page Setup; no problems\n");

    // --body - does not write to the database
    const bodyOk = await run(
      ["page", "check", "--body", "-"],
      place,
      "See [[Setup]] and [[#1]].\n",
    );
    expect(bodyOk.exitCode).toBe(0);
    expect(bodyOk.stdout).toBe("checked 1 body; no problems\n");
    expect(databaseHash(place.home)).toBe(before);

    // Whole-project check on clean 1-page project
    const allOk = await run(["page", "check", "--json"], place);
    expect(ok(allOk)).toEqual({ pages: 1, problems: [] });
    const allOkText = await run(["page", "check"], place);
    expect(allOkText.exitCode).toBe(0);
    expect(allOkText.stdout).toBe("checked 1 page; no problems\n");

    // Add a page with two problems
    ok(
      await run(
        ["page", "create", "Broken", "--body", "-", "--json"],
        place,
        "::: callout tone=loud\nSee [[Ghost]].\n:::\n",
      ),
    );
    const brokenJson = await run(["page", "check", "Broken", "--json"], place);
    expect(brokenJson.exitCode).toBe(1);
    expect(oneDocument(brokenJson.stderr)).toMatchObject({
      error: {
        code: "validation",
        details: {
          rule: "page-problems",
          problems: [
            { page: "Broken", line: 1, rule: "bad-value" },
            { page: "Broken", line: 2, rule: "unknown-page" },
          ],
        },
      },
    });
    const brokenText = await run(["page", "check", "Broken"], place);
    expect(brokenText.exitCode).toBe(1);
    expect(brokenText.stdout).toBe("");
    expect(brokenText.stderr).toMatch(/^hacopa: [^\n]+\n$/);

    // Whole-project check reports problems from Broken
    const allBad = await run(["page", "check", "--json"], place);
    expect(allBad.exitCode).toBe(1);
    const allErr = oneDocument(allBad.stderr) as {
      error: { details: { problems: { page: string }[] } };
    };
    expect(allErr.error.details.problems.map((p) => p.page)).toEqual(["Broken", "Broken"]);
  });

  test("a page link names a nested page by its path, and the problem says where a page of that name is", async () => {
    const place = await newProject();
    ok(await run(["page-folder", "create", "guides/deep", "--json"], place));
    ok(await run(["page", "create", "Install", "--folder", "guides/deep", "--json"], place));
    ok(await run(["page", "create", "Index", "--json"], place));
    const clean = await run(
      ["page", "check", "--body", "-", "--json"],
      place,
      "See [[Guides/Deep/install]] and [[index]].\n",
    );
    expect(ok(clean)).toEqual({ pages: 1, problems: [] });
    const bare = await run(["page", "check", "--body", "-"], place, "See [[Install]].\n");
    expect(bare.exitCode).toBe(1);
    expect(bare.stderr).toBe(
      'hacopa: 1 problem, first at line 1 (unknown-page): no page is at "Install"; ' +
        'a page of that name is at "guides/deep/Install"\n',
    );
  });

  test("reports a Mermaid fence's problems in text and JSON, and not a kind it does not draw", async () => {
    const place = await newProject();
    const body = [
      "# Flows",
      "",
      mermaid("stateDiagram-v2", "[*] --> Idle", "Idle => Busy"),
      mermaid("pie", "this is no state diagram"),
      "::: tabs",
      "::: tab C4",
      mermaid("C4Context", 'Person(user, "User")', 'Rel(user, shop, "Buys")'),
      ":::",
      ":::",
    ].join("\n");

    const json = await run(["page", "check", "--body", "-", "--json"], place, body);
    expect(json.exitCode).toBe(1);
    expect(json.stdout).toBe("");
    expect(oneDocument(json.stderr)).toEqual({
      error: {
        code: "validation",
        message:
          "2 problems, first at line 6 (diagram-syntax): this line is not state diagram syntax hacopa reads",
        details: {
          rule: "page-problems",
          problems: [
            {
              page: null,
              line: 6,
              rule: "diagram-syntax",
              message: "this line is not state diagram syntax hacopa reads",
            },
            {
              page: null,
              line: 19,
              rule: "diagram-syntax",
              message: 'the relationship names "shop", which is no element',
            },
          ],
        },
      },
    });

    const text = await run(["page", "check", "--body", "-"], place, body);
    expect(text.exitCode).toBe(1);
    expect(text.stdout).toBe("");
    expect(text.stderr).toBe(
      "hacopa: 2 problems, first at line 6 (diagram-syntax): this line is not state diagram syntax hacopa reads\n",
    );
  });

  test("reads a fence whose name is entity-encoded, and a page that only mentions mermaid is clean", async () => {
    const place = await newProject();
    const encoded = "Text\n```&#109;ermaid\nflowchart TD\n  A ?? B\n```\n";
    const bad = await run(["page", "check", "--body", "-", "--json"], place, encoded);
    expect(bad.exitCode).toBe(1);
    expect(oneDocument(bad.stderr)).toMatchObject({
      error: { details: { problems: [{ page: null, line: 4, rule: "diagram-syntax" }] } },
    });

    const prose = "A mermaid swims.\n\n```ts\nconst mermaid = 1;\n```\n";
    expect(ok(await run(["page", "check", "--body", "-", "--json"], place, prose))).toEqual({
      pages: 1,
      problems: [],
    });
  });

  test("checks more than 20 ticket links in one page via bulk lookup", async () => {
    const place = await newProject();
    await withHandle(place, async (project) => {
      for (let i = 1; i <= 22; i++) {
        await createTicket(project, { title: `Ticket ${i}`, tags: [] });
      }
    });

    const allValidBody = `${Array.from({ length: 22 }, (_, i) => `See [[#${i + 1}]].`).join("\n")}\n`;
    const validRes = await run(["page", "check", "--body", "-", "--json"], place, allValidBody);
    expect(ok(validRes)).toEqual({ pages: 1, problems: [] });

    const mixedBody = `${allValidBody}Missing [[#23]], [[#24]] and [[#99]].\n`;
    const mixedRes = await run(["page", "check", "--body", "-", "--json"], place, mixedBody);
    expect(mixedRes.exitCode).toBe(1);
    expect(mixedRes.stdout).toBe("");
    const err = oneDocument(mixedRes.stderr) as {
      error: {
        code: string;
        details: {
          rule: string;
          problems: { page: string | null; line: number; rule: string; message: string }[];
        };
      };
    };
    expect(err.error.code).toBe("validation");
    expect(err.error.details.rule).toBe("page-problems");
    expect(err.error.details.problems).toEqual([
      expect.objectContaining({ page: null, line: 23, rule: "unknown-ticket" }),
      expect.objectContaining({ page: null, line: 23, rule: "unknown-ticket" }),
      expect.objectContaining({ page: null, line: 23, rule: "unknown-ticket" }),
    ]);
    expect(err.error.details.problems.map((p) => p.message)).toEqual([
      expect.stringContaining("#23"),
      expect.stringContaining("#24"),
      expect.stringContaining("#99"),
    ]);
  });

  test("help shows [<ref>] as optional", async () => {
    const place: Place = { home: freshHome(), cwd: workFolder("help") };
    const text = await run(["page", "check", "--help"], place);
    expect(text.exitCode).toBe(0);
    expect(text.stdout).toContain("Usage: hacopa page check [<ref>] [--body -]");
    expect(text.stdout).toContain("[<ref>]");
    expect(text.stdout).toContain("(optional)");
  });

  test("error paths", async () => {
    const place = await projectWithFixture();
    await expectOutcome(
      ["page", "check", "Setup", "--body", "-", "--json"],
      "usage",
      place,
      "Hi\n",
    );
    await expectOutcome(["page", "check", "Nope", "--json"], "not-found", place);
  });
});

describe("hacopa syntax", () => {
  test("prints the syntax reference with no project and logs only cli.call", async () => {
    const place: Place = { home: freshHome(), cwd: workFolder("syntax") };
    const plain = await run(["syntax"], place);
    expect(plain.exitCode).toBe(0);
    expect(plain.stderr).toBe("");
    expect(plain.stdout).toBe(SYNTAX_REFERENCE);
    expect(plain.stdout).toContain("\n## Diagrams\n");

    const lines = loggedText(place.home).trim().split("\n");
    expect(lines.length).toBe(1);
    const entry = JSON.parse(lines[0] ?? "{}") as {
      event: string;
      command: string;
      exitCode: number;
    };
    expect(entry.event).toBe("cli.call");
    expect(entry.command).toBe("syntax");
    expect(entry.exitCode).toBe(0);

    const json = await run(["syntax", "--json"], place);
    expect(ok(json)).toEqual({ text: SYNTAX_REFERENCE });
  });
});
