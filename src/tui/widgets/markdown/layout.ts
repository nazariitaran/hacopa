// A parsed page and a width give the page's lines of runs. Pure: no OpenTUI or React.
import type { Icons } from "../../../core/icons.ts";
import { checkBlocks } from "../../../core/markdown/block-check.ts";
import type { PageCheckProblem, PageCheckRule } from "../../../core/markdown/page-check.ts";
import type {
  CodeBlock,
  Inline,
  MarkdownNode,
  PageBlock,
  PageNode,
  ParsedPage,
  TextBlock,
} from "../../../core/markdown/segments.ts";
import { type CodeFiletype, codeFiletype } from "../../../core/markdown/syntax/filetypes.ts";
import type { TokenSpan } from "../../../core/markdown/syntax/scanner.ts";
import { sanitize } from "../../../core/sanitize.ts";
import type { ColourToken } from "../../../core/themes/tokens.ts";
import {
  CODE,
  indexedRuns,
  MIN_SCROLL_INNER,
  maxScrollOf,
  regionRuns,
  thumbOf,
} from "./code-scroll.ts";
import {
  type BlockViews,
  cells,
  cutRuns,
  type FenceViews,
  fenceViewOf,
  type HScrollActions,
  type Laid,
  type MarkdownStops,
  type PageLayout,
  type PageLine,
  padRuns,
  prefixed,
  type ReaderData,
  type Run,
  type RunStyle,
  runsWidth,
  type ScrollRegion,
  type Stop,
  type StopActions,
  type StopSpan,
  stacked,
  type ViewContext,
  type ViewState,
} from "./runs.ts";
import { headerBase, tableLines } from "./table.ts";
import { BLOCK_VIEWS, FENCE_VIEWS, MARKDOWN_STOPS } from "./views.ts";
import { type TokenLooks, tokenStyle, wrapChars, wrapPieces, wrapTokens } from "./wrap.ts";

/**
 * The colours of a code block's text, or none while it has none: the block draws plain. It is
 * asked only for a fence in a grammar hacopa highlights, with the block's text as `codeText()`
 * gives it.
 */
export type CodeColours = (
  filetype: CodeFiletype,
  text: string,
) => readonly TokenSpan[] | undefined;

/** A longer code block draws plain: the highlighter is not asked for it. */
export const MOST_HIGHLIGHTED_CHARS = 100_000;

export interface LayoutOptions {
  readonly width: number;
  readonly icons: Icons;
  /** `BLOCK_VIEWS` unless given. */
  readonly views?: BlockViews;
  /** `MARKDOWN_STOPS` unless given. */
  readonly markdownStops?: MarkdownStops;
  /** `FENCE_VIEWS` unless given. */
  readonly fenceViews?: FenceViews;
  readonly state?: ViewState;
  readonly data?: Partial<ReaderData>;
  /** False unless given. */
  readonly readOnly?: boolean;
  /** The terminal's height, when known; a diagram keeps to a part of it. */
  readonly screenRows?: number;
  /** A page line as written, 0-based; a one-line block with no view draws its own. */
  readonly sourceLine?: (line: number) => string;
  /** No code block is coloured unless given. */
  readonly code?: CodeColours;
  /** Given, a code block too wide for its room scrolls sideways; its lines wrap unless given. */
  readonly hscroll?: HScrollActions;
  /** Problems to mark inline on refused blocks; parser and block-spec problems unless given. */
  readonly problems?: readonly PageCheckProblem[];
}

const TEXT: RunStyle = { fg: "text" };
const QUOTE: RunStyle = { fg: "text", italic: true };
const MUTED: RunStyle = { fg: "mutedText" };
const HEADING_MAJOR: RunStyle = { fg: "accent", bold: true };
const HEADING_MINOR: RunStyle = { fg: "text", bold: true };
const BAR: RunStyle = { fg: "mutedText" };
const RULE: RunStyle = { fg: "border" };
const WARNING: RunStyle = { fg: "warning" };
const CODE_LABEL: RunStyle = { fg: "text", bg: "codeLabel" };
/** One style object per token, so the wrapper joins neighbouring runs of one colour. */
const CODE_STYLES = new Map<ColourToken, RunStyle>();

function codeStyle(token: ColourToken): RunStyle {
  let style = CODE_STYLES.get(token);
  if (style === undefined) {
    style = { fg: token, bg: "surface" };
    CODE_STYLES.set(token, style);
  }
  return style;
}

/** A code block's lines as drawn and as the highlighter is given them: tabs made 4 spaces. */
export function codeLines(block: CodeBlock): string[] {
  return block.lines.map((line) => line.replace(/\t/g, "    "));
}

/** A code block's text as the highlighter is given it. */
export function codeText(block: CodeBlock): string {
  return codeLines(block).join("\n");
}

/** The colours of a fenced block in a grammar hacopa highlights, once they came. */
function blockColours(block: CodeBlock, code: CodeColours | undefined) {
  if (code === undefined || !block.fenced) return undefined;
  const filetype = codeFiletype(block.lang);
  if (filetype === undefined) return undefined;
  const text = codeText(block);
  return text.length > MOST_HIGHLIGHTED_CHARS ? undefined : code(filetype, text);
}

/** A line of code cut into stretches by the spans; `next` is the first span not yet passed. */
function linePieces(
  line: string,
  start: number,
  spans: readonly TokenSpan[],
  next: { at: number },
): { text: string; style: RunStyle }[] {
  const end = start + line.length;
  const pieces: { text: string; style: RunStyle }[] = [];
  let at = start;
  while (next.at < spans.length) {
    const span = spans[next.at];
    if (span === undefined || span.start >= end) break;
    if (span.end <= at) {
      next.at++;
      continue;
    }
    const from = Math.max(at, span.start);
    const to = Math.min(end, span.end);
    if (from > at) pieces.push({ text: line.slice(at - start, from - start), style: CODE });
    pieces.push({ text: line.slice(from - start, to - start), style: codeStyle(span.token) });
    at = to;
    if (span.end <= end) next.at++;
    else break;
  }
  if (at < end) pieces.push({ text: line.slice(at - start), style: CODE });
  return pieces;
}
const CHECKED: RunStyle = { fg: "success" };
const UNCHECKED: RunStyle = { fg: "accent" };
const BULLETS = ["•", "◦", "▪"];
const BAR_TEXT = "│ ";

/** Rules whose problems belong to a refused block and carry an inline warning mark. */
const BLOCK_PROBLEM_RULES = new Set<PageCheckRule>([
  "unknown-block",
  "unclosed-block",
  "too-deep",
  "unknown-attribute",
  "bad-value",
  "missing-attribute",
  "misplaced-block",
  "unknown-status",
  "unknown-milestone",
  "unknown-plan",
]);

/** Rules emitted on markdown paragraphs/items where an unknown or over-nested block fell back to text. */
const FALLBACK_BLOCK_RULES = new Set<PageCheckRule>(["unknown-block", "too-deep"]);

/** Index inline block problems by 0-based page line. */
function indexBlockProblems(
  problems: readonly PageCheckProblem[],
): ReadonlyMap<number, readonly PageCheckProblem[]> {
  const byLine = new Map<number, PageCheckProblem[]>();
  for (const problem of problems) {
    if (!BLOCK_PROBLEM_RULES.has(problem.rule)) continue;
    const line = problem.line - 1;
    let list = byLine.get(line);
    if (list === undefined) {
      list = [];
      byLine.set(line, list);
    }
    list.push(problem);
  }
  return byLine;
}

/** Warning lines drawn inline above a refused block. */
function warningLines(
  problems: readonly PageCheckProblem[],
  width: number,
  icons: Icons,
  before: readonly Run[] = [],
): PageLine[] {
  const room = Math.max(1, width - runsWidth(before));
  const lines: PageLine[] = [];
  for (const problem of problems) {
    const wrapped = wrapTokens(
      [{ text: `${icons.warning} ${sanitize(problem.message)}` }],
      WARNING,
      room,
      undefined,
    );
    withLead(wrapped, before, before, lines);
  }
  return lines;
}

/** A state that keeps nothing, for a layout with no reader around it. */
const NO_STATE: ViewState = {
  get: (_key, initial) => initial,
  set() {},
};

/** The least width the text of a nested block keeps; indents and bars past it are cut. */
function textRoom(width: number): number {
  return Math.min(width, Math.max(8, Math.floor(width / 3)));
}

/** The item a list level belongs to: its quote level, mark width, and list kind. */
interface Frame {
  readonly quote: number;
  readonly cells: number;
  readonly ordered: boolean;
  readonly task: boolean;
}

/**
 * What goes before a block's lines at a list depth and a quote level: indents and quote bars, cut
 * to leave the text its room. Every character of it is one cell.
 */
function lead(frames: readonly Frame[], depth: number, quote: number, width: number): Run[] {
  const runs: Run[] = [];
  let room = width - textRoom(width);
  const add = (text: string, style: RunStyle) => {
    if (room <= 0 || text.length === 0) return;
    const shown = text.length > room ? text.slice(0, room) : text;
    runs.push({ text: shown, style });
    room -= shown.length;
  };
  let at = 0;
  for (let level = 0; level < depth && room > 0; level++) {
    const frame = frames[level] ?? { quote: at, cells: 2, ordered: false, task: false };
    if (frame.quote > at) add(BAR_TEXT.repeat(Math.min(frame.quote - at, room)), BAR);
    at = Math.max(at, frame.quote);
    add(" ".repeat(Math.min(frame.cells, room)), TEXT);
  }
  if (quote > at) add(BAR_TEXT.repeat(Math.min(quote - at, room)), BAR);
  return runs;
}

function withLead(lines: Run[][], first: readonly Run[], rest: readonly Run[], out: PageLine[]) {
  for (const [index, runs] of lines.entries()) {
    out.push({ runs: [...(index === 0 ? first : rest), ...runs] });
  }
}

function itemMark(block: TextBlock, icons: Icons): Run[] {
  const runs: Run[] = [];
  if (block.ordered === true) runs.push({ text: `${block.number ?? 1}. `, style: MUTED });
  else if (block.checked === undefined) {
    runs.push({ text: `${BULLETS[block.depth % BULLETS.length]} `, style: MUTED });
  }
  if (block.checked !== undefined) {
    runs.push(
      block.checked
        ? { text: icons.checkboxOn, style: CHECKED }
        : { text: icons.checkboxOff, style: UNCHECKED },
      { text: " ", style: TEXT },
    );
  }
  return runs;
}

/** What the layout draws the page's blocks with. */
interface Hooks {
  readonly views: BlockViews;
  readonly markdown: MarkdownStops;
  readonly fences: FenceViews;
  readonly code: CodeColours | undefined;
  readonly hscroll: HScrollActions | undefined;
  readonly page: ParsedPage;
}

/** Where a markdown run's lines and stops go, and what its stops come from. */
interface Out {
  readonly lines: PageLine[];
  readonly stops: Stop[];
  readonly hooks: MarkdownStops;
  readonly context: ViewContext;
  readonly code: CodeColours | undefined;
  readonly hscroll: HScrollActions | undefined;
  readonly page: ParsedPage;
  readonly fences: FenceViews;
}

/** The row above a fenced block's code that names its language, or none. */
function codeTag(block: CodeBlock, room: number, inner: number, padding: number): Run[][] {
  if (!block.fenced || block.lang.length === 0) return [];
  // The tag takes the block's right padding cell, so its name ends where the code's lines do.
  const tagRoom = inner + padding;
  // Padding that would leave the name a single cell costs more than it adds.
  const tagPad = tagRoom >= 4 || (tagRoom === 3 && cells(block.lang) <= 1) ? " " : "";
  const name = cutRuns([{ text: block.lang, style: CODE_LABEL }], tagRoom - 2 * tagPad.length, true)
    .map((run) => run.text)
    .join("");
  const label: Run = { text: `${tagPad}${name}${tagPad}`, style: CODE_LABEL };
  const indent = Math.max(0, room - cells(label.text));
  const left: Run[] = indent > 0 ? [{ text: " ".repeat(indent), style: CODE }] : [];
  return [[...left, label]];
}

/** A code block at `room` cells, with a cell of padding each side while there is room. */
function codeBlockLaid(block: CodeBlock, key: string, room: number, into: Out): Laid {
  const padding = room >= 3 ? 1 : 0;
  const inner = room - 2 * padding;
  if (into.hscroll !== undefined && inner >= MIN_SCROLL_INNER) {
    const lines = codeLines(block);
    let widest = 0;
    for (const line of lines) widest = Math.max(widest, cells(line));
    if (widest > inner) {
      const box = { key, from: 0, room, padding, inner, contentWidth: widest };
      return scrolledBlock(block, lines, box, into.code, into.hscroll);
    }
  }
  const wrapped = wrappedBlock(block, key, room, padding, into.code);
  return { lines: wrapped.map((runs) => ({ runs })), stops: [] };
}

/** Cells a key scrolls a code block by. */
const SCROLL_STEP = 4;

/**
 * A code block wider than its room: each line of code on a line of its own, cut at the width, over a
 * scrollbar. Its one stop covers every line, so it keeps focus while any of a tall block shows, but
 * only the bar's cells, so a press on the code still selects text.
 */
function scrolledBlock(
  block: CodeBlock,
  source: readonly string[],
  box: Omit<ScrollRegion, "kind" | "fullRuns">,
  code: CodeColours | undefined,
  hscroll: HScrollActions,
): Laid {
  const { key, room, padding, inner, contentWidth } = box;
  const lines: PageLine[] = codeTag(block, room, inner, padding).map((runs) => ({ runs }));
  const add = (region: ScrollRegion) =>
    lines.push({ runs: regionRuns(region, 0, false), regions: [region] });
  const spans = blockColours(block, code);
  const next = { at: 0 };
  let start = 0;
  for (const [part, line] of source.entries()) {
    const pieces =
      spans === undefined ? [{ text: line, style: CODE }] : linePieces(line, start, spans, next);
    start += line.length + 1;
    add({ ...box, kind: "code", fullRuns: indexedRuns(pieces, `${key}:${part}`) });
  }
  const bar: ScrollRegion = { ...box, kind: "bar" };
  add(bar);

  const most = maxScrollOf(bar);
  // At either end the block still keeps the key, so holding it does not move focus away.
  const by = (cells: number) => () => {
    hscroll.scrollBy(key, cells, most);
  };
  const fast = Math.max(1, Math.floor(inner / 2));
  const page = Math.max(1, inner - 2);
  const stop: Stop = {
    key: `${key}:hscroll`,
    line: 0,
    height: lines.length,
    from: 0,
    to: room,
    spans: lines.map((_, line) => ({ from: 0, to: line === lines.length - 1 ? room : 0 })),
    actions: {
      previous: by(-SCROLL_STEP),
      next: by(SCROLL_STEP),
      scrollFastLeft: by(-fast),
      scrollFastRight: by(fast),
      click: (at) => {
        const column = (at?.column ?? 0) - padding;
        if (column < 0 || column >= inner) return;
        const thumb = thumbOf(Math.min(most, hscroll.offset(key)), inner, contentWidth);
        if (column < thumb.at) hscroll.scrollBy(key, -page, most);
        else if (column >= thumb.at + thumb.width) hscroll.scrollBy(key, page, most);
      },
    },
  };
  return { lines, stops: [stop] };
}

/** A code block's lines, each wrapped to its room. */
function wrappedBlock(
  block: CodeBlock,
  key: string,
  room: number,
  padding: number,
  code: CodeColours | undefined,
): Run[][] {
  const inner = room - 2 * padding;
  const pad: Run[] = padding > 0 ? [{ text: " ", style: CODE }] : [];
  const out = codeTag(block, room, inner, padding);
  const spans = blockColours(block, code);
  const lines = spans === undefined ? block.lines : codeLines(block);
  const next = { at: 0 };
  let start = 0;
  for (const [part, line] of lines.entries()) {
    const segment = `${key}:${part}`;
    const wrapped =
      spans === undefined
        ? wrapChars(line, CODE, inner, segment)
        : wrapPieces(linePieces(line, start, spans, next), inner, segment);
    start += line.length + 1;
    for (const runs of wrapped) out.push([...pad, ...padRuns(runs, room - padding, CODE)]);
  }
  return out;
}

/** A fenced block as its fence view draws it, or none when it has no view or the view declines. */
function fenceLaid(block: CodeBlock, key: string, room: number, into: Out): Laid | undefined {
  const view = fenceViewOf(into.fences, block);
  if (view === undefined) return undefined;
  const fence = {
    page: into.page,
    block,
    key,
    code: (width: number): Laid => codeBlockLaid(block, key, Math.max(1, width), into),
  };
  return view.layout(fence, { ...into.context, width: room });
}

/** One markdown block's lines, after the lead its list depth and quote level give. */
function blockLines(
  block: PageBlock,
  key: string,
  frames: Frame[],
  into: Out,
  inlineProblems: readonly PageCheckProblem[] = [],
): void {
  const { width, icons } = into.context;
  const out = into.lines;
  const before = lead(frames, block.depth, block.quote, width);
  const room = Math.max(1, width - runsWidth(before));
  const base = block.quote > 0 ? QUOTE : TEXT;
  if (inlineProblems.length > 0) {
    out.push(...warningLines(inlineProblems, width, icons, before));
  }
  switch (block.kind) {
    case "heading": {
      const level = block.level ?? 1;
      const style = level <= 2 ? HEADING_MAJOR : HEADING_MINOR;
      const links = holdsLink(block.tokens)
        ? linkPlan([{ tokens: block.tokens, base: style, key }], into)
        : undefined;
      const text = wrapTokens(block.tokens, style, room, `${key}:0`, links?.looks);
      const first = out.length;
      withLead(text, before, before, out);
      linkStops(text, links, first, runsWidth(before), into);
      return;
    }
    case "paragraph": {
      const links = holdsLink(block.tokens)
        ? linkPlan([{ tokens: block.tokens, base, key }], into)
        : undefined;
      const text = wrapTokens(block.tokens, base, room, `${key}:0`, links?.looks);
      const first = out.length;
      withLead(text, before, before, out);
      linkStops(text, links, first, runsWidth(before), into);
      return;
    }
    case "item": {
      const mark = itemMark(block, icons);
      const markCells = Math.min(runsWidth(mark), Math.max(0, room - 1));
      const shownMark = cutRuns(mark, markCells);
      const isTask = block.checked !== undefined;
      frames.length = block.depth;
      frames[block.depth] = {
        quote: block.quote,
        cells: markCells,
        ordered: block.ordered === true,
        task: isTask,
      };
      const itemBase = isTask ? (block.checked ? MUTED : TEXT) : base;
      const links = holdsLink(block.tokens)
        ? linkPlan([{ tokens: block.tokens, base: itemBase, key }], into)
        : undefined;
      const text = wrapTokens(block.tokens, itemBase, room - markCells, `${key}:0`, links?.looks);
      const hang: Run[] = markCells > 0 ? [{ text: " ".repeat(markCells), style: TEXT }] : [];
      const first = out.length;
      withLead(text, [...before, ...shownMark], [...before, ...hang], out);
      taskStop(block, `${key}:task`, first, runsWidth(before), into);
      linkStops(text, links, first, runsWidth(before) + markCells, into);
      return;
    }
    case "code": {
      const laid = fenceLaid(block, key, room, into) ?? codeBlockLaid(block, key, room, into);
      const first = out.length;
      const shown = prefixed(laid, before);
      for (const line of shown.lines) out.push(line);
      for (const stop of shown.stops) into.stops.push({ ...stop, line: stop.line + first });
      return;
    }
    case "html":
      for (const [part, line] of block.lines.entries()) {
        withLead(wrapChars(line, MUTED, room, `${key}:${part}`), before, before, out);
      }
      return;
    case "hr":
      out.push({ runs: [...before, { text: "─".repeat(room), style: RULE }] });
      return;
    case "table": {
      const rows = [block.header, ...block.rows];
      const linked = rows.some((row) => row.some((cell) => holdsLink(cell.tokens)));
      const links = linked
        ? linkPlan(
            rows.flatMap((row, r) =>
              row.map((cell, c) => ({
                tokens: cell.tokens,
                base: r === 0 ? headerBase(base) : base,
                key: `${key}:${r}.${c}`,
              })),
            ),
            into,
          )
        : undefined;
      const text = tableLines(block, base, room, key, links?.looks);
      const first = out.length;
      withLead(text, before, before, out);
      linkStops(text, links, first, runsWidth(before), into);
      return;
    }
  }
}

/** A task item's stop, from its box to the end of its widest line, when the task hook gives one. */
function taskStop(block: TextBlock, key: string, first: number, from: number, into: Out): void {
  const hook = into.hooks.task;
  if (hook === undefined || block.checked === undefined || block.taskLine === undefined) return;
  const actions = hook({ block, checked: block.checked, taskLine: block.taskLine }, into.context);
  if (actions === undefined) return;
  let to = from + 1;
  for (let line = first; line < into.lines.length; line++) {
    to = Math.max(to, runsWidth(into.lines[line]?.runs ?? []));
  }
  into.stops.push({ key, line: first, height: into.lines.length - first, from, to, actions });
}

/** How a block's wiki links draw, and the stop each style stands for. */
interface LinkPlan {
  readonly looks: TokenLooks;
  /** None when no link has a stop. */
  readonly stops:
    | ReadonlyMap<RunStyle, { readonly key: string; readonly actions: StopActions }>
    | undefined;
}

function holdsLink(tokens: readonly Inline[]): boolean {
  for (const token of tokens) {
    if (token.page !== undefined || token.ticket !== undefined) return true;
  }
  return false;
}

/**
 * The looks the link hook gives the wiki links among the tokens, each in a style of its own so its
 * runs can be found after wrapping; none when there is no hook or no link.
 */
function linkPlan(
  groups: readonly { tokens: readonly Inline[]; base: RunStyle; key: string }[],
  into: Out,
): LinkPlan | undefined {
  const hook = into.hooks.link;
  if (hook === undefined) return undefined;
  let looks: Map<Inline, { style: RunStyle; after?: string }> | undefined;
  let stops: Map<RunStyle, { key: string; actions: StopActions }> | undefined;
  for (const { tokens, base, key } of groups) {
    for (const [index, token] of tokens.entries()) {
      if (token.page === undefined && token.ticket === undefined) continue;
      const look = hook(token, into.context);
      if (look === undefined) continue;
      const style: RunStyle = { ...tokenStyle(token, base), fg: look.fg };
      looks ??= new Map();
      looks.set(token, look.after === undefined ? { style } : { style, after: look.after });
      if (look.actions !== undefined) {
        stops ??= new Map();
        stops.set(style, { key: `${key}:link:${index}`, actions: look.actions });
      }
    }
  }
  return looks === undefined ? undefined : { looks, stops };
}

/**
 * A stop for each link of the plan on the block's lines, before the lead; `first` is the page line
 * of their first and `shift` the cells of the lead. A link that wraps is one stop over its lines.
 */
function linkStops(
  lines: readonly Run[][],
  plan: LinkPlan | undefined,
  first: number,
  shift: number,
  into: Out,
): void {
  const stops = plan?.stops;
  if (stops === undefined) return;
  const found = new Map<RunStyle, { line: number; spans: StopSpan[] }>();
  for (const [index, runs] of lines.entries()) {
    let at = shift;
    for (const run of runs) {
      const width = cells(run.text);
      if (stops.has(run.style)) {
        let link = found.get(run.style);
        if (link === undefined) {
          link = { line: index, spans: [] };
          found.set(run.style, link);
        }
        const offset = index - link.line;
        const span = link.spans[offset];
        link.spans[offset] =
          span === undefined ? { from: at, to: at + width } : { from: span.from, to: at + width };
      }
      at += width;
    }
  }
  for (const [style, { line, spans }] of found) {
    const stop = stops.get(style);
    if (stop === undefined) continue;
    const shown = Array.from({ length: spans.length }, (_, n) => spans[n] ?? { from: 0, to: 0 });
    const from = Math.min(...shown.map((span) => span.from));
    const to = Math.max(...shown.map((span) => span.to));
    into.stops.push({
      key: stop.key,
      line: first + line,
      height: shown.length,
      from,
      to,
      ...(shown.length > 1 ? { spans: shown } : {}),
      actions: stop.actions,
    });
  }
}

/**
 * Whether a blank line goes between two blocks: always, but between two items of one list. An item
 * at another quote level, or whose level held an item of another kind (ordered/unordered or
 * bullet/task), starts another list.
 */
function apart(previous: PageBlock, block: PageBlock, frames: readonly Frame[]): boolean {
  if (previous.kind !== "item" || block.kind !== "item") return true;
  if (previous.quote !== block.quote) return true;
  const level = frames[block.depth];
  return (
    level !== undefined &&
    (level.ordered !== (block.ordered === true) || level.task !== (block.checked !== undefined))
  );
}

/** A run of markdown: a blank line between blocks, none between two items of one list. */
function markdownLaid(
  node: MarkdownNode,
  context: ViewContext,
  hooks: Hooks,
  problemsByLine: ReadonlyMap<number, readonly PageCheckProblem[]>,
): Laid {
  const into: Out = {
    lines: [],
    stops: [],
    hooks: hooks.markdown,
    context,
    code: hooks.code,
    hscroll: hooks.hscroll,
    page: hooks.page,
    fences: hooks.fences,
  };
  const misplaced = (problemsByLine.get(node.line) ?? []).filter(
    (problem) => problem.rule === "misplaced-block",
  );
  if (misplaced.length > 0) {
    into.lines.push(...warningLines(misplaced, context.width, context.icons));
  }
  const frames: Frame[] = [];
  let previous: PageBlock | undefined;
  const matchedLines = new Set<number>();
  for (const [index, block] of node.blocks.entries()) {
    if (previous !== undefined && apart(previous, block, frames)) {
      const depth = Math.min(previous.depth, block.depth);
      const quote = Math.min(previous.quote, block.quote);
      into.lines.push({ runs: lead(frames, depth, quote, context.width) });
    }
    if (block.kind !== "item") frames.length = Math.min(frames.length, block.depth);
    const inlineProblems: PageCheckProblem[] = [];
    if (block.line !== undefined && problemsByLine.size > 0) {
      let nextLine: number | undefined;
      for (let i = index + 1; i < node.blocks.length; i++) {
        const candidate = node.blocks[i]?.line;
        if (candidate !== undefined && candidate > block.line) {
          nextLine = candidate;
          break;
        }
      }
      const endLine = nextLine === undefined ? node.endLine : nextLine - 1;
      for (let ln = block.line; ln <= endLine; ln++) {
        if (matchedLines.has(ln)) continue;
        const atLine = problemsByLine.get(ln);
        if (atLine === undefined) continue;
        for (const problem of atLine) {
          if (FALLBACK_BLOCK_RULES.has(problem.rule)) {
            inlineProblems.push(problem);
            matchedLines.add(ln);
          }
        }
      }
    }
    blockLines(block, `${node.id}:${index}`, frames, into, inlineProblems);
    previous = block;
  }
  return { lines: into.lines, stops: into.stops };
}

function nodeProblems(
  node: Exclude<PageNode, MarkdownNode>,
  context: ViewContext,
  problemsByLine: ReadonlyMap<number, readonly PageCheckProblem[]>,
): readonly PageCheckProblem[] {
  const atLine = problemsByLine.get(node.line);
  if (atLine === undefined || atLine.length === 0) return [];
  const planSelfReports = node.name === "plan" && context.data.project !== undefined;
  return atLine.filter((problem) => {
    if (FALLBACK_BLOCK_RULES.has(problem.rule)) return false;
    if (
      planSelfReports &&
      (problem.rule === "missing-attribute" || problem.rule === "unknown-plan")
    ) {
      return false;
    }
    return true;
  });
}

function nodeLaid(
  node: PageNode,
  context: ViewContext,
  hooks: Hooks,
  problemsByLine: ReadonlyMap<number, readonly PageCheckProblem[]>,
): Laid {
  if (node.kind === "markdown") return markdownLaid(node, context, hooks, problemsByLine);
  const view = hooks.views[node.name];
  let laid: Laid;
  if (view !== undefined) laid = view.layout(node, context);
  else if (node.kind === "container") laid = context.nodes(node.children, context.width);
  else {
    const source = context.sourceLine(node.line);
    laid = {
      lines: wrapChars(source, MUTED, context.width, undefined).map((runs) => ({ runs })),
      stops: [],
    };
  }
  const inline = nodeProblems(node, context, problemsByLine);
  if (inline.length === 0) return laid;
  const warn: Laid = { lines: warningLines(inline, context.width, context.icons), stops: [] };
  return stacked([warn, laid]);
}

/** Nodes one below the other with a blank line between each two that draw something. */
function nodesLaid(
  nodes: readonly PageNode[],
  context: ViewContext,
  hooks: Hooks,
  problemsByLine: ReadonlyMap<number, readonly PageCheckProblem[]>,
): Laid {
  const lines: PageLine[] = [];
  const stops: Stop[] = [];
  for (const node of nodes) {
    const laid = nodeLaid(node, context, hooks, problemsByLine);
    if (laid.lines.length === 0) continue;
    if (lines.length > 0) lines.push({ runs: [] });
    const at = lines.length;
    for (const stop of laid.stops) stops.push({ ...stop, line: stop.line + at });
    for (const line of laid.lines) lines.push(line);
  }
  return { lines, stops };
}

/** The page's lines at `width` cells, and its focus stops. */
export function layoutPage(page: ParsedPage, options: LayoutOptions): PageLayout {
  const width = Math.max(1, options.width);
  const hooks: Hooks = {
    views: options.views ?? BLOCK_VIEWS,
    markdown: options.markdownStops ?? MARKDOWN_STOPS,
    fences: options.fenceViews ?? FENCE_VIEWS,
    code: options.code,
    hscroll: options.hscroll,
    page,
  };
  const state = options.state ?? NO_STATE;
  const data = options.data ?? {};
  const sourceLine = (line: number) => sanitize(options.sourceLine?.(line) ?? "");
  const problems = options.problems ?? [...page.problems, ...checkBlocks(page)];
  const problemsByLine = indexBlockProblems(problems);
  const contextAt = (at: number): ViewContext => ({
    width: at,
    icons: options.icons,
    state,
    data,
    readOnly: options.readOnly === true,
    ...(options.screenRows === undefined ? {} : { screenRows: options.screenRows }),
    nodes: (nodes, nodesWidth) =>
      nodesLaid(nodes, contextAt(Math.max(1, nodesWidth)), hooks, problemsByLine),
    sourceLine,
  });
  return {
    width,
    ...nodesLaid(page.nodes, contextAt(width), hooks, problemsByLine),
  };
}
