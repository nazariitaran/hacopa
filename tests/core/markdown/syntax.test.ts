import { describe, expect, test } from "bun:test";
import { BLOCK_SPECS } from "../../../src/core/markdown/block-specs.ts";
import { checkDiagram } from "../../../src/core/markdown/diagram/check.ts";
import { DIAGRAM_LIMITS } from "../../../src/core/markdown/diagram/source.ts";
import {
  checkPage,
  PAGE_CHECK_RULES,
  type PageCheckRule,
  pageCheckProject,
} from "../../../src/core/markdown/page-check.ts";
import { blocksOf, parsePage } from "../../../src/core/markdown/segments.ts";
import { FENCE_NAMES } from "../../../src/core/markdown/syntax/filetypes.ts";
import SYNTAX_REFERENCE from "../../../src/core/markdown/syntax.md" with { type: "text" };

const SAMPLE_PROJECT = pageCheckProject({
  statuses: ["Backlog", "To do", "In progress", "Done"],
  milestones: ["Beta"],
  plans: ["Release"],
  pages: ["Setup", "guides/Install"],
  tickets: [12],
});

interface Example {
  readonly code: string;
  readonly mistakeRule: PageCheckRule | undefined;
}

/** Extracts every fenced markdown example in `syntax.md`, paired with its expected mistake rule if any. */
function extractExamples(source: string): Example[] {
  const blocks = blocksOf(parsePage(source));
  const examples: Example[] = [];
  let pendingRule: PageCheckRule | undefined;
  for (const block of blocks) {
    if (block.kind === "paragraph") {
      const match = /^Mistake \(([a-z-]+)\):$/.exec(block.text.trim());
      pendingRule = match?.[1] as PageCheckRule | undefined;
      continue;
    }
    if (block.kind === "code" && block.fenced && block.lang === "markdown") {
      examples.push({ code: block.lines.join("\n"), mistakeRule: pendingRule });
      pendingRule = undefined;
    } else {
      pendingRule = undefined;
    }
  }
  return examples;
}

describe("syntax.md", () => {
  test("parses and checks cleanly itself", () => {
    expect(checkPage(parsePage(SYNTAX_REFERENCE), SAMPLE_PROJECT, checkDiagram)).toEqual([]);
  });

  test("documents every block, attribute, value and checker rule", () => {
    const sections = SYNTAX_REFERENCE.split(/^### /m).slice(1);
    for (const spec of BLOCK_SPECS) {
      const directive = spec.kind === "container" ? `::: ${spec.name}` : `::${spec.name}`;
      const section = sections.find((text) => text.split("\n", 1)[0]?.includes(`\`${directive}\``));
      expect(section, `section for ${directive}`).toBeDefined();
      if (section === undefined) continue;
      for (const attr of spec.attributes) {
        const bulletMatch = section.match(
          new RegExp(`^- \`${attr.name}\`:[^\\n]*(?:\\n  [^\\n]*)*`, "m"),
        );
        expect(bulletMatch, `attribute ${attr.name} in ${directive}`).not.toBeNull();
        const bullet = bulletMatch?.[0] ?? "";
        const codeTokens = new Set(
          [...bullet.matchAll(/`([^`]+)`/g)].flatMap((match) => (match[1] ?? "").split(/[|,]/)),
        );
        for (const value of attr.values ?? []) {
          expect(codeTokens.has(value), `value "${value}" for ${directive} ${attr.name}`).toBe(
            true,
          );
        }
      }
    }
    for (const rule of PAGE_CHECK_RULES) {
      expect(SYNTAX_REFERENCE).toContain(`| \`${rule}\` |`);
    }
    for (const fence of Object.keys(FENCE_NAMES)) {
      expect(SYNTAX_REFERENCE).toContain(`\`${fence}\``);
    }
  });

  test("the Diagrams section states every limit page check reports", () => {
    const section = SYNTAX_REFERENCE.split(/^## /m).find((text) => text.startsWith("Diagrams\n"));
    const { cells: _laidOut, ...counted } = DIAGRAM_LIMITS;
    for (const limit of Object.values(counted)) {
      expect(section).toMatch(new RegExp(`\\s${limit.toLocaleString("en-US")}\\s`));
    }
  });

  test("every example parses as claimed: valid ones clean, mistakes with the named rule", () => {
    const examples = extractExamples(SYNTAX_REFERENCE);
    const valid = examples.filter((example) => example.mistakeRule === undefined);
    const mistakes = examples.filter((example) => example.mistakeRule !== undefined);

    expect(valid.length).toBeGreaterThan(0);
    for (const example of valid) {
      expect({
        code: example.code,
        problems: checkPage(parsePage(example.code), SAMPLE_PROJECT, checkDiagram),
      }).toEqual({
        code: example.code,
        problems: [],
      });
    }

    const coveredRules = new Set<string>();
    for (const example of mistakes) {
      const rule = example.mistakeRule;
      if (rule === undefined) continue;
      const problems = checkPage(parsePage(example.code), SAMPLE_PROJECT, checkDiagram);
      expect(problems.map((problem) => problem.rule)).toContain(rule);
      coveredRules.add(rule);
    }
    expect([...coveredRules].sort()).toEqual([...PAGE_CHECK_RULES].sort());
  });
});
