/**
 * Portable Markdown (GFM) export for hacopa pages and tickets.
 *
 * Preserves ordinary Markdown verbatim via the block parser's line ranges, rewrites real `[[...]]`
 * wiki links outside code/HTML/link destinations, transforms `:::` container blocks into standard
 * GFM constructs, and executes `::` dynamic blocks against the project snapshot.
 */

import type { TicketComment } from "../../entities/comment.ts";
import type { TicketRecord } from "../../entities/ticket.ts";
import { sanitize } from "../../sanitize.ts";
import { type Block, parseBlocks } from "../blocks.ts";
import { PAGE_BLOCKS } from "../segments.ts";
import { joinParts, renderChildren } from "./containers.ts";
import { buildContext, type ExportData } from "./context.ts";
import { prepareSource } from "./source.ts";
import { escapeTableCell, isoDate, isoDateTime, oneLine } from "./text.ts";

/**
 * Closing delimiter needed to terminate an unclosed fenced code block or raw HTML block at EOF
 * so embedded sections (such as a ticket description before `## Comments`) never swallow later
 * sections.
 */
function unclosedTrailer(
  root: Block,
  issues: readonly { readonly rule: string; readonly line: number }[],
): string {
  const openIssue = issues.find(
    (issue) => issue.rule === "unclosed-fence" || issue.rule === "unclosed-html",
  );
  if (openIssue === undefined) return "";
  const targetLine = openIssue.line - 1;
  const stack: Block[] = [root];
  for (let b = stack.pop(); b !== undefined; b = stack.pop()) {
    if (b.line === targetLine) {
      if (openIssue.rule === "unclosed-fence" && b.kind === "code" && b.fenced) {
        return String.fromCharCode(b.fenceChar).repeat(b.fenceLength);
      }
      if (openIssue.rule === "unclosed-html" && b.kind === "html") {
        if (b.htmlType === 2) return "-->";
        if (b.htmlType === 3) return "?>";
        if (b.htmlType === 5) return "]]>";
        if (b.htmlType === 1) {
          const tag = /^<([A-Za-z]+)/.exec(b.strings[0] ?? "")?.[1]?.toLowerCase();
          if (tag !== undefined) return `</${tag}>`;
        }
      }
    }
    for (let i = b.children.length - 1; i >= 0; i--) {
      const child = b.children[i];
      if (child !== undefined) stack.push(child);
    }
  }
  return "";
}

export interface ExportMarkdownOptions {
  /** Heading level already active above this content (0 for a standalone page, 1 under a ticket H1). */
  readonly initialHeadingLevel?: number;
  readonly closeUnclosed?: boolean;
}

export function exportMarkdown(
  source: string,
  data: ExportData = {},
  options: ExportMarkdownOptions = {},
): string {
  if (source.trim().length === 0) return "";
  const { lines, parseSource, frontMatterLines } = prepareSource(source);
  const parsed = parseBlocks(parseSource, {
    gfm: true,
    emptyTasks: true,
    directives: PAGE_BLOCKS,
  });
  const strayLines = new Set(
    parsed.issues.filter((issue) => issue.rule === "stray-close").map((issue) => issue.line - 1),
  );
  const ctx = buildContext(lines, strayLines, data, options.initialHeadingLevel ?? 0);

  const frontMatter = frontMatterLines > 0 ? lines.slice(0, frontMatterLines).join("\n") : "";
  let body = renderChildren(parsed.root.children, frontMatterLines, lines.length - 1, ctx);
  if (options.closeUnclosed === true && body.length > 0) {
    const trailer = unclosedTrailer(parsed.root, parsed.issues);
    if (trailer.length > 0) body = `${body}\n${trailer}`;
  }
  return sanitize(joinParts([frontMatter, body]));
}

export function exportTicketMarkdown(
  ticket: TicketRecord,
  comments: readonly TicketComment[],
  data: ExportData = {},
): string {
  const byId = new Map<number, TicketRecord>();
  for (const item of data.tickets ?? []) byId.set(item.id, item);
  if (data.ticketsById !== undefined) {
    for (const [id, item] of data.ticketsById) byId.set(id, item);
  }
  byId.set(ticket.id, ticket);
  const enriched: ExportData = { ...data, ticketsById: byId };

  const sections: string[] = [`# #${ticket.id} ${oneLine(ticket.title)}`];

  const metaRows: [string, string][] = [
    ["Status", `${escapeTableCell(ticket.status)} (${ticket.category})`],
  ];
  if (ticket.assignee !== null) metaRows.push(["Assignee", escapeTableCell(ticket.assignee)]);
  if (ticket.milestone !== null) metaRows.push(["Milestone", escapeTableCell(ticket.milestone)]);
  if (ticket.tags.length > 0) metaRows.push(["Tags", escapeTableCell(ticket.tags.join(", "))]);
  if (ticket.dependsOn.length > 0) {
    const deps = ticket.dependsOn.map((id) => {
      const dep = byId.get(id);
      return dep === undefined ? `#${id}` : `#${id} ${escapeTableCell(dep.title)}`;
    });
    metaRows.push(["Depends on", deps.join(", ")]);
  }
  metaRows.push(["Created", isoDate(ticket.created)]);
  metaRows.push(["Updated", isoDate(ticket.updated)]);

  const table = [
    "| Field | Value |",
    "| :--- | :--- |",
    ...metaRows.map(([field, value]) => `| ${field} | ${value} |`),
  ].join("\n");
  sections.push(table);

  if (ticket.description !== null) {
    const description = exportMarkdown(ticket.description, enriched, {
      initialHeadingLevel: 1,
      closeUnclosed: true,
    });
    if (description.length > 0) sections.push(description);
  }

  if (comments.length > 0) {
    const commentBlocks: string[] = ["## Comments"];
    for (const comment of comments) {
      const author = comment.author === null ? "Anonymous" : oneLine(comment.author);
      const header = `### ${author} — ${isoDateTime(comment.created)}`;
      const body = exportMarkdown(comment.body, enriched, {
        initialHeadingLevel: 3,
        closeUnclosed: true,
      });
      commentBlocks.push(body.length > 0 ? `${header}\n\n${body}` : header);
    }
    sections.push(commentBlocks.join("\n\n"));
  }

  return sanitize(sections.join("\n\n"));
}
