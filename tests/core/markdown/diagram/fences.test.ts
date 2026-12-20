import { describe, expect, test } from "bun:test";
import { mermaidFences } from "../../../../src/core/markdown/diagram/fences.ts";
import { parsePage } from "../../../../src/core/markdown/segments.ts";

const fences = (content: string) =>
  mermaidFences(parsePage(content)).map(({ index, source, line }) => ({ index, source, line }));

describe("mermaid fences of a page", () => {
  test("in document order, inside tabs and details too, each with its first content line", () => {
    const page = [
      "---",
      "title: x",
      "---",
      "# Diagrams",
      "",
      "```mermaid",
      "flowchart TD",
      "  a --> b",
      "```",
      "",
      "::: tabs",
      "::: tab First",
      "```Mermaid",
      "classDiagram",
      "```",
      ":::",
      "::: tab Second",
      "::: details More",
      "~~~ MERMAID title",
      "sequenceDiagram",
      "  A->>B: hi",
      "~~~",
      ":::",
      ":::",
      ":::",
      "",
      "```ts",
      "const a = 1;",
      "```",
      "",
      "    mermaid indented code is not a fence",
      "",
      "```mermaid",
      "```",
    ].join("\n");
    expect(fences(page)).toEqual([
      { index: 0, source: "flowchart TD\n  a --> b", line: 7 },
      { index: 1, source: "classDiagram", line: 14 },
      { index: 2, source: "sequenceDiagram\n  A->>B: hi", line: 20 },
      { index: 3, source: "", line: 34 },
    ]);
  });

  test("each names its parsed node and block, which a reader can cache on", () => {
    const page = parsePage("Intro\n\n```mermaid\ngraph TD\n```\n");
    const [fence] = mermaidFences(page);
    expect(fence?.node).toBe(page.nodes[0] as never);
    expect(fence?.block.kind).toBe("code");
    expect(fence?.node.blocks).toContain(fence?.block as never);
  });

  test("an unclosed fence runs to the end of what holds it, as the parser has it", () => {
    expect(fences("```mermaid\ngraph TD\n  a --> b\n\nmore text")).toEqual([
      { index: 0, source: "graph TD\n  a --> b\n\nmore text", line: 2 },
    ]);
    expect(fences("> ```mermaid\n> graph TD\n\nafter")).toEqual([
      { index: 0, source: "graph TD", line: 2 },
    ]);
    expect(fences("::: details X\n```mermaid\ngraph TD\n:::\n\nafter")).toEqual([
      { index: 0, source: "graph TD\n:::\n\nafter", line: 3 },
    ]);
  });

  test("a page parsed without lines gives line 0", () => {
    expect(mermaidFences(parsePage("```mermaid\ngraph TD\n```", { locate: false }))[0]?.line).toBe(
      0,
    );
  });
});
