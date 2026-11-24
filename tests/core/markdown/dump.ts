// Compact text forms of the segment model, for readable expectations and failure messages.
import type { Inline, PageBlock } from "../../../src/core/markdown/segments.ts";

function styleTag(token: Inline): string {
  return [
    token.bold ? "b" : "",
    token.italic ? "i" : "",
    token.strike ? "s" : "",
    token.code ? "c" : "",
    token.href !== undefined ? `a=${token.href}` : "",
    token.image !== undefined ? `img=${token.image}` : "",
    token.page !== undefined ? `page=${token.page}` : "",
    token.ticket !== undefined ? `ticket=${token.ticket}` : "",
  ]
    .filter(Boolean)
    .join(",");
}

/** Tokens as text, a styled token as `{styles|text}`. */
export function dumpTokens(tokens: readonly Inline[]): string {
  return tokens
    .map((token) => {
      const tag = styleTag(token);
      return tag ? `{${tag}|${token.text}}` : token.text;
    })
    .join("");
}

/** One block on one line: its 1-based line, its quote and list depth, its kind and its text. */
export function dumpBlock(block: PageBlock): string {
  const at = block.line === undefined ? "?" : String(block.line + 1);
  const where = `${at} ${">".repeat(block.quote)}${"  ".repeat(block.depth)}`;
  switch (block.kind) {
    case "heading":
      return `${where}h${block.level} ${dumpTokens(block.tokens)}`;
    case "paragraph":
      return `${where}p ${dumpTokens(block.tokens)}`;
    case "item": {
      const marker = block.ordered ? `${block.number}.` : "-";
      const line = block.taskLine === undefined ? "?" : block.taskLine + 1;
      const box = block.checked === undefined ? "" : ` [${block.checked ? "x" : " "}]@${line}`;
      return `${where}${marker}${box} ${dumpTokens(block.tokens)}`;
    }
    case "code":
      return `${where}code ${block.lang} ${block.lines.join("⏎")}`;
    case "table":
      return `${where}table ${[block.header, ...block.rows].map((row) => row.map((c) => dumpTokens(c.tokens)).join("|")).join("⏎")}`;
    case "html":
      return `${where}html ${block.lines.join("⏎")}`;
    case "hr":
      return `${where}hr`;
  }
}
