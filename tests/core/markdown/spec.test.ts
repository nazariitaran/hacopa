import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { tests as commonmarkExamples } from "commonmark-spec";
import { toHtml } from "./html.ts";

const tabs = (s: string): string => s.replace(/→/g, "\t");

describe("CommonMark 0.31.2 spec examples", () => {
  test("all 652 pass, GFM off", () => {
    const failed = commonmarkExamples
      .filter((ex) => toHtml(tabs(ex.markdown), { gfm: false }) !== tabs(ex.html))
      .map((ex) => `#${ex.number} [${ex.section}]`);
    expect(commonmarkExamples.length).toBe(652);
    expect(failed).toEqual([]);
  });

  test("with wiki links on, 649 pass; the 3 that differ use [[...]] as a reference-link label", () => {
    const changed = commonmarkExamples
      .filter((ex) => {
        const md = tabs(ex.markdown);
        return toHtml(md, { gfm: false, wikiLinks: true }) !== toHtml(md, { gfm: false });
      })
      .map((ex) => ex.number);
    const passing = commonmarkExamples.filter(
      (ex) => toHtml(tabs(ex.markdown), { gfm: false, wikiLinks: true }) === tabs(ex.html),
    );
    expect(changed).toEqual([548, 559, 590]);
    expect(passing.length).toBe(649);
    for (const number of changed) {
      expect(commonmarkExamples.find((ex) => ex.number === number)?.markdown).toContain("[[");
    }
  });
});

interface GfmExample {
  readonly number: number;
  readonly section: string;
  readonly markdown: string;
  readonly html: string;
}

/** The examples of the GFM 0.29 spec text (cmark-gfm's test/spec.txt). */
async function gfmExamples(): Promise<GfmExample[]> {
  const text = await Bun.file(join(import.meta.dir, "../../fixtures/markdown/gfm-spec.txt")).text();
  const fence = "`".repeat(32);
  const lines = text.split("\n");
  const examples: GfmExample[] = [];
  let section = "";
  const body = (part: string[]) => tabs(part.length > 0 ? `${part.join("\n")}\n` : "");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const heading = /^#{1,6} (.*)$/.exec(line);
    if (heading) section = heading[1] ?? "";
    if (!line.startsWith(`${fence} example`)) continue;
    const markdown: string[] = [];
    const html: string[] = [];
    let j = i + 1;
    for (; j < lines.length && lines[j] !== "."; j++) markdown.push(lines[j] ?? "");
    for (j++; j < lines.length && lines[j] !== fence; j++) html.push(lines[j] ?? "");
    i = j;
    examples.push({
      number: examples.length + 1,
      section,
      markdown: body(markdown),
      html: body(html),
    });
  }
  return examples;
}

describe("GFM extension examples, GFM on", () => {
  const sections = {
    "Tables (extension)": 8,
    "Task list items (extension)": 2,
    "Strikethrough (extension)": 2,
    "Autolinks (extension)": 11,
  };
  for (const [section, count] of Object.entries(sections)) {
    test(`${section}: all ${count} pass`, async () => {
      const examples = (await gfmExamples()).filter((ex) => ex.section === section);
      const failed = examples
        .filter((ex) => toHtml(ex.markdown, { gfm: true }, "spec") !== ex.html)
        .map((ex) => `#${ex.number}`);
      expect(examples.length).toBe(count);
      expect(failed).toEqual([]);
    });
  }
});
