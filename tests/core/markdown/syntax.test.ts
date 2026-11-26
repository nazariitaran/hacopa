import { describe, expect, test } from "bun:test";
import { BLOCK_SPECS } from "../../../src/core/markdown/block-specs.ts";
import {
  checkPage,
  PAGE_CHECK_RULES,
  type PageCheckRule,
  pageCheckProject,
} from "../../../src/core/markdown/page-check.ts";
import { blocksOf, parsePage } from "../../../src/core/markdown/segments.ts";
import SYNTAX_REFERENCE from "../../../src/core/markdown/syntax.md" with { type: "text" };
import { FENCE_NAMES } from "../../../src/core/syntax.ts";

const SAMPLE_PROJECT = pageCheckProject({
  statuses: ["Backlog", "To do", "In progress", "Done"],
  milestones: ["Beta"],
  plans: ["Release"],
  pages: ["Setup"],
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
    expect(checkPage(parsePage(SYNTAX_REFERENCE), SAMPLE_PROJECT)).toEqual([]);
  });

  test("documents every block, attribute, value and checker rule", () => {
    for (const spec of BLOCK_SPECS) {
      const prefix = spec.kind === "container" ? `::: ${spec.name}` : `::${spec.name}`;
      expect(SYNTAX_REFERENCE).toContain(prefix);
      for (const attr of spec.attributes) {
        expect(SYNTAX_REFERENCE).toContain(`\`${attr.name}\``);
        for (const value of attr.values ?? []) {
          expect(SYNTAX_REFERENCE).toContain(value);
        }
      }
    }
    for (const rule of PAGE_CHECK_RULES) {
      expect(SYNTAX_REFERENCE).toContain(`\`${rule}\``);
    }
    for (const fence of Object.keys(FENCE_NAMES)) {
      expect(SYNTAX_REFERENCE).toContain(`\`${fence}\``);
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
        problems: checkPage(parsePage(example.code), SAMPLE_PROJECT),
      }).toEqual({
        code: example.code,
        problems: [],
      });
    }

    const coveredRules = new Set<string>();
    for (const example of mistakes) {
      const rule = example.mistakeRule;
      if (rule === undefined) continue;
      const problems = checkPage(parsePage(example.code), SAMPLE_PROJECT);
      expect(problems.map((problem) => problem.rule)).toContain(rule);
      coveredRules.add(rule);
    }
    expect([...coveredRules].sort()).toEqual([...PAGE_CHECK_RULES].sort());
  });
});
