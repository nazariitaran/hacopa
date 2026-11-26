/**
 * A page's source, markdown and `:::` blocks, as the segment model the reader, comments and the
 * page checker use:
 *   1. front matter is blanked out, its lines kept, so lines stay page lines;
 *   2. parseDocument(): blocks, `:::` blocks and inlines in one parse;
 *   3. the tree becomes flat blocks with inline tokens, every string passed through `sanitize`.
 */
import { sanitize } from "../sanitize.ts";
import {
  type Block,
  type BlockOptions,
  type Directives,
  type Issue,
  MAX_BLOCK_DEPTH,
  MAX_NESTING,
  type ProblemRule,
  parseBlocks,
  type RefDef,
} from "./blocks.ts";
import { type InlineOptions, InlineParser, type Node } from "./inline.ts";

export { MAX_BLOCK_DEPTH, MAX_NESTING, type ProblemRule } from "./blocks.ts";
export { MAX_PARENS } from "./scan.ts";

// ---------------------------------------------------------------------------------------------
// Types

export interface Inline {
  text: string;
  bold?: true;
  italic?: true;
  strike?: true;
  code?: true;
  href?: string;
  title?: string;
  /** An image: `text` is its alt text, this is its src. */
  image?: string;
  /** A wiki link to a page: the name it gives. */
  page?: string;
  /** A wiki link to a ticket: the ticket's id. */
  ticket?: number;
  /** A wiki link with text of its own, `[[Name|text]]`. */
  label?: true;
  /** 0-based line offset within its block when a wiki link is not on the block's first line. */
  lineOffset?: number;
}

interface BlockBase {
  quote: number;
  depth: number;
  /** 0-based page line where the block starts. */
  line?: number;
}

export interface TextBlock extends BlockBase {
  kind: "heading" | "paragraph" | "item";
  text: string;
  tokens: Inline[];
  level?: number;
  ordered?: boolean;
  number?: number;
  checked?: boolean;
  /** 0-based page line that holds the task's box. */
  taskLine?: number;
}

export interface CodeBlock extends BlockBase {
  kind: "code";
  lang: string;
  info: string;
  fenced: boolean;
  lines: string[];
}

export interface Cell {
  text: string;
  tokens: Inline[];
}

export interface TableBlock extends BlockBase {
  kind: "table";
  align: ("left" | "center" | "right" | undefined)[];
  header: Cell[];
  rows: Cell[][];
  /** 0-based page line of each body row. */
  rowLines?: number[];
}

export interface HtmlBlock extends BlockBase {
  kind: "html";
  lines: string[];
}

export interface RuleBlock extends BlockBase {
  kind: "hr";
}

export type PageBlock = TextBlock | CodeBlock | TableBlock | HtmlBlock | RuleBlock;

export interface MarkdownNode {
  kind: "markdown";
  id: string;
  line: number;
  endLine: number;
  blocks: PageBlock[];
}

/** A `::: name` block and what it holds, up to its `:::`. */
export interface ContainerNode {
  kind: "container";
  id: string;
  line: number;
  name: string;
  title: string;
  attrs: Record<string, string>;
  children: PageNode[];
}

/** A one-line `::name` block. */
export interface OneLineNode {
  kind: "one-line";
  id: string;
  line: number;
  name: string;
  title: string;
  attrs: Record<string, string>;
}

export type PageNode = MarkdownNode | ContainerNode | OneLineNode;

export interface Problem {
  /** 1-based page line. */
  line: number;
  rule: ProblemRule;
  message: string;
}

export interface ParsedPage {
  nodes: PageNode[];
  problems: Problem[];
  frontMatterLines: number;
}

export interface ParseOptions {
  markdown?: { wikiLinks?: boolean };
  /** false leaves out the block lines, all but the task lines. */
  locate?: boolean;
  /** "wiki-links" parses inlines only in blocks containing `[[`, for checking without rendering. */
  inlines?: "all" | "wiki-links";
}

// ---------------------------------------------------------------------------------------------
// The parser entry: blocks, then inlines over every paragraph, heading and cell

export interface DocumentOptions extends BlockOptions, InlineOptions {
  inlines?: "all" | "wiki-links";
}

export interface Document {
  root: Block;
  refs: Map<string, RefDef>;
  issues: Issue[];
}

export function parseDocument(source: string, options: DocumentOptions = {}): Document {
  const parsed = parseBlocks(source, options);
  const wikiOnly = options.inlines === "wiki-links";
  if (wikiOnly && !source.includes("[[")) return parsed;
  const inline = new InlineParser(parsed.refs, options);
  const stack: Block[] = [parsed.root];
  for (let b = stack.pop(); b !== undefined; b = stack.pop()) {
    if (b.kind === "paragraph" || b.kind === "heading") {
      if (!wikiOnly || b.content.includes("[[")) b.inline = inline.parse(b.content);
    } else if (b.kind === "table") {
      if (!wikiOnly || b.rows.some((row) => row.some((cell) => cell.includes("[[")))) {
        b.cellInlines = b.rows.map((row) =>
          row.map((cell) =>
            !wikiOnly || cell.includes("[[") ? inline.parse(cell) : inline.parse(""),
          ),
        );
      }
    }
    for (let i = b.children.length - 1; i >= 0; i--) {
      const child = b.children[i];
      if (child !== undefined) stack.push(child);
    }
  }
  return parsed;
}

// ---------------------------------------------------------------------------------------------
// Blocks

export const CONTAINER_BLOCKS = ["tabs", "tab", "details", "callout", "columns", "column"] as const;
export const ONE_LINE_BLOCKS = ["ticket-list", "ticket-table", "progress", "plan"] as const;
export const PAGE_BLOCKS: Directives = { containers: CONTAINER_BLOCKS, leaves: ONE_LINE_BLOCKS };

const ATTR = /(^|\s)([A-Za-z][\w-]*)=("([^"]*)"|\S+)/g;
const FRONT_MATTER = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/;

/** A block line's rest: its `key=value` attributes, and the words left over as its title. */
export function parseHeader(rest: string): { title: string; attrs: Record<string, string> } {
  const attrs: Record<string, string> = {};
  const title = sanitize(rest)
    .replace(ATTR, (_all, lead: string, key: string, raw: string, quoted: string | undefined) => {
      attrs[key] = quoted ?? raw;
      return lead;
    })
    .replace(/\s+/g, " ")
    .trim();
  return { title, attrs };
}

function message(issue: Issue): string {
  const name = issue.name ?? "";
  switch (issue.rule) {
    case "unknown-block":
      return `unknown block "${name}" is shown as text`;
    case "stray-close":
      return "':::' closes no block";
    case "unclosed-block":
      return `"${name}" is never closed with ':::'`;
    case "unclosed-fence":
      return "a code fence is never closed";
    case "unclosed-html":
      return "an HTML comment or raw HTML block is never closed: the rest of the page is shown as HTML";
    case "too-deep":
      return issue.name === undefined
        ? `quotes and lists nested deeper than ${MAX_NESTING} levels are shown as text`
        : `"${name}" is nested deeper than ${MAX_BLOCK_DEPTH} blocks and is shown as text`;
  }
}

// ---------------------------------------------------------------------------------------------
// Inline tree -> flat tokens

type Style = Omit<Inline, "text">;

const sameStyle = (a: Inline, b: Style): boolean =>
  a.bold === b.bold &&
  a.italic === b.italic &&
  a.strike === b.strike &&
  a.code === b.code &&
  a.href === b.href &&
  a.title === b.title &&
  a.image === b.image &&
  a.page === b.page &&
  a.ticket === b.ticket;

const isGap = (c: number): boolean => c === 32 || c === 9 || c === 10;

/** Plain text of a subtree (image alt text). Iterative. */
export function plainText(node: Node): string {
  let out = "";
  const stack: (Node | null)[] = [node.first];
  while (stack.length > 0) {
    let n = stack.pop() ?? null;
    while (n) {
      if (n.type === "text" || n.type === "code" || n.type === "html") out += n.text;
      else if (n.type === "softbreak") out += " ";
      else if (n.type === "hardbreak") out += "\n";
      if (n.first) {
        stack.push(n.next);
        n = n.first;
        continue;
      }
      n = n.next;
    }
  }
  return out;
}

function linkStyle(n: Node, style: Style, lineOffset: number): Style {
  const label: Style = n.label ? { label: true } : {};
  const offset: Style = lineOffset > 0 ? { lineOffset } : {};
  if (n.page !== null) return { ...style, page: sanitize(n.page), ...label, ...offset };
  if (n.ticket !== null) return { ...style, ticket: n.ticket, ...label, ...offset };
  const next: Style = { ...style, href: sanitize(n.href) };
  if (n.title) next.title = sanitize(n.title).replace(/\n/g, " ");
  return next;
}

function countNewlines(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) count++;
  return count;
}

/** Inline tree -> tokens, each with the styles of every node around it. Iterative. */
export function inlineTokens(root: Node | null): Inline[] {
  const tokens: Inline[] = [];
  if (!root) return tokens;
  const push = (value: string, style: Style): void => {
    if (value.length === 0) return;
    const last = tokens.at(-1);
    // Each wiki link is a token of its own, so links side by side stay apart.
    const wiki = style.page !== undefined || style.ticket !== undefined;
    if (last && !wiki && sameStyle(last, style)) last.text += value;
    else tokens.push({ text: value, ...style });
  };
  let lineOffset = 0;
  const stack: { node: Node | null; style: Style }[] = [{ node: root.first, style: {} }];
  for (let frame = stack.at(-1); frame !== undefined; frame = stack.at(-1)) {
    const n = frame.node;
    if (!n) {
      stack.pop();
      continue;
    }
    frame.node = n.next;
    const style = frame.style;
    switch (n.type) {
      case "text":
        push(n.text, style);
        break;
      case "softbreak":
        lineOffset++;
        push(" ", style);
        break;
      case "hardbreak":
        lineOffset++;
        push("\n", style);
        break;
      case "code":
        push(n.text, { ...style, code: true });
        break;
      case "html":
        lineOffset += countNewlines(n.text);
        push(n.text.replace(/\n/g, " "), style);
        break;
      case "strong":
        stack.push({ node: n.first, style: { ...style, bold: true } });
        break;
      case "em":
        stack.push({ node: n.first, style: { ...style, italic: true } });
        break;
      case "del":
        stack.push({ node: n.first, style: { ...style, strike: true } });
        break;
      case "link":
        stack.push({ node: n.first, style: linkStyle(n, style, lineOffset) });
        break;
      case "image": {
        const src = sanitize(n.href);
        const alt = sanitize(plainText(n));
        push(alt.length > 0 ? alt : src, { ...style, image: src });
        break;
      }
    }
  }
  for (const token of tokens) token.text = sanitize(token.text);
  const first = tokens[0];
  if (first && !first.code) {
    let i = 0;
    while (i < first.text.length && isGap(first.text.charCodeAt(i))) i++;
    if (i > 0) first.text = first.text.slice(i);
  }
  const last = tokens.at(-1);
  if (last && !last.code) {
    let e = last.text.length;
    while (e > 0 && isGap(last.text.charCodeAt(e - 1))) e--;
    if (e < last.text.length) last.text = last.text.slice(0, e);
  }
  return tokens.filter((token) => token.text.length > 0);
}

const textOf = (tokens: Inline[]): string => tokens.map((token) => token.text).join("");

// ---------------------------------------------------------------------------------------------
// Tree -> flat blocks

interface Context {
  quote: number;
  depth: number;
}

interface Work {
  block: Block;
  context: Context;
  index: number;
}

/** Flat blocks of a run of markdown blocks, in reading order. Iterative. */
function flatten(blocks: Block[], out: PageBlock[]): void {
  const stack: Work[] = [];
  const pushAll = (list: Block[], context: Context) => {
    for (let i = list.length - 1; i >= 0; i--) {
      const block = list[i];
      if (block !== undefined) stack.push({ block, context, index: i });
    }
  };
  pushAll(blocks, { quote: 0, depth: 0 });
  for (let work = stack.pop(); work !== undefined; work = stack.pop()) {
    const { block: b, context, index } = work;
    const line = b.line;
    switch (b.kind) {
      case "paragraph": {
        const tokens = inlineTokens(b.inline);
        out.push({ kind: "paragraph", text: textOf(tokens), tokens, ...context, line });
        break;
      }
      case "heading": {
        const tokens = inlineTokens(b.inline);
        out.push({
          kind: "heading",
          text: textOf(tokens),
          tokens,
          level: b.level,
          ...context,
          line,
        });
        break;
      }
      case "code": {
        const info = sanitize(b.info);
        out.push({
          kind: "code",
          lang: info.split(/\s+/)[0] ?? "",
          info: b.fenced ? info : "",
          fenced: b.fenced,
          lines: b.strings.map(sanitize),
          ...context,
          line,
        });
        break;
      }
      case "html": {
        const lines = b.strings.slice();
        while (lines.length > 0 && (lines.at(-1) ?? "").trim().length === 0) lines.pop();
        out.push({ kind: "html", lines: lines.map(sanitize), ...context, line });
        break;
      }
      case "hr":
        out.push({ kind: "hr", ...context, line });
        break;
      case "table": {
        const cell = (root: Node): Cell => {
          const tokens = inlineTokens(root);
          return { text: textOf(tokens), tokens };
        };
        const [header = [], ...rows] = b.cellInlines ?? [];
        out.push({
          kind: "table",
          align: b.align.slice(),
          header: header.map(cell),
          rows: rows.map((row) => row.map(cell)),
          rowLines: b.rowLines.slice(),
          ...context,
          line,
        });
        break;
      }
      case "quote":
        pushAll(b.children, { quote: context.quote + 1, depth: context.depth });
        break;
      case "list":
        pushAll(b.children, context);
        break;
      case "item": {
        const list = b.parent;
        const ordered = list?.ordered ?? false;
        const first = b.children.find((c) => c.kind !== "defs");
        const head = first?.kind === "paragraph" ? first : undefined;
        const tokens = head ? inlineTokens(head.inline) : [];
        const item: TextBlock = {
          kind: "item",
          text: textOf(tokens),
          tokens,
          ...context,
          line,
          ordered,
        };
        if (ordered) item.number = (list?.start ?? 1) + index;
        if (b.checked !== undefined) {
          item.checked = b.checked;
          item.taskLine = b.taskLine;
        }
        out.push(item);
        pushAll(head ? b.children.filter((c) => c !== head) : b.children, {
          quote: context.quote,
          depth: context.depth + 1,
        });
        break;
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Page

/** Parses a page: markdown, `:::` blocks and one-line `::` blocks. It never throws. */
export function parsePage(content: string, options: ParseOptions = {}): ParsedPage {
  let source = content.replace(/^﻿/, "");
  const front = FRONT_MATTER.exec(source.replace(/\r\n?/g, "\n"));
  let frontMatterLines = 0;
  if (front) {
    frontMatterLines = front[0].split("\n").length - (front[0].endsWith("\n") ? 1 : 0);
    const lines = source.split(/\r\n|\r|\n/);
    for (let i = 0; i < frontMatterLines; i++) lines[i] = "";
    source = lines.join("\n");
  }
  const doc = parseDocument(source, {
    gfm: true,
    emptyTasks: true,
    directives: PAGE_BLOCKS,
    wikiLinks: true,
    ...(options.inlines === undefined ? {} : { inlines: options.inlines }),
    ...(options.markdown ?? {}),
  });
  const strays = doc.issues
    .filter((issue) => issue.rule === "stray-close")
    .map((issue) => issue.line - 1);
  const problems: Problem[] = doc.issues.map((issue) => ({
    line: issue.line,
    rule: issue.rule,
    message: message(issue),
  }));
  const nodes = build(doc.root.children, "", strays);
  if (options.locate === false) {
    walk(nodes, (node) => {
      if (node.kind !== "markdown") return;
      for (const block of node.blocks) {
        if (!(block.kind === "item" && block.taskLine !== undefined)) delete block.line;
      }
    });
  }
  return { nodes, problems, frontMatterLines };
}

/**
 * `:::` blocks become nodes, and each run of markdown between them one markdown node; a stray
 * `:::` also ends a run.
 */
function build(blocks: Block[], parent: string, strays: number[]): PageNode[] {
  const nodes: PageNode[] = [];
  let run: Block[] = [];
  const id = () => (parent.length > 0 ? `${parent}.${nodes.length}` : String(nodes.length));
  const flush = () => {
    const first = run[0];
    const last = run.at(-1);
    if (first === undefined || last === undefined) return;
    const out: PageBlock[] = [];
    flatten(run, out);
    nodes.push({
      kind: "markdown",
      id: id(),
      line: first.line,
      endLine: last.endLine,
      blocks: out,
    });
    run = [];
  };
  for (const b of blocks) {
    if (b.kind === "directive") {
      flush();
      const here = id();
      const node: ContainerNode = {
        kind: "container",
        id: here,
        line: b.line,
        name: b.name,
        ...parseHeader(b.rest),
        children: [],
      };
      nodes.push(node);
      node.children = build(b.children, here, strays);
    } else if (b.kind === "leaf") {
      flush();
      nodes.push({
        kind: "one-line",
        id: id(),
        line: b.line,
        name: b.name,
        ...parseHeader(b.rest),
      });
    } else if (b.kind !== "defs") {
      const previous = run.at(-1);
      if (previous && strays.some((line) => line > previous.endLine && line < b.line)) flush();
      run.push(b);
    }
  }
  flush();
  return nodes;
}

// ---------------------------------------------------------------------------------------------
// What the app reads

export interface Segment {
  key: string;
  kind: "heading" | "paragraph" | "item" | "task" | "quote" | "code" | "cell" | "html";
  text: string;
  tokens: Inline[];
  line?: number;
}

/** Visits every node in reading order, a container before what it holds. */
export function walk(nodes: PageNode[], visit: (node: PageNode) => void): void {
  const stack = [...nodes].reverse();
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    visit(node);
    if (node.kind === "container") {
      for (let i = node.children.length - 1; i >= 0; i--) {
        const child = node.children[i];
        if (child !== undefined) stack.push(child);
      }
    }
  }
}

/** The commentable text units of a page in reading order; a unit with no text is left out. */
export function segmentsOf(page: ParsedPage): Segment[] {
  const segments: Segment[] = [];
  const push = (
    key: string,
    kind: Segment["kind"],
    text: string,
    tokens: Inline[],
    line: number | undefined,
  ): void => {
    if (text.length === 0) return;
    segments.push(
      line === undefined ? { key, kind, text, tokens } : { key, kind, text, tokens, line },
    );
  };
  walk(page.nodes, (node) => {
    if (node.kind !== "markdown") return;
    for (const [index, block] of node.blocks.entries()) {
      const key = `${node.id}:${index}`;
      switch (block.kind) {
        case "heading":
          push(`${key}:0`, "heading", block.text, block.tokens, block.line);
          break;
        case "paragraph":
          push(
            `${key}:0`,
            block.quote > 0 ? "quote" : "paragraph",
            block.text,
            block.tokens,
            block.line,
          );
          break;
        case "item":
          push(
            `${key}:0`,
            block.checked === undefined ? "item" : "task",
            block.text,
            block.tokens,
            block.line,
          );
          break;
        case "code":
        case "html": {
          const offset = block.kind === "code" && block.fenced ? 1 : 0;
          for (const [part, line] of block.lines.entries()) {
            const at = block.line === undefined ? undefined : block.line + part + offset;
            push(`${key}:${part}`, block.kind, line, [{ text: line }], at);
          }
          break;
        }
        case "table": {
          const rows = [block.header, ...block.rows];
          for (const [r, row] of rows.entries()) {
            const at =
              block.line === undefined ? undefined : r === 0 ? block.line : block.rowLines?.[r - 1];
            for (const [c, cell] of row.entries()) {
              push(`${key}:${r}.${c}`, "cell", cell.text, cell.tokens, at);
            }
          }
          break;
        }
        case "hr":
          break;
      }
    }
  });
  return segments;
}

export function blocksOf(page: ParsedPage): PageBlock[] {
  const blocks: PageBlock[] = [];
  walk(page.nodes, (node) => {
    if (node.kind === "markdown") blocks.push(...node.blocks);
  });
  return blocks;
}

/**
 * Container markers, then the box. Each alternative takes one character or one marker, so it
 * cannot backtrack badly.
 */
const BOX = /^((?:[ \t>]|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t]))*)\[([ xX])\]/;

/**
 * Flips the box of the task whose box is on `line` (0-based) and changes nothing else; the
 * content comes back unchanged when the parser finds no task there.
 */
export function toggleTask(content: string, line: number): string {
  const isTask = blocksOf(parsePage(content)).some(
    (block) => block.kind === "item" && block.taskLine === line,
  );
  if (!isTask) return content;
  // The separators are kept, so every other byte of the page stays as it was.
  const parts = content.split(/(\r\n|\r|\n)/);
  const text = parts[line * 2];
  if (text === undefined) return content;
  const bom = line === 0 && text.startsWith("﻿") ? "﻿" : "";
  parts[line * 2] =
    bom +
    text
      .slice(bom.length)
      .replace(BOX, (_all, lead: string, mark: string) => `${lead}[${mark === " " ? "x" : " "}]`);
  return parts.join("");
}
