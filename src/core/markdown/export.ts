/**
 * Portable Markdown (GFM) export for hacopa pages and tickets.
 *
 * Preserves ordinary Markdown verbatim via the block parser's line ranges, rewrites real `[[...]]`
 * wiki links outside code/HTML/link destinations, transforms `:::` container blocks into standard
 * GFM constructs, and executes `::` dynamic blocks against the project snapshot.
 */
import type { TicketComment } from "../comment.ts";
import { ICONS, READINESS_ICONS } from "../icons.ts";
import type { MilestoneRecord } from "../milestone.ts";
import { foldName } from "../names.ts";
import { planHolds } from "../plan/filter.ts";
import { LANE_KINDS } from "../plan/lanes.ts";
import { layoutPlan, planInput } from "../plan/layout.ts";
import type { PlanRecord } from "../plan/record.ts";
import { filledCells, PROGRESS_DONE_CELL, PROGRESS_LEFT_CELL } from "../progress.ts";
import { sanitize } from "../sanitize.ts";
import type { StatusRecord } from "../status.ts";
import { isTicketId, matchingTickets, type TicketFilter, type TicketRecord } from "../ticket.ts";
import {
  firstDirection,
  isTableColumn,
  sortTickets,
  type TableColumn,
  type TicketTableSort,
} from "../ticket-sort.ts";
import { CALLOUT_TONES, type CalloutTone, TICKET_TABLE_COLUMNS } from "./block-specs.ts";
import { type Block, parseBlocks, splitLines } from "./blocks.ts";
import { isAsciiPunct, parseDestination } from "./scan.ts";
import { PAGE_BLOCKS, parseHeader } from "./segments.ts";

const FRONT_MATTER = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/;
const POSITIVE_INT = /^[1-9][0-9]*$/;
const WIKI_WINDOW = 1024;
const TICKET_TARGET = /^#[0-9]+$/;
const PROGRESS_BAR_WIDTH = 20;

const EMAIL_AUTOLINK =
  /[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*>/y;

const CALLOUT_ALERTS: { readonly [K in CalloutTone]: string } = {
  note: "NOTE",
  tip: "TIP",
  warning: "WARNING",
  danger: "CAUTION",
};

const COLUMN_TITLES: { readonly [K in TableColumn]: string } = {
  id: "#",
  title: "Title",
  status: "Status",
  milestone: "Milestone",
  tags: "Tags",
  assignee: "Assignee",
  updated: "Updated",
};

/** What project datasets a document needs before rendering, so callers load only what is used. */
export interface ExportRequirements {
  readonly needsTickets: boolean;
  readonly needsStatuses: boolean;
  readonly needsMilestones: boolean;
  readonly needsPlans: boolean;
  /** Ticket ids referenced by bare `[[#id]]` wiki links (whose titles are resolved). */
  readonly ticketIds: ReadonlySet<number>;
}

/** Project data passed into the exporter; unused fields may be omitted. */
export interface ExportData {
  readonly tickets?: readonly TicketRecord[];
  /** Individual tickets fetched for bare `[[#id]]` links or dependencies when `tickets` is absent. */
  readonly ticketsById?: ReadonlyMap<number, TicketRecord>;
  readonly statuses?: readonly StatusRecord[];
  readonly milestones?: readonly MilestoneRecord[];
  readonly plans?: readonly PlanRecord[];
}

interface ExportContext {
  readonly lines: readonly string[];
  readonly strayLines: ReadonlySet<number>;
  readonly tickets: readonly TicketRecord[];
  readonly ticketsById: ReadonlyMap<number, TicketRecord>;
  readonly statuses: readonly StatusRecord[];
  readonly milestones: readonly MilestoneRecord[];
  readonly plansByName: ReadonlyMap<string, PlanRecord>;
  headingLevel: number;
}

/** Plain one-line text: escape sequences stripped, line breaks and tabs made spaces. */
function oneLine(text: string): string {
  return sanitize(text).replace(/[\r\n\t]+/g, " ");
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Escapes `|` for GFM table cells, doubling any backslashes immediately before `|` so `\|` does
 * not become `\\|` (which GFM parses as an escaped backslash followed by a cell delimiter).
 */
function escapeTableCell(text: string): string {
  return oneLine(text).replace(/(\\*)\|/g, "$1$1\\|");
}

/**
 * Escapes Mermaid flowchart quoted labels: HTML entities (`&`, `<`, `>`, `"`) and `%%` (which
 * Mermaid and hacopa's diagram parser strip as line comments even inside quotes).
 */
function escapeMermaidLabel(text: string): string {
  return oneLine(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/%%/g, "&#37;&#37;");
}

function isoDate(iso: string): string {
  return iso.length >= 10 ? iso.slice(0, 10) : iso;
}

function isoDateTime(iso: string): string {
  if (iso.length >= 16 && iso[10] === "T") return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
  return iso;
}

function prepareSource(raw: string): {
  readonly lines: string[];
  readonly parseSource: string;
  readonly frontMatterLines: number;
} {
  const source = raw.replace(/^\uFEFF/, "");
  const normalized = source.replace(/\r\n?/g, "\n");
  const lines = splitLines(normalized);
  const front = FRONT_MATTER.exec(normalized);
  let frontMatterLines = 0;
  let parseSource = normalized;
  if (front !== null) {
    frontMatterLines = front[0].split("\n").length - (front[0].endsWith("\n") ? 1 : 0);
    const blanked = lines.slice();
    for (let i = 0; i < frontMatterLines; i++) blanked[i] = "";
    parseSource = blanked.join("\n");
  }
  return { lines, parseSource, frontMatterLines };
}

// ---------------------------------------------------------------------------------------------
// Linear-time inline wiki link scanner (preserving raw Markdown outside `[[...]]`)

const isLetter = (c: number): boolean => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isTagChar = (c: number): boolean => isLetter(c) || (c >= 48 && c <= 57) || c === 45;
const isAttrChar = (c: number): boolean =>
  isLetter(c) || (c >= 48 && c <= 57) || c === 95 || c === 46 || c === 58 || c === 45;
const isUnquotedStop = (c: number): boolean =>
  c === 32 ||
  c === 9 ||
  c === 10 ||
  c === 13 ||
  c === 12 ||
  c === 34 ||
  c === 39 ||
  c === 61 ||
  c === 60 ||
  c === 62 ||
  c === 96;

/** Skips spaces, tabs, newlines, and optional blockquote `>` markers at line starts. */
function skipInlineWhite(s: string, i: number): number {
  let j = i;
  while (j < s.length) {
    const c = s.charCodeAt(j);
    if (c === 32 || c === 9) {
      j++;
    } else if (c === 10) {
      j++;
      for (;;) {
        let k = j;
        while (k - j < 3 && s.charCodeAt(k) === 32) k++;
        if (s.charCodeAt(k) === 62) {
          j = k + 1;
          if (s.charCodeAt(j) === 32 || s.charCodeAt(j) === 9) j++;
        } else {
          break;
        }
      }
    } else {
      break;
    }
  }
  return j;
}

interface ParsedWikiLink {
  readonly end: number;
  readonly ticket: number | null;
  readonly page: string | null;
  readonly label: boolean;
  readonly shown: string;
}

/** Matches `inline.ts`'s `wikiLink()` rules at `i` (where `s[i..i+1] === "[["`). */
function wikiLinkAt(s: string, i: number, tableCell: boolean): ParsedWikiLink | null {
  const from = i + 2;
  const limit = Math.min(s.length, from + WIKI_WINDOW + 1);
  for (let j = from; j < limit; j++) {
    const c = s.charCodeAt(j);
    if (c === 10 || c === 91) return null;
    if (c === 93) {
      if (s.charCodeAt(j + 1) !== 93) return null;
      const rawBody = s.slice(from, j);
      const body = tableCell ? rawBody.replace(/\\\|/g, "|") : rawBody;
      const bar = body.indexOf("|");
      const target = sanitize(bar < 0 ? body : body.slice(0, bar)).trim();
      const shown = bar < 0 ? target : sanitize(body.slice(bar + 1)).trim();
      if (target.length === 0 || shown.length === 0) return null;
      const ticket = TICKET_TARGET.test(target) ? Number(target.slice(1)) : 0;
      return {
        end: j + 2,
        ticket: isTicketId(ticket) ? ticket : null,
        page: isTicketId(ticket) ? null : target,
        label: bar >= 0,
        shown,
      };
    }
  }
  return null;
}

/**
 * Linear-time scanner mirroring `inline.ts` (pre-indexed backtick runs, cached forward searches,
 * sticky email check, and cached unclosed quote terminators) so hostile inputs cannot go quadratic.
 */
class WikiScanner {
  private readonly s: string;
  private runs: Map<number, number[]> | null = null;
  private readonly runCursor = new Map<number, number>();
  private readonly found = new Map<string, { from: number; at: number }>();
  private readonly noQuote = new Set<number>();

  constructor(s: string) {
    this.s = s;
  }

  private cachedIndexOf(needle: string, from: number): number {
    const hit = this.found.get(needle);
    if (hit !== undefined && hit.from <= from && (hit.at === -1 || hit.at >= from)) return hit.at;
    const at = this.s.indexOf(needle, from);
    this.found.set(needle, { from, at });
    return at;
  }

  /** Start of the next run of exactly `n` backticks at or after `from`, or -1. Linear overall. */
  private closingTicks(n: number, from: number): number {
    const s = this.s;
    if (this.runs === null) {
      this.runs = new Map();
      for (let k = s.indexOf("`"); k >= 0; ) {
        let e = k;
        while (s.charCodeAt(e) === 96) e++;
        const len = e - k;
        const list = this.runs.get(len);
        if (list !== undefined) list.push(k);
        else this.runs.set(len, [k]);
        k = s.indexOf("`", e);
      }
    }
    const list = this.runs.get(n);
    if (list === undefined) return -1;
    let idx = this.runCursor.get(n) ?? 0;
    while (idx < list.length && (list[idx] ?? 0) < from) idx++;
    this.runCursor.set(n, idx);
    return idx < list.length ? (list[idx] ?? -1) : -1;
  }

  /** End index (exclusive) of a CommonMark code span starting at `i`, or -1 if unclosed. */
  codeSpanEnd(i: number): number {
    const s = this.s;
    let openEnd = i;
    while (s.charCodeAt(openEnd) === 96) openEnd++;
    const ticks = openEnd - i;
    const close = this.closingTicks(ticks, openEnd);
    return close < 0 ? -1 : close + ticks;
  }

  /** End index (exclusive) of an inline `<...>` autolink or HTML construct at `i`, or -1. */
  angleEnd(i: number): number {
    const s = this.s;
    const c1 = s.charCodeAt(i + 1);
    if (isLetter(c1)) {
      // URI autolink
      let j = i + 2;
      while (j - i - 1 < 33) {
        const c = s.charCodeAt(j);
        if (isLetter(c) || (c >= 48 && c <= 57) || c === 43 || c === 46 || c === 45) j++;
        else break;
      }
      const schemeLen = j - i - 1;
      if (s.charCodeAt(j) === 58 && schemeLen >= 2 && schemeLen <= 32) {
        let k = j + 1;
        for (; k < s.length; k++) {
          const c = s.charCodeAt(k);
          if (c === 62 || c <= 32 || c === 60 || c === 127) break;
        }
        if (s.charCodeAt(k) === 62) return k + 1;
      }
    }
    EMAIL_AUTOLINK.lastIndex = i + 1;
    const email = EMAIL_AUTOLINK.exec(s);
    if (email !== null) return i + 1 + email[0].length;
    return this.htmlEnd(i);
  }

  /** Mirrors `inline.ts`'s `htmlEnd(i)` with blockquote-aware whitespace skipping. */
  private htmlEnd(i: number): number {
    const s = this.s;
    const c = s.charCodeAt(i + 1);
    if (isLetter(c)) {
      let j = i + 2;
      while (isTagChar(s.charCodeAt(j))) j++;
      for (;;) {
        const w = skipInlineWhite(s, j);
        const d = s.charCodeAt(w);
        if (d === 62) return w + 1;
        if (d === 47) return s.charCodeAt(w + 1) === 62 ? w + 2 : -1;
        if (w === j || !(isLetter(d) || d === 95 || d === 58)) return -1;
        j = w + 1;
        while (isAttrChar(s.charCodeAt(j))) j++;
        const eq = skipInlineWhite(s, j);
        if (s.charCodeAt(eq) !== 61) continue;
        const v = skipInlineWhite(s, eq + 1);
        const q = s.charCodeAt(v);
        if (q === 34 || q === 39) {
          const close = this.cachedIndexOf(q === 34 ? '"' : "'", v + 1);
          if (close < 0) return -1;
          j = close + 1;
        } else {
          let k = v;
          while (k < s.length && !isUnquotedStop(s.charCodeAt(k))) k++;
          if (k === v) return -1;
          j = k;
        }
      }
    }
    if (c === 47) {
      if (!isLetter(s.charCodeAt(i + 2))) return -1;
      let j = i + 3;
      while (isTagChar(s.charCodeAt(j))) j++;
      j = skipInlineWhite(s, j);
      return s.charCodeAt(j) === 62 ? j + 1 : -1;
    }
    if (c === 33) {
      if (s.startsWith("<!--", i)) {
        if (s.startsWith("<!-->", i)) return i + 5;
        if (s.startsWith("<!--->", i)) return i + 6;
        const k = this.cachedIndexOf("-->", i + 4);
        return k < 0 ? -1 : k + 3;
      }
      if (s.startsWith("<![CDATA[", i)) {
        const k = this.cachedIndexOf("]]>", i + 9);
        return k < 0 ? -1 : k + 3;
      }
      if (isLetter(s.charCodeAt(i + 2))) {
        const k = this.cachedIndexOf(">", i + 2);
        return k < 0 ? -1 : k + 1;
      }
      return -1;
    }
    if (c === 63) {
      const k = this.cachedIndexOf("?>", i + 2);
      return k < 0 ? -1 : k + 2;
    }
    return -1;
  }

  /** End index (exclusive) of a link title `"..."`, `'...'` or `(...)` at `i`, or -1. Linear. */
  private titleEnd(i: number): number {
    const s = this.s;
    const open = s.charCodeAt(i);
    if (open !== 34 && open !== 39 && open !== 40) return -1;
    const close = open === 40 ? 41 : open;
    if (this.noQuote.has(close)) return -1;
    for (let j = i + 1; j < s.length; j++) {
      const c = s.charCodeAt(j);
      if (c === 92 && isAsciiPunct(s.charCodeAt(j + 1))) j++;
      else if (c === close) return j + 1;
      else if (open === 40 && c === 40) return -1;
    }
    this.noQuote.add(close);
    return -1;
  }

  /** End index (exclusive) of a `](dest "title")` link tail starting at `i` (`]`), or -1. */
  linkTailEnd(i: number): number {
    const s = this.s;
    if (s.charCodeAt(i + 1) !== 40) return -1;
    let j = skipInlineWhite(s, i + 2);
    if (s.charCodeAt(j) === 41) return j + 1;
    const dest = parseDestination(s, j);
    if (dest === null) return -1;
    j = dest.end;
    const wsStart = j;
    j = skipInlineWhite(s, j);
    if (s.charCodeAt(j) === 41) return j + 1;
    if (j > wsStart) {
      const titleEnd = this.titleEnd(j);
      if (titleEnd > 0) {
        const k = skipInlineWhite(s, titleEnd);
        if (s.charCodeAt(k) === 41) return k + 1;
      }
    }
    return -1;
  }
}

type WikiVisitor = (link: ParsedWikiLink) => string;

/**
 * Walks `s` skipping backslash escapes, code spans, `<...>` autolinks/HTML, and standard link
 * destinations, invoking `onWiki` for every real `[[...]]` wiki link.
 */
function rewriteWikiLinks(s: string, onWiki: WikiVisitor, tableCell = false): string {
  if (!s.includes("[[")) return s;
  const scanner = new WikiScanner(s);
  let out = "";
  let from = 0;
  const brackets: { readonly image: boolean; active: boolean }[] = [];
  for (let i = 0; i < s.length; ) {
    const c = s.charCodeAt(i);
    if (c === 92 && isAsciiPunct(s.charCodeAt(i + 1))) {
      i += 2;
      continue;
    }
    if (c === 96) {
      const end = scanner.codeSpanEnd(i);
      if (end > 0) {
        i = end;
        continue;
      }
      while (s.charCodeAt(i) === 96) i++;
      continue;
    }
    if (c === 60) {
      const end = scanner.angleEnd(i);
      if (end > 0) {
        i = end;
        continue;
      }
      i++;
      continue;
    }
    if (c === 33 && s.charCodeAt(i + 1) === 91) {
      brackets.push({ image: true, active: true });
      i += 2;
      continue;
    }
    if (c === 91) {
      if (s.charCodeAt(i + 1) === 91) {
        const wiki = wikiLinkAt(s, i, tableCell);
        if (wiki !== null) {
          out += s.slice(from, i) + onWiki(wiki);
          i = wiki.end;
          from = i;
          // A link may not contain a link, so open `[` link brackets become inactive while `![` stays active.
          for (const entry of brackets) {
            if (!entry.image) entry.active = false;
          }
          continue;
        }
      }
      brackets.push({ image: false, active: true });
      i++;
      continue;
    }
    if (c === 93 && brackets.length > 0) {
      const top = brackets.pop();
      if (top?.active) {
        const tail = scanner.linkTailEnd(i);
        if (tail > 0) {
          i = tail;
          continue;
        }
      }
      i++;
      continue;
    }
    i++;
  }
  return from === 0 ? s : out + s.slice(from);
}

/**
 * Splits a raw GFM table row on unescaped `|` delimiters (matching `blocks.ts`'s `splitRow`),
 * rewrites wiki links independently within each cell, and reassembles the exact row delimiters.
 */
function rewriteTableRow(line: string, onWiki: WikiVisitor): string {
  if (!line.includes("[[")) return line;
  let out = "";
  let cellStart = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line.charCodeAt(i);
    if (c === 92) {
      i++;
    } else if (c === 124) {
      out += rewriteWikiLinks(line.slice(cellStart, i), onWiki, true);
      out += "|";
      cellStart = i + 1;
    }
  }
  out += rewriteWikiLinks(line.slice(cellStart), onWiki, true);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Requirements scanning (for lazy loading in CLI)

function collectBlockRequirements(
  blocks: readonly Block[],
  lines: readonly string[],
  out: {
    needsTickets: boolean;
    needsStatuses: boolean;
    needsMilestones: boolean;
    needsPlans: boolean;
    ticketIds: Set<number>;
  },
): void {
  const stack = [...blocks].reverse();
  for (let b = stack.pop(); b !== undefined; b = stack.pop()) {
    switch (b.kind) {
      case "leaf": {
        const { attrs } = parseHeader(b.rest);
        if (b.name === "ticket-list" || b.name === "progress") {
          out.needsTickets = true;
        } else if (b.name === "ticket-table") {
          out.needsTickets = true;
          if (attrs.sort === "status") out.needsStatuses = true;
          if (attrs.sort === "milestone") out.needsMilestones = true;
        } else if (b.name === "plan") {
          out.needsPlans = true;
          out.needsTickets = true;
        }
        break;
      }
      case "paragraph":
      case "heading": {
        const slice = lines.slice(b.line, b.endLine + 1).join("\n");
        if (slice.includes("[[")) {
          rewriteWikiLinks(slice, (wiki) => {
            if (wiki.ticket !== null && !wiki.label) out.ticketIds.add(wiki.ticket);
            return "";
          });
        }
        break;
      }
      case "table": {
        const rowIndices = [b.line, ...b.rowLines];
        for (const ln of rowIndices) {
          const line = lines[ln] ?? "";
          if (line.includes("[[")) {
            rewriteTableRow(line, (wiki) => {
              if (wiki.ticket !== null && !wiki.label) out.ticketIds.add(wiki.ticket);
              return "";
            });
          }
        }
        break;
      }
      case "directive":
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
}

/** Scans a document to determine which project datasets exporting it requires. */
export function exportRequirements(source: string): ExportRequirements {
  const out = {
    needsTickets: false,
    needsStatuses: false,
    needsMilestones: false,
    needsPlans: false,
    ticketIds: new Set<number>(),
  };
  if (!source.includes("::") && !source.includes("[[")) return out;
  const { lines, parseSource } = prepareSource(source);
  const parsed = parseBlocks(parseSource, {
    gfm: true,
    emptyTasks: true,
    directives: PAGE_BLOCKS,
  });
  collectBlockRequirements(parsed.root.children, lines, out);
  return out;
}

/** Combines multiple `ExportRequirements` (e.g. a ticket's description, comments and dependencies). */
export function mergeExportRequirements(
  list: readonly ExportRequirements[],
  extraTicketIds: readonly number[] = [],
): ExportRequirements {
  let needsTickets = false;
  let needsStatuses = false;
  let needsMilestones = false;
  let needsPlans = false;
  const ticketIds = new Set<number>(extraTicketIds);
  for (const item of list) {
    if (item.needsTickets) needsTickets = true;
    if (item.needsStatuses) needsStatuses = true;
    if (item.needsMilestones) needsMilestones = true;
    if (item.needsPlans) needsPlans = true;
    for (const id of item.ticketIds) ticketIds.add(id);
  }
  return { needsTickets, needsStatuses, needsMilestones, needsPlans, ticketIds };
}

// ---------------------------------------------------------------------------------------------
// Dynamic block rendering

function filterFromAttrs(attrs: Record<string, string>): TicketFilter {
  const filter: {
    status?: string;
    category?: string;
    tag?: string;
    assignee?: string;
    milestone?: string;
  } = {};
  if (attrs.status !== undefined) filter.status = attrs.status;
  if (attrs.category !== undefined) filter.category = attrs.category;
  if (attrs.tag !== undefined) filter.tag = attrs.tag;
  if (attrs.assignee !== undefined) filter.assignee = attrs.assignee;
  if (attrs.milestone !== undefined) filter.milestone = attrs.milestone;
  return filter;
}

function limitFromAttrs(attrs: Record<string, string>): number | undefined {
  const raw = attrs.limit;
  if (raw === undefined || !POSITIVE_INT.test(raw)) return undefined;
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : undefined;
}

function columnsFromAttrs(attrs: Record<string, string>): TableColumn[] {
  const raw = attrs.columns;
  if (raw === undefined) return [...TICKET_TABLE_COLUMNS];
  const kept: TableColumn[] = [];
  for (const part of raw.split(",")) {
    if (isTableColumn(part) && !kept.includes(part)) kept.push(part);
  }
  return kept.length > 0 ? kept : [...TICKET_TABLE_COLUMNS];
}

function sortFromAttrs(attrs: Record<string, string>): TicketTableSort | null {
  const column = attrs.sort;
  if (column === undefined || !isTableColumn(column)) return null;
  const direction =
    attrs.desc === "yes"
      ? "descending"
      : attrs.desc === "no"
        ? "ascending"
        : firstDirection(column);
  return { column, direction };
}

function renderTicketList(attrs: Record<string, string>, ctx: ExportContext): string {
  const matched = matchingTickets(ctx.tickets, filterFromAttrs(attrs));
  if (matched.length === 0) return "*No tickets*";
  const limit = limitFromAttrs(attrs);
  const shown = limit !== undefined && matched.length > limit ? matched.slice(0, limit) : matched;
  const lines = shown.map((ticket) => {
    const box = ticket.category === "complete" ? "x" : " ";
    const assignee = ticket.assignee === null ? "" : ` @${oneLine(ticket.assignee)}`;
    return `- [${box}] #${ticket.id} ${oneLine(ticket.title)} *(${oneLine(ticket.status)})*${assignee}`;
  });
  if (limit !== undefined && matched.length > limit) {
    lines.push("", `*and ${matched.length - limit} more*`);
  }
  return lines.join("\n");
}

function tableCell(ticket: TicketRecord, col: TableColumn): string {
  switch (col) {
    case "id":
      return `#${ticket.id}`;
    case "title":
      return escapeTableCell(ticket.title);
    case "status":
      return escapeTableCell(ticket.status);
    case "milestone":
      return ticket.milestone === null ? "" : escapeTableCell(ticket.milestone);
    case "tags":
      return ticket.tags.length === 0 ? "" : escapeTableCell(ticket.tags.join(", "));
    case "assignee":
      return ticket.assignee === null ? "" : escapeTableCell(ticket.assignee);
    case "updated":
      return isoDate(ticket.updated);
  }
}

function renderTicketTable(attrs: Record<string, string>, ctx: ExportContext): string {
  const matched = matchingTickets(ctx.tickets, filterFromAttrs(attrs));
  if (matched.length === 0) return "*No tickets*";
  const columns = columnsFromAttrs(attrs);
  const sort = sortFromAttrs(attrs);
  const sorted = sortTickets(matched, ctx.statuses, sort, ctx.milestones);
  const limit = limitFromAttrs(attrs);
  const shown = limit !== undefined && sorted.length > limit ? sorted.slice(0, limit) : sorted;

  const header = `| ${columns.map((col) => COLUMN_TITLES[col]).join(" | ")} |`;
  const divider = `| ${columns.map((col) => (col === "id" ? "---:" : ":---")).join(" | ")} |`;
  const rows = shown.map(
    (ticket) => `| ${columns.map((col) => tableCell(ticket, col)).join(" | ")} |`,
  );

  const parts = [header, divider, ...rows];
  if (limit !== undefined && sorted.length > limit) {
    parts.push("", `*and ${sorted.length - limit} more*`);
  }
  return parts.join("\n");
}

function renderProgress(attrs: Record<string, string>, ctx: ExportContext): string {
  const matched = matchingTickets(ctx.tickets, filterFromAttrs(attrs));
  if (matched.length === 0) return "*No tickets*";
  let done = 0;
  for (const ticket of matched) {
    if (ticket.category === "complete") done++;
  }
  const total = matched.length;
  const pct = Math.round((done / total) * 100);
  const filled = filledCells(done, total, PROGRESS_BAR_WIDTH);
  const bar =
    PROGRESS_DONE_CELL.repeat(filled) + PROGRESS_LEFT_CELL.repeat(PROGRESS_BAR_WIDTH - filled);
  return `\`${bar}\` **${done} of ${total} done (${pct}%)**`;
}

function renderPlan(attrs: Record<string, string>, ctx: ExportContext): string {
  const name = attrs.name;
  if (name === undefined) {
    return "> [!WARNING]\n> `::plan` needs `name=<plan>`.";
  }
  const plan = ctx.plansByName.get(foldName(name));
  if (plan === undefined) {
    return `> [!WARNING]\n> Plan "${oneLine(name)}" does not exist.`;
  }
  const graph = layoutPlan(planInput(planHolds(plan.filter), ctx.tickets, LANE_KINDS[plan.lanes]));
  if (graph.layout.nodes.length === 0) {
    return `**${oneLine(plan.name)}**\n\n*The plan holds no tickets.*`;
  }

  let total = 0;
  let complete = 0;
  for (const node of graph.layout.nodes) {
    if (node.outside) continue;
    total++;
    if (graph.tickets.get(node.ticket)?.category === "complete") complete++;
  }

  const icons = ICONS.unicode;
  const nodeLine = (
    ticketId: number,
    outside: boolean,
    readiness: keyof typeof READINESS_ICONS,
  ) => {
    const ticket = graph.tickets.get(ticketId);
    const mark = icons[READINESS_ICONS[readiness]];
    const title = ticket === undefined ? "" : ` ${ticket.title}`;
    const suffix = outside ? " (outside)" : "";
    const label = escapeMermaidLabel(`${mark} #${ticketId}${title}${suffix}`);
    return outside ? `t${ticketId}(["${label}"])` : `t${ticketId}["${label}"]`;
  };

  const mermaid: string[] = ["flowchart LR"];
  if (graph.lanesShown) {
    const byLane = new Map<number, (typeof graph.layout.nodes)[number][]>();
    for (const node of graph.layout.nodes) {
      const list = byLane.get(node.lane) ?? [];
      list.push(node);
      byLane.set(node.lane, list);
    }
    graph.laneLabels.forEach((label, lane) => {
      const nodes = byLane.get(lane);
      if (nodes === undefined || nodes.length === 0) return;
      mermaid.push(`  subgraph lane_${lane}["${escapeMermaidLabel(label)}"]`);
      for (const node of nodes) {
        mermaid.push(`    ${nodeLine(node.ticket, node.outside, node.readiness)}`);
      }
      mermaid.push("  end");
    });
  } else {
    for (const node of graph.layout.nodes) {
      mermaid.push(`  ${nodeLine(node.ticket, node.outside, node.readiness)}`);
    }
  }

  for (const node of graph.layout.nodes) {
    const deps = graph.waitsFor.get(node.ticket) ?? [];
    for (const dep of deps) {
      const depNode = graph.nodes.get(dep);
      const arrow = depNode?.outside ? "-.->" : "-->";
      mermaid.push(`  t${dep} ${arrow} t${node.ticket}`);
    }
  }

  return `**${oneLine(plan.name)}** (${complete} of ${total} complete)\n\n\`\`\`mermaid\n${mermaid.join("\n")}\n\`\`\``;
}

function renderLeaf(block: Block, ctx: ExportContext): string {
  const { attrs } = parseHeader(block.rest);
  switch (block.name) {
    case "ticket-list":
      return renderTicketList(attrs, ctx);
    case "ticket-table":
      return renderTicketTable(attrs, ctx);
    case "progress":
      return renderProgress(attrs, ctx);
    case "plan":
      return renderPlan(attrs, ctx);
    default:
      return ctx.lines[block.line] ?? "";
  }
}

// ---------------------------------------------------------------------------------------------
// Container block rendering & raw markdown slicing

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

function joinParts(parts: readonly string[]): string {
  const nonEmpty = parts.filter((part) => part.length > 0);
  return nonEmpty.join("\n\n");
}

function renderChildren(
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

// ---------------------------------------------------------------------------------------------
// Public entry points

function buildContext(
  lines: readonly string[],
  strayLines: ReadonlySet<number>,
  data: ExportData,
  initialHeadingLevel: number,
): ExportContext {
  const tickets = data.tickets ?? [];
  const ticketsById = new Map<number, TicketRecord>();
  for (const ticket of tickets) ticketsById.set(ticket.id, ticket);
  if (data.ticketsById !== undefined) {
    for (const [id, ticket] of data.ticketsById) ticketsById.set(id, ticket);
  }
  const plansByName = new Map<string, PlanRecord>();
  for (const plan of data.plans ?? []) plansByName.set(foldName(plan.name), plan);
  return {
    lines,
    strayLines,
    tickets,
    ticketsById,
    statuses: data.statuses ?? [],
    milestones: data.milestones ?? [],
    plansByName,
    headingLevel: initialHeadingLevel,
  };
}

export interface ExportMarkdownOptions {
  /** Heading level already active above this content (0 for a standalone page, 1 under a ticket H1). */
  readonly initialHeadingLevel?: number;
  /** Closes an unclosed code fence or HTML block at EOF so subsequent sections stay intact. */
  readonly closeUnclosed?: boolean;
}

/**
 * Exports a hacopa Markdown document (a page body, ticket description or comment) to portable GFM.
 */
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

/**
 * Exports a ticket with its metadata table, transformed description, and transformed comments to
 * portable GFM.
 */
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
