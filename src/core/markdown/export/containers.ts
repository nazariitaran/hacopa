import { CALLOUT_TONES, type CalloutTone } from "../block-specs.ts";
import type { Block } from "../blocks.ts";
import { parseHeader } from "../segments.ts";
import type { ExportContext } from "./context.ts";
import { renderLeaf } from "./data-blocks.ts";
import { escapeHtml, escapeTableCell, oneLine } from "./text.ts";
import { type ParsedWikiLink, rewriteTableRow, rewriteWikiLinks } from "./wiki-links.ts";

const CALLOUT_ALERTS: { readonly [K in CalloutTone]: string } = {
  note: "NOTE",
  tip: "TIP",
  warning: "WARNING",
  danger: "CAUTION",
};

function prefixBlockquote(text: string): string {
  if (text.length === 0) return "";
  return text
    .split("\n")
    .map((line) => (line.length === 0 ? ">" : `> ${line}`))
    .join("\n");
}

function resolveWikiLink(wiki: ParsedWikiLink, ctx: ExportContext, escapePipes: boolean): string {
  let text: string;
  if (wiki.ticket !== null) {
    if (wiki.label) {
      text = wiki.shown;
    } else {
      const ticket = ctx.ticketsById.get(wiki.ticket);
      text = ticket === undefined ? `#${wiki.ticket}` : `#${ticket.id} ${oneLine(ticket.title)}`;
    }
  } else {
    text = wiki.label ? wiki.shown : (wiki.page ?? wiki.shown);
  }
  return escapePipes ? escapeTableCell(text) : text;
}

/**
 * Rewrites `[[...]]` wiki links inside `paragraph`, `heading` and `table` blocks within
 * `[startLine..endLine]`, leaving code blocks, HTML blocks, link defs and everything else verbatim.
 */
function renderRawRun(
  blocks: readonly Block[],
  startLine: number,
  endLine: number,
  ctx: ExportContext,
): string {
  if (startLine > endLine) return "";
  const outLines = ctx.lines.slice(startLine, endLine + 1);

  const stack = [...blocks].reverse();
  for (let b = stack.pop(); b !== undefined; b = stack.pop()) {
    switch (b.kind) {
      case "heading":
      case "paragraph": {
        if (b.kind === "heading") ctx.headingLevel = Math.max(1, Math.min(6, b.level));
        const from = b.line - startLine;
        const to = b.endLine - startLine;
        if (from >= 0 && to < outLines.length) {
          const joined = outLines.slice(from, to + 1).join("\n");
          if (joined.includes("[[")) {
            const rewritten = rewriteWikiLinks(joined, (wiki) => resolveWikiLink(wiki, ctx, false));
            const replaced = rewritten.split("\n");
            for (let i = 0; i < replaced.length && from + i <= to; i++) {
              outLines[from + i] = replaced[i] ?? "";
            }
          }
        }
        break;
      }
      case "table": {
        const rowLines = [b.line, ...b.rowLines];
        for (const ln of rowLines) {
          const idx = ln - startLine;
          const line = outLines[idx];
          if (line?.includes("[[")) {
            outLines[idx] = rewriteTableRow(line, (wiki) => resolveWikiLink(wiki, ctx, true));
          }
        }
        break;
      }
      case "quote":
      case "list":
      case "item":
        for (let i = b.children.length - 1; i >= 0; i--) {
          const child = b.children[i];
          if (child !== undefined) stack.push(child);
        }
        break;
    }
  }

  // Replace stray `:::` lines with blank lines so adjacent blocks never merge.
  const kept: string[] = [];
  for (let i = 0; i < outLines.length; i++) {
    kept.push(ctx.strayLines.has(startLine + i) ? "" : (outLines[i] ?? ""));
  }

  // Trim leading and trailing blank lines of this slice; joiner adds clean block separation.
  let first = 0;
  while (first < kept.length && (kept[first] ?? "").trim() === "") first++;
  let last = kept.length - 1;
  while (last >= first && (kept[last] ?? "").trim() === "") last--;
  return first > last ? "" : kept.slice(first, last + 1).join("\n");
}

export function joinParts(parts: readonly string[]): string {
  const nonEmpty = parts.filter((part) => part.length > 0);
  return nonEmpty.join("\n\n");
}

export function renderChildren(
  children: readonly Block[],
  startLine: number,
  endLine: number,
  ctx: ExportContext,
): string {
  const parts: string[] = [];
  let cursor = startLine;
  let runBlocks: Block[] = [];

  const flushRun = (upTo: number) => {
    if (cursor <= upTo) {
      const raw = renderRawRun(runBlocks, cursor, upTo, ctx);
      if (raw.length > 0) parts.push(raw);
    }
    runBlocks = [];
  };

  for (const child of children) {
    if (child.kind === "directive") {
      flushRun(child.line - 1);
      const rendered = renderDirective(child, ctx);
      if (rendered.length > 0) parts.push(rendered);
      cursor = child.endLine + 1;
    } else if (child.kind === "leaf") {
      flushRun(child.line - 1);
      const rendered = renderLeaf(child, ctx);
      if (rendered.length > 0) parts.push(rendered);
      cursor = child.line + 1;
    } else {
      runBlocks.push(child);
    }
  }

  flushRun(endLine);
  return joinParts(parts);
}

function directiveInnerBounds(block: Block): { start: number; end: number } {
  const start = block.line + 1;
  const end = block.closed ? block.endLine - 1 : block.endLine;
  return { start, end };
}

function renderCallout(block: Block, ctx: ExportContext): string {
  const { title, attrs } = parseHeader(block.rest);
  const tone = CALLOUT_TONES.find((each) => each === attrs.tone) ?? "note";
  const alert = CALLOUT_ALERTS[tone];
  const { start, end } = directiveInnerBounds(block);
  const savedLevel = ctx.headingLevel;
  const body = renderChildren(block.children, start, end, ctx);
  ctx.headingLevel = savedLevel;

  const lines: string[] = [`> [!${alert}]`];
  if (title.length > 0) {
    lines.push(`> **${title}**`);
    if (body.length > 0) lines.push(">");
  }
  if (body.length > 0) lines.push(prefixBlockquote(body));
  return lines.join("\n");
}

function renderDetails(block: Block, ctx: ExportContext): string {
  const { title, attrs } = parseHeader(block.rest);
  const open = attrs.open === "yes";
  const summary = escapeHtml(title.length > 0 ? title : "Details");
  const { start, end } = directiveInnerBounds(block);
  const savedLevel = ctx.headingLevel;
  const body = renderChildren(block.children, start, end, ctx);
  ctx.headingLevel = savedLevel;

  const openTag = open ? "<details open>" : "<details>";
  if (body.length === 0) {
    return `${openTag}\n<summary>${summary}</summary>\n</details>`;
  }
  return `${openTag}\n<summary>${summary}</summary>\n\n${body}\n\n</details>`;
}

/** Renders every child of `block` except directives named `skipName` (misplaced content fallback). */
function renderExcept(block: Block, skipName: string, ctx: ExportContext, parts: string[]): void {
  const { start, end } = directiveInnerBounds(block);
  let cursor = start;
  let runBlocks: Block[] = [];
  const flushRest = (upTo: number) => {
    if (cursor <= upTo) {
      const raw = renderRawRun(runBlocks, cursor, upTo, ctx);
      if (raw.length > 0) parts.push(raw);
    }
    runBlocks = [];
  };
  for (const child of block.children) {
    if (child.kind === "directive" && child.name === skipName) {
      flushRest(child.line - 1);
      cursor = child.endLine + 1;
    } else if (child.kind === "directive") {
      flushRest(child.line - 1);
      const rendered = renderDirective(child, ctx);
      if (rendered.length > 0) parts.push(rendered);
      cursor = child.endLine + 1;
    } else if (child.kind === "leaf") {
      flushRest(child.line - 1);
      const rendered = renderLeaf(child, ctx);
      if (rendered.length > 0) parts.push(rendered);
      cursor = child.line + 1;
    } else {
      runBlocks.push(child);
    }
  }
  flushRest(end);
}

function renderTabs(block: Block, ctx: ExportContext): string {
  const tabs = block.children.filter((child) => child.kind === "directive" && child.name === "tab");
  if (tabs.length === 0) {
    const { start, end } = directiveInnerBounds(block);
    return renderChildren(block.children, start, end, ctx);
  }

  const savedLevel = ctx.headingLevel;
  const tabLevel = Math.min(6, Math.max(2, savedLevel + 1));
  const headingPrefix = "#".repeat(tabLevel);

  const parts: string[] = [];
  for (const [index, tab] of tabs.entries()) {
    const { title } = parseHeader(tab.rest);
    const heading = `${headingPrefix} ${title.length > 0 ? title : `Tab ${index + 1}`}`;
    ctx.headingLevel = tabLevel;
    const { start, end } = directiveInnerBounds(tab);
    const body = renderChildren(tab.children, start, end, ctx);
    parts.push(body.length > 0 ? `${heading}\n\n${body}` : heading);
  }

  // Render any misplaced non-tab children below the tabs, matching the TUI reader.
  ctx.headingLevel = savedLevel;
  renderExcept(block, "tab", ctx, parts);
  ctx.headingLevel = savedLevel;
  return joinParts(parts);
}

function renderStrayTab(block: Block, ctx: ExportContext): string {
  const { title } = parseHeader(block.rest);
  const savedLevel = ctx.headingLevel;
  const level = Math.min(6, Math.max(2, savedLevel + 1));
  if (title.length > 0) ctx.headingLevel = level;
  const { start, end } = directiveInnerBounds(block);
  const body = renderChildren(block.children, start, end, ctx);
  ctx.headingLevel = savedLevel;
  if (title.length === 0) return body;
  const heading = `${"#".repeat(level)} ${title}`;
  return body.length > 0 ? `${heading}\n\n${body}` : heading;
}

function renderColumns(block: Block, ctx: ExportContext): string {
  const columns = block.children.filter(
    (child) => child.kind === "directive" && child.name === "column",
  );
  if (columns.length === 0) {
    const { start, end } = directiveInnerBounds(block);
    return renderChildren(block.children, start, end, ctx);
  }
  const savedLevel = ctx.headingLevel;
  const parts: string[] = [];
  for (const col of columns) {
    ctx.headingLevel = savedLevel;
    const rendered = renderColumn(col, ctx);
    if (rendered.length > 0) parts.push(rendered);
  }
  ctx.headingLevel = savedLevel;
  renderExcept(block, "column", ctx, parts);
  ctx.headingLevel = savedLevel;
  return joinParts(parts);
}

function renderColumn(block: Block, ctx: ExportContext): string {
  const { title } = parseHeader(block.rest);
  const { start, end } = directiveInnerBounds(block);
  const body = renderChildren(block.children, start, end, ctx);
  if (title.length === 0) return body;
  const heading = `**${title}**`;
  return body.length > 0 ? `${heading}\n\n${body}` : heading;
}

function renderDirective(block: Block, ctx: ExportContext): string {
  switch (block.name) {
    case "callout":
      return renderCallout(block, ctx);
    case "details":
      return renderDetails(block, ctx);
    case "tabs":
      return renderTabs(block, ctx);
    case "tab":
      return renderStrayTab(block, ctx);
    case "columns":
      return renderColumns(block, ctx);
    case "column":
      return renderColumn(block, ctx);
    default: {
      const { start, end } = directiveInnerBounds(block);
      return renderChildren(block.children, start, end, ctx);
    }
  }
}
