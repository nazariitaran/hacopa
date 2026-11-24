/**
 * Block structure: CommonMark 0.31.2, GFM tables and task items, and `:::` blocks, in one pass over
 * the lines. Written from the spec text. Lines are 0-based page lines.
 */
import type { Node } from "./inline.ts";
import {
  isSpaceOrTab,
  normalizeLabel,
  parseDestination,
  parseTitle,
  unescapeString,
} from "./scan.ts";

/** Quotes and list items open at once; deeper ones are text. */
export const MAX_NESTING = 100;
/** `:::` blocks open at once; deeper ones are text. */
export const MAX_BLOCK_DEPTH = 32;

export type Kind =
  | "document"
  | "quote"
  | "list"
  | "item"
  | "paragraph"
  | "heading"
  | "code"
  | "html"
  | "hr"
  | "table"
  | "directive"
  | "leaf"
  | "defs";
export type Align = "left" | "center" | "right" | undefined;

export class Block {
  kind: Kind;
  parent: Block | null = null;
  children: Block[] = [];
  line: number;
  endLine: number;
  lastLineBlank = false;
  /** paragraph, code and html lines; table rows are in `rows` */
  strings: string[] = [];
  lineNos: number[] = [];
  /** paragraph and heading: the raw inline content */
  content = "";
  level = 0;
  fenced = false;
  fenceChar = 0;
  fenceLength = 0;
  fenceOffset = 0;
  info = "";
  htmlType = 0;
  ordered = false;
  /** bullet character or ordered delimiter */
  marker = 0;
  start = 1;
  tight = true;
  markerOffset = 0;
  padding = 0;
  checked: boolean | undefined = undefined;
  taskLine = -1;
  align: Align[] = [];
  /** table: row 0 is the header */
  rows: string[][] = [];
  rowLines: number[] = [];
  name = "";
  rest = "";
  closed = false;
  headerIndented = false;
  inline: Node | null = null;
  cellInlines: Node[][] | null = null;
  constructor(kind: Kind, line: number) {
    this.kind = kind;
    this.line = line;
    this.endLine = line;
  }
}

export type ProblemRule =
  | "unknown-block"
  | "stray-close"
  | "unclosed-block"
  | "unclosed-fence"
  | "unclosed-html"
  | "too-deep";
export interface Issue {
  rule: ProblemRule;
  /** 1-based */
  line: number;
  /** the `:::` block's name, for a problem about one */
  name?: string;
}
export interface RefDef {
  href: string;
  title: string;
}
/** The names of the `:::` blocks and of the one-line `::` blocks. */
export interface Directives {
  containers: readonly string[];
  leaves: readonly string[];
}
export interface BlockOptions {
  gfm?: boolean;
  directives?: Directives;
  /** `- [ ]` with nothing after the box is a task (GFM says text) */
  emptyTasks?: boolean;
}

const OPEN = /^ {0,3}:::[ \t]*([A-Za-z][\w-]*)(.*)$/;
const CLOSE = /^ {0,3}:::[ \t]*$/;
const ONE_LINE = /^ {0,3}::([A-Za-z][\w-]*)(.*)$/;

const BLOCK_TAGS = new Set(
  "address article aside base basefont blockquote body caption center col colgroup dd details dialog dir div dl dt fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 head header hr html iframe legend li link main menu menuitem nav noframes ol optgroup option p param search section summary table tbody td tfoot th thead title tr track ul".split(
    " ",
  ),
);
const RAW_TAGS = /^<(?:script|pre|style|textarea)(?:[ \t>]|$)/i;
const RAW_END = /<\/(?:script|pre|style|textarea)>/i;
const END_MARKERS = ["", "", "-->", "?>", ">", "]]>"];
/** a complete open or closing tag alone on the line (HTML block type 7) */
const TAG_LINE =
  /^(?:<[A-Za-z][A-Za-z0-9-]*(?:[ \t]+[A-Za-z_:][A-Za-z0-9_.:-]*(?:[ \t]*=[ \t]*(?:[^ \t"'=<>`]+|'[^']*'|"[^"]*"))?)*[ \t]*\/?>|<\/[A-Za-z][A-Za-z0-9-]*[ \t]*>)[ \t]*$/;

/** Characters that can start a block other than a paragraph (after up to 3 spaces of indent). */
const STARTER = new Uint8Array(128);
for (const c of "#`~*+-_=<>0123456789|:") STARTER[c.charCodeAt(0)] = 1;

const canContain = (parent: Kind, child: Kind): boolean =>
  parent === "list"
    ? child === "item"
    : (parent === "document" ||
        parent === "quote" ||
        parent === "item" ||
        parent === "directive") &&
      child !== "item";

export interface ParsedBlocks {
  root: Block;
  refs: Map<string, RefDef>;
  issues: Issue[];
}

class BlockParser {
  readonly doc = new Block("document", 0);
  readonly stack: Block[] = [this.doc];
  readonly refs = new Map<string, RefDef>();
  readonly issues: Issue[] = [];
  readonly gfm: boolean;
  readonly emptyTasks: boolean;
  readonly directives: Directives | undefined;
  line = "";
  ln = 0;
  offset = 0;
  column = 0;
  partialTab = false;
  nn = 0;
  nnCol = 0;
  nnValid = false;
  indent = 0;
  blank = false;
  lastMatched = 0;
  unmatchedClosed = true;
  /** open quotes and items */
  nest = 0;
  /** open directives: stack[1..dirCount] */
  dirCount = 0;

  constructor(options: BlockOptions) {
    this.gfm = options.gfm !== false;
    this.emptyTasks = options.emptyTasks === true;
    this.directives = options.directives;
  }

  get tip(): Block {
    return this.stack[this.stack.length - 1] ?? this.doc;
  }

  // ---- position within the line; columns count tabs to the next multiple of 4

  findNN(): void {
    if (!this.nnValid || this.offset > this.nn) {
      const line = this.line;
      let i = this.offset;
      let col = this.column;
      for (;;) {
        const c = line.charCodeAt(i);
        if (c === 32) col++;
        else if (c === 9) col += 4 - (col % 4);
        else break;
        i++;
      }
      this.nn = i;
      this.nnCol = col;
      this.nnValid = true;
    }
    this.indent = this.nnCol - this.column;
    this.blank = this.nn >= this.line.length;
  }

  advanceNN(): void {
    this.findNN();
    this.offset = this.nn;
    this.column = this.nnCol;
    this.partialTab = false;
  }

  advanceOffset(count: number, columns: boolean): void {
    const line = this.line;
    while (count > 0 && this.offset < line.length) {
      if (line.charCodeAt(this.offset) === 9) {
        const toTab = 4 - (this.column % 4);
        if (columns) {
          this.partialTab = toTab > count;
          const step = Math.min(count, toTab);
          this.column += step;
          if (!this.partialTab) this.offset++;
          count -= step;
        } else {
          this.partialTab = false;
          this.column += toTab;
          this.offset++;
          count--;
        }
      } else {
        this.partialTab = false;
        this.offset++;
        this.column++;
        count--;
      }
    }
  }

  /** The rest of the line from the offset, a partly used tab turned into its remaining spaces. */
  restOfLine(): string {
    if (this.partialTab) {
      const spaces = 4 - (this.column % 4);
      return " ".repeat(spaces) + this.line.slice(this.offset + 1);
    }
    return this.line.slice(this.offset);
  }

  // ---- the open-block stack

  pop(endLine: number): void {
    const b = this.stack.pop();
    if (b === undefined) return;
    if (b.kind === "quote" || b.kind === "item") this.nest--;
    else if (b.kind === "directive") this.dirCount--;
    this.finalize(b, endLine);
  }

  closeUnmatched(): void {
    if (this.unmatchedClosed) return;
    while (this.stack.length - 1 > this.lastMatched) this.pop(this.ln - 1);
    this.unmatchedClosed = true;
  }

  addChild(kind: Kind, line = this.ln): Block {
    this.closeUnmatched();
    while (!canContain(this.tip.kind, kind)) this.pop(this.ln - 1);
    const b = new Block(kind, line);
    b.parent = this.tip;
    this.tip.children.push(b);
    this.stack.push(b);
    if (kind === "quote" || kind === "item") this.nest++;
    return b;
  }

  closeTo(depth: number, endLine: number): void {
    while (this.stack.length - 1 > depth) this.pop(endLine);
  }

  // ---- lines

  run(lines: string[]): ParsedBlocks {
    for (const [i, line] of lines.entries()) this.processLine(line, i);
    const last = Math.max(0, lines.length - 1);
    while (this.stack.length > 1) {
      const b = this.tip;
      if (b.kind === "code" && b.fenced) this.issue("unclosed-fence", b.line);
      else if (b.kind === "html" && b.htmlType <= 5) this.issue("unclosed-html", b.line);
      else if (b.kind === "directive") this.issue("unclosed-block", b.line, b.name);
      this.pop(last);
    }
    this.finalize(this.doc, last);
    this.issues.sort((a, b) => a.line - b.line);
    return { root: this.doc, refs: this.refs, issues: this.issues };
  }

  issue(rule: ProblemRule, line: number, name?: string): void {
    this.issues.push(
      name === undefined ? { rule, line: line + 1 } : { rule, line: line + 1, name },
    );
  }

  processLine(line: string, ln: number): void {
    this.line = line;
    this.ln = ln;
    this.offset = 0;
    this.column = 0;
    this.partialTab = false;
    this.nnValid = false;
    const stack = this.stack;

    // 1. which open blocks does this line continue?
    let matched = 0;
    for (let i = 1; i < stack.length; i++) {
      const open = stack[i];
      const r = open === undefined ? 1 : this.continues(open);
      if (r === 0) matched = i;
      else if (r === 2) {
        this.lineDone();
        return;
      } else break;
    }
    this.lastMatched = matched;
    this.unmatchedClosed = matched === stack.length - 1;
    let container = stack[matched] ?? this.doc;

    // 2. a `:::` line, unless it is the content of code or HTML
    if (
      this.directives &&
      container.kind !== "code" &&
      container.kind !== "html" &&
      this.directive(this.directives)
    )
      return;

    // 3. new block starts
    let consumed = false;
    while (container.kind !== "code" && container.kind !== "html") {
      this.findNN();
      const c = this.line.charCodeAt(this.nn);
      if (this.indent < 4 && !(c < 128 && STARTER[c])) {
        this.advanceNN();
        break;
      }
      const r = this.start(container);
      if (r === 0) {
        this.advanceNN();
        break;
      }
      container = this.tip;
      if (r === 3) {
        consumed = true;
        break;
      }
      if (r === 2) break;
    }
    if (consumed) {
      this.lineDone();
      return;
    }

    // 4. lazy paragraph continuation, or add the line to the container
    if (!this.unmatchedClosed && !this.blank && this.tip.kind === "paragraph") {
      this.addParagraphLine(this.tip);
      this.lineDone();
      return;
    }
    this.closeUnmatched();
    container = this.tip;
    const lastChild = container.children.at(-1);
    if (this.blank && lastChild !== undefined) lastChild.lastLineBlank = true;
    container.lastLineBlank =
      this.blank &&
      !(
        container.kind === "quote" ||
        (container.kind === "code" && container.fenced) ||
        (container.kind === "item" && container.children.length === 0 && container.line === ln)
      );
    for (let p = container.parent; p; p = p.parent) p.lastLineBlank = false;
    switch (container.kind) {
      case "paragraph":
        this.addParagraphLine(container);
        break;
      case "code":
        container.strings.push(this.restOfLine());
        container.endLine = ln;
        break;
      case "html": {
        const text = this.restOfLine();
        container.strings.push(text);
        container.endLine = ln;
        const t = container.htmlType;
        if (
          t >= 1 &&
          t <= 5 &&
          (t === 1 ? RAW_END.test(text) : text.includes(END_MARKERS[t] ?? ""))
        )
          this.pop(ln);
        break;
      }
      case "table":
        this.addRow(container);
        break;
      default:
        if (!this.blank) this.addParagraphLine(this.addChild("paragraph"));
    }
  }

  /** a consumed or lazy line is not blank: open blocks no longer end with a blank line */
  lineDone(): void {
    for (const b of this.stack) b.lastLineBlank = false;
  }

  addParagraphLine(p: Block): void {
    // The indent before it was stripped (advanceNN keeps it): a line indented 4 or more columns
    // cannot be a table header.
    p.headerIndented = this.indent >= 4;
    p.strings.push(this.restOfLine());
    p.lineNos.push(this.ln);
    p.endLine = this.ln;
  }

  /** 0 = continues, 1 = does not, 2 = continues and the line is used up (closing fence) */
  continues(b: Block): number {
    switch (b.kind) {
      case "document":
      case "directive":
      case "list":
        return 0;
      case "quote":
        this.findNN();
        if (this.indent < 4 && this.line.charCodeAt(this.nn) === 62) {
          this.advanceNN();
          this.advanceOffset(1, false);
          if (isSpaceOrTab(this.line.charCodeAt(this.offset))) this.advanceOffset(1, true);
          b.endLine = this.ln;
          return 0;
        }
        return 1;
      case "item":
        this.findNN();
        if (this.blank) {
          if (b.children.length === 0) return 1;
          this.advanceNN();
          return 0;
        }
        if (this.indent >= b.markerOffset + b.padding) {
          this.advanceOffset(b.markerOffset + b.padding, true);
          return 0;
        }
        return 1;
      case "code":
        if (b.fenced) {
          this.findNN();
          const line = this.line;
          if (this.indent < 4 && line.charCodeAt(this.nn) === b.fenceChar) {
            let i = this.nn;
            while (line.charCodeAt(i) === b.fenceChar) i++;
            if (i - this.nn >= b.fenceLength) {
              while (isSpaceOrTab(line.charCodeAt(i))) i++;
              if (i >= line.length) {
                b.endLine = this.ln;
                this.pop(this.ln);
                return 2;
              }
            }
          }
          for (let k = b.fenceOffset; k > 0 && isSpaceOrTab(line.charCodeAt(this.offset)); k--)
            this.advanceOffset(1, true);
          return 0;
        }
        this.findNN();
        if (this.indent >= 4) this.advanceOffset(4, true);
        else if (this.blank) this.advanceNN();
        else return 1;
        return 0;
      case "html":
        this.findNN();
        return this.blank && b.htmlType >= 6 ? 1 : 0;
      case "paragraph":
      case "table":
        this.findNN();
        return this.blank ? 1 : 0;
      default:
        return 1;
    }
  }

  /** 0: no start; 1: a container opened; 2: a leaf opened, content still to add; 3: line used */
  start(container: Block): number {
    // The live tip: an unmatched paragraph this line would continue lazily, or the container just
    // opened.
    const tipBefore = this.tip;
    const line = this.line;
    const nn = this.nn;
    const c = line.charCodeAt(nn);
    const indented = this.indent >= 4;
    const tipIsPara = tipBefore.kind === "paragraph";

    if (indented) {
      if (tipIsPara || this.blank) return 0;
      this.advanceOffset(4, true);
      this.closeUnmatched();
      this.addChild("code");
      return 2;
    }

    // block quote
    if (c === 62) {
      if (this.openNesting() >= MAX_NESTING) return this.tooDeep();
      this.advanceNN();
      this.advanceOffset(1, false);
      if (isSpaceOrTab(line.charCodeAt(this.offset))) this.advanceOffset(1, true);
      this.addChild("quote");
      return 1;
    }

    // ATX heading
    if (c === 35) {
      let i = nn;
      while (line.charCodeAt(i) === 35 && i - nn < 7) i++;
      const level = i - nn;
      if (level <= 6 && (i >= line.length || isSpaceOrTab(line.charCodeAt(i)))) {
        const h = this.addChild("heading");
        h.level = level;
        h.content = atxContent(line, i);
        this.pop(this.ln);
        return 3;
      }
    }

    // fenced code
    if (c === 96 || c === 126) {
      let i = nn;
      while (line.charCodeAt(i) === c) i++;
      const length = i - nn;
      if (length >= 3) {
        const info = line.slice(i);
        if (c !== 96 || !info.includes("`")) {
          const b = this.addChild("code");
          b.fenced = true;
          b.fenceChar = c;
          b.fenceLength = length;
          b.fenceOffset = this.indent;
          b.info = unescapeString(info.trim());
          return 3;
        }
      }
    }

    // HTML block
    if (c === 60) {
      const t = htmlStart(line.slice(nn), tipIsPara);
      if (t > 0) {
        const b = this.addChild("html");
        b.htmlType = t;
        return 2;
      }
    }

    // setext heading underline, or a table delimiter row under a paragraph
    if (container.kind === "paragraph") {
      if ((c === 61 || c === 45) && isUnderline(line, nn, c)) {
        this.extractRefs(container);
        if (container.strings.length > 0) {
          container.kind = "heading";
          container.level = c === 61 ? 1 : 2;
          container.content = trimEnd(container.strings.join("\n"));
          container.line = container.lineNos[0] ?? container.line;
          container.endLine = this.ln;
          this.closeUnmatched();
          this.pop(this.ln);
          return 3;
        }
      }
      if (this.gfm && this.tableStart(container)) return 3;
    }

    // thematic break
    if ((c === 42 || c === 45 || c === 95) && isThematicBreak(line, nn, c)) {
      this.addChild("hr");
      this.pop(this.ln);
      return 3;
    }

    // list item
    if (c === 42 || c === 43 || c === 45 || (c >= 48 && c <= 57)) return this.listItem(container);
    return 0;
  }

  /**
   * Quotes and items open under a block this line starts. A new block first closes the blocks the
   * line does not continue, so only the matched prefix counts while those are still open.
   */
  openNesting(): number {
    if (this.unmatchedClosed || this.nest < MAX_NESTING) return this.nest;
    let open = 0;
    for (let i = 1; i <= this.lastMatched; i++) {
      const kind = this.stack[i]?.kind;
      if (kind === "quote" || kind === "item") open++;
    }
    return open;
  }

  tooDeep(): number {
    const last = this.issues.at(-1);
    const reported =
      last?.rule === "too-deep" && last.name === undefined && last.line === this.ln + 1;
    if (!reported) this.issue("too-deep", this.ln);
    return 0;
  }

  listItem(container: Block): number {
    const line = this.line;
    const nn = this.nn;
    const c = line.charCodeAt(nn);
    let ordered = false;
    let start = 1;
    let marker = c;
    let end = nn + 1;
    if (c >= 48 && c <= 57) {
      let i = nn;
      while (i - nn < 10 && line.charCodeAt(i) >= 48 && line.charCodeAt(i) <= 57) i++;
      const d = line.charCodeAt(i);
      if (i - nn > 9 || (d !== 46 && d !== 41)) return 0;
      ordered = true;
      start = Number.parseInt(line.slice(nn, i), 10);
      marker = d;
      end = i + 1;
    }
    const after = line.charCodeAt(end);
    if (end < line.length && !isSpaceOrTab(after)) return 0;
    // A first item interrupting a paragraph must start with 1 and hold text. A lazy line is not
    // an interruption here.
    const sameList =
      container.kind === "list" && container.ordered === ordered && container.marker === marker;
    if (container.kind === "paragraph") {
      if (ordered && start !== 1) return 0;
      let k = end;
      while (isSpaceOrTab(line.charCodeAt(k))) k++;
      if (k >= line.length) return 0;
    }
    if (this.openNesting() >= MAX_NESTING) return this.tooDeep();
    const markerOffset = this.indent;
    this.advanceNN();
    this.advanceOffset(end - nn, true);
    // columns of white space after the marker, counted up to 5
    const startCol = this.column;
    let i = this.offset;
    let col = startCol;
    while (col - startCol < 5 && isSpaceOrTab(line.charCodeAt(i))) {
      col += line.charCodeAt(i) === 9 ? 4 - (col % 4) : 1;
      i++;
    }
    let k = i;
    while (isSpaceOrTab(line.charCodeAt(k))) k++;
    const blankItem = k >= line.length;
    const spaces = col - startCol;
    let padding: number;
    if (blankItem || spaces >= 5 || spaces < 1) {
      padding = end - nn + 1;
      if (!blankItem && isSpaceOrTab(line.charCodeAt(this.offset))) this.advanceOffset(1, true);
    } else {
      padding = end - nn + spaces;
      this.advanceOffset(spaces, true);
    }
    if (!sameList) {
      const list = this.addChild("list");
      list.ordered = ordered;
      list.marker = marker;
      list.start = start;
    }
    const item = this.addChild("item");
    item.ordered = ordered;
    item.marker = marker;
    item.markerOffset = markerOffset;
    item.padding = padding;
    return 1;
  }

  tableStart(p: Block): boolean {
    if (p.strings.length === 0 || p.headerIndented) return false;
    const delimiter = this.line.slice(this.nn);
    const last = p.strings.at(-1) ?? "";
    if (!delimiter.includes("|") && !last.includes("|")) return false;
    const cells = splitRow(delimiter);
    if (cells.length === 0) return false;
    const align: Align[] = [];
    for (const cell of cells) {
      if (!/^:?-+:?$/.test(cell)) return false;
      const left = cell.charCodeAt(0) === 58;
      const right = cell.charCodeAt(cell.length - 1) === 58;
      align.push(left && right ? "center" : left ? "left" : right ? "right" : undefined);
    }
    const header = splitRow(last);
    if (header.length !== cells.length) return false;
    const headerLine = p.lineNos.at(-1) ?? this.ln - 1;
    p.strings.pop();
    p.lineNos.pop();
    this.closeUnmatched();
    if (p.strings.length === 0) {
      this.stack.pop();
      p.parent?.children.pop();
    } else {
      p.endLine = p.lineNos.at(-1) ?? p.line;
      this.pop(headerLine - 1);
    }
    const table = this.addChild("table", headerLine);
    table.align = align;
    table.rows.push(header);
    table.endLine = this.ln;
    return true;
  }

  addRow(table: Block): void {
    const cells = splitRow(this.line.slice(this.offset));
    const width = table.align.length;
    cells.length = Math.min(cells.length, width);
    while (cells.length < width) cells.push("");
    table.rows.push(cells);
    table.rowLines.push(this.ln);
    table.endLine = this.ln;
  }

  /** `:::`, `::: name` or `::name` at indent 0-3 of the raw line. True when the line was used. */
  directive(dirs: Directives): boolean {
    const raw = this.line;
    let i = 0;
    while (i < 3 && raw.charCodeAt(i) === 32) i++;
    if (raw.charCodeAt(i) !== 58 || raw.charCodeAt(i + 1) !== 58) return false;
    const ln = this.ln;
    if (raw.charCodeAt(i + 2) === 58) {
      if (CLOSE.test(raw)) {
        if (this.dirCount === 0) {
          this.issue("stray-close", ln);
          this.closeTo(0, ln - 1);
        } else {
          this.closeTo(this.dirCount, ln - 1);
          const d = this.tip;
          d.closed = true;
          d.endLine = ln;
          this.pop(ln);
        }
        return true;
      }
      const m = OPEN.exec(raw);
      if (!m) return false;
      const [, name = "", rest = ""] = m;
      if (!dirs.containers.includes(name)) {
        this.issue("unknown-block", ln, name);
        return false;
      }
      if (this.dirCount >= MAX_BLOCK_DEPTH) {
        this.issue("too-deep", ln, name);
        return false;
      }
      this.closeTo(this.dirCount, ln - 1);
      const d = this.addChild("directive");
      d.name = name;
      d.rest = rest;
      this.dirCount++;
      return true;
    }
    const m = ONE_LINE.exec(raw);
    if (!m) return false;
    const [, name = "", rest = ""] = m;
    if (!dirs.leaves.includes(name)) {
      this.issue("unknown-block", ln, name);
      return false;
    }
    this.closeTo(this.dirCount, ln - 1);
    const leaf = new Block("leaf", ln);
    leaf.name = name;
    leaf.rest = rest;
    leaf.parent = this.tip;
    this.tip.children.push(leaf);
    this.lineDone();
    return true;
  }

  // ---- closing blocks

  finalize(b: Block, endLine: number): void {
    const last = b.children.at(-1);
    if (last !== undefined) {
      b.endLine = Math.max(b.endLine, last.endLine);
    } else if (
      b.kind === "quote" ||
      b.kind === "item" ||
      b.kind === "list" ||
      b.kind === "directive"
    )
      b.endLine = Math.max(b.endLine, Math.min(endLine, b.line));
    switch (b.kind) {
      case "paragraph": {
        this.extractRefs(b);
        // Only definitions: kept as a block that shows nothing, since a blank line after it still
        // makes a list loose.
        if (b.strings.length === 0) {
          b.kind = "defs";
          return;
        }
        b.line = b.lineNos[0] ?? b.line;
        b.content = trimEnd(b.strings.join("\n"));
        break;
      }
      case "code":
        if (!b.fenced) {
          let n = b.strings.length;
          while (n > 0 && /^[ \t]*$/.test(b.strings[n - 1] ?? "")) n--;
          b.strings.length = n;
          b.endLine = b.line + Math.max(0, n - 1);
        }
        break;
      case "list":
        b.tight = isTight(b);
        b.endLine = last?.endLine ?? b.line;
        break;
      case "item":
        if (this.gfm) this.task(b);
        break;
    }
  }

  task(item: Block): void {
    const p = item.children.find((c) => c.kind !== "defs");
    if (p?.kind !== "paragraph") return;
    const s = p.strings[0] ?? "";
    const box = s.charCodeAt(1);
    if (
      s.charCodeAt(0) !== 91 ||
      s.charCodeAt(2) !== 93 ||
      !(box === 32 || box === 120 || box === 88)
    )
      return;
    if (
      s.length === 3 ? !(p.strings.length > 1 || this.emptyTasks) : !isSpaceOrTab(s.charCodeAt(3))
    )
      return;
    item.checked = box !== 32;
    item.taskLine = p.lineNos[0] ?? p.line;
    p.strings[0] = s.slice(3).replace(/^[ \t]+/, "");
    p.content = trimEnd(p.strings.join("\n").replace(/^[ \t\n]+/, ""));
  }

  /**
   * Link reference definitions at the start of a paragraph: registered (the first wins) and
   * removed, whole lines at a time.
   */
  extractRefs(p: Block): void {
    if (p.strings[0]?.charCodeAt(0) !== 91) return;
    const content = p.strings.join("\n");
    let pos = 0;
    let lines = 0;
    while (pos < content.length && content.charCodeAt(pos) === 91) {
      const def = parseRefDef(content, pos);
      if (!def) break;
      if (!this.refs.has(def.label)) this.refs.set(def.label, { href: def.href, title: def.title });
      for (let i = pos; i < def.end; i++) if (content.charCodeAt(i) === 10) lines++;
      pos = def.end;
      if (pos >= content.length) lines = p.strings.length;
    }
    if (lines > 0) {
      p.strings.splice(0, lines);
      p.lineNos.splice(0, lines);
    }
  }
}

/**
 * Trailing spaces and tabs removed. A loop, not /[ \t]+$/, which backtracks quadratically on long
 * inner runs of spaces.
 */
function trimEnd(s: string): string {
  let e = s.length;
  while (e > 0 && isSpaceOrTab(s.charCodeAt(e - 1))) e--;
  return e === s.length ? s : s.slice(0, e);
}

function isTight(list: Block): boolean {
  const items = list.children;
  for (const [i, item] of items.entries()) {
    const lastItem = i === items.length - 1;
    if (!lastItem && endsWithBlank(item)) return false;
    const kids = item.children;
    for (const [j, kid] of kids.entries()) {
      if (endsWithBlank(kid) && (!lastItem || j < kids.length - 1)) return false;
    }
  }
  return true;
}

function endsWithBlank(start: Block): boolean {
  let b: Block | undefined = start;
  while (b) {
    if (b.lastLineBlank) return true;
    b = b.kind === "list" || b.kind === "item" ? b.children.at(-1) : undefined;
  }
  return false;
}

function atxContent(line: string, from: number): string {
  let s = from;
  let e = line.length;
  while (s < e && isSpaceOrTab(line.charCodeAt(s))) s++;
  while (e > s && isSpaceOrTab(line.charCodeAt(e - 1))) e--;
  let h = e;
  while (h > s && line.charCodeAt(h - 1) === 35) h--;
  if (h < e && (h === s || isSpaceOrTab(line.charCodeAt(h - 1)))) {
    e = h;
    while (e > s && isSpaceOrTab(line.charCodeAt(e - 1))) e--;
  }
  return line.slice(s, e);
}

function isUnderline(line: string, from: number, c: number): boolean {
  let i = from;
  while (line.charCodeAt(i) === c) i++;
  while (isSpaceOrTab(line.charCodeAt(i))) i++;
  return i >= line.length;
}

function isThematicBreak(line: string, from: number, c: number): boolean {
  let count = 0;
  for (let i = from; i < line.length; i++) {
    const d = line.charCodeAt(i);
    if (d === c) count++;
    else if (!isSpaceOrTab(d)) return false;
  }
  return count >= 3;
}

/** HTML block start condition 1-7 for the text from the first non-space, or 0. */
function htmlStart(s: string, tipIsPara: boolean): number {
  const c = s.charCodeAt(1);
  if (c === 33) {
    if (s.startsWith("<!--")) return 2;
    if (s.startsWith("<![CDATA[")) return 5;
    const d = s.charCodeAt(2);
    if ((d >= 65 && d <= 90) || (d >= 97 && d <= 122)) return 4;
    return 0;
  }
  if (c === 63) return 3;
  if (RAW_TAGS.test(s)) return 1;
  let i = c === 47 ? 2 : 1;
  const from = i;
  while (i < s.length && i - from < 12) {
    const d = s.charCodeAt(i);
    if ((d >= 65 && d <= 90) || (d >= 97 && d <= 122) || (d >= 48 && d <= 57)) i++;
    else break;
  }
  if (i > from && BLOCK_TAGS.has(s.slice(from, i).toLowerCase())) {
    const d = s.charCodeAt(i);
    if (
      i >= s.length ||
      d === 32 ||
      d === 9 ||
      d === 62 ||
      (d === 47 && s.charCodeAt(i + 1) === 62)
    )
      return 6;
  }
  if (
    !tipIsPara &&
    s.length < 100_000 &&
    TAG_LINE.test(s) &&
    !/^<(?:script|style|pre|textarea)\b/i.test(s)
  )
    return 7;
  return 0;
}

/**
 * Cells of a table row: split on unescaped pipes, outer pipes optional, `\|` kept for the inline
 * step to read as `|`.
 */
export function splitRow(row: string): string[] {
  let s = 0;
  let e = row.length;
  while (s < e && isSpaceOrTab(row.charCodeAt(s))) s++;
  while (e > s && isSpaceOrTab(row.charCodeAt(e - 1))) e--;
  if (row.charCodeAt(s) === 124) s++;
  if (e > s && row.charCodeAt(e - 1) === 124 && row.charCodeAt(e - 2) !== 92) e--;
  const cells: string[] = [];
  let from = s;
  for (let i = s; i < e; i++) {
    const c = row.charCodeAt(i);
    if (c === 92) i++;
    else if (c === 124) {
      cells.push(row.slice(from, i).trim().replace(/\\\|/g, "|"));
      from = i + 1;
    }
  }
  if (e > s || cells.length === 0) cells.push(row.slice(from, e).trim().replace(/\\\|/g, "|"));
  return cells;
}

/** One link reference definition at `pos`, ending at the end of a line. */
export function parseRefDef(
  s: string,
  pos: number,
): { label: string; href: string; title: string; end: number } | null {
  let j = pos + 1;
  while (j < s.length && j - pos <= 1000) {
    const c = s.charCodeAt(j);
    if (c === 92) j += 2;
    else if (c === 91) return null;
    else if (c === 93) break;
    else j++;
  }
  if (s.charCodeAt(j) !== 93 || j - pos - 1 > 999) return null;
  const label = normalizeLabel(s.slice(pos + 1, j));
  if (label.length === 0) return null;
  j++;
  if (s.charCodeAt(j) !== 58) return null;
  j = skipSpaceOneNewline(s, j + 1);
  const dest = parseDestination(s, j);
  if (!dest || dest.end === j) return null;
  if (dest.value.length === 0 && s.charCodeAt(j) !== 60) return null;
  const afterDest = dest.end;
  const k = skipSpaceOneNewline(s, afterDest);
  if (k > afterDest) {
    const t = parseTitle(s, k);
    if (t) {
      let e = t.end;
      while (isSpaceOrTab(s.charCodeAt(e))) e++;
      if (e >= s.length || s.charCodeAt(e) === 10)
        return { label, href: dest.value, title: t.value, end: e >= s.length ? e : e + 1 };
    }
  }
  let e = afterDest;
  while (isSpaceOrTab(s.charCodeAt(e))) e++;
  if (e >= s.length || s.charCodeAt(e) === 10)
    return { label, href: dest.value, title: "", end: e >= s.length ? e : e + 1 };
  return null;
}

function skipSpaceOneNewline(s: string, i: number): number {
  while (isSpaceOrTab(s.charCodeAt(i))) i++;
  if (s.charCodeAt(i) === 10) {
    i++;
    while (isSpaceOrTab(s.charCodeAt(i))) i++;
  }
  return i;
}

export function splitLines(source: string): string[] {
  const lines = source.split(/\r\n|\r|\n/);
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

export function parseBlocks(source: string, options: BlockOptions = {}): ParsedBlocks {
  const text = source.includes("\0") ? source.replace(/\0/g, "�") : source;
  return new BlockParser(options).run(splitLines(text));
}
