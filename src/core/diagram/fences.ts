import { type CodeBlock, type MarkdownNode, type ParsedPage, walk } from "../markdown/segments.ts";

export interface MermaidFence {
  /** Its place among the page's mermaid fences, drawn kinds or not: how a diagram is named. */
  readonly index: number;
  readonly node: MarkdownNode;
  readonly block: CodeBlock;
  readonly source: string;
  /** The 1-based page line of the fence's first content line; 0 for a page parsed without lines. */
  readonly line: number;
}

/** The page's ` ```mermaid ` fences in document order, those inside `:::` blocks included. */
export function mermaidFences(page: ParsedPage): MermaidFence[] {
  const fences: MermaidFence[] = [];
  walk(page.nodes, (node) => {
    if (node.kind !== "markdown") return;
    for (const block of node.blocks) {
      if (block.kind !== "code" || !block.fenced || block.lang.toLowerCase() !== "mermaid")
        continue;
      fences.push({
        index: fences.length,
        node,
        block,
        source: block.lines.join("\n"),
        line: fenceLine(block),
      });
    }
  });
  return fences;
}

/** The 1-based page line of a fenced block's first content line; 0 for a page parsed without lines. */
export function fenceLine(block: CodeBlock): number {
  return block.line === undefined ? 0 : block.line + 2;
}
