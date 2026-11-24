// A parsed page and a width give the page's lines of runs. Pure: no OpenTUI or React.
import type { Icons } from "../../../core/icons.ts";
import type {
  MarkdownNode,
  PageBlock,
  PageNode,
  ParsedPage,
  TextBlock,
} from "../../../core/markdown/segments.ts";
import { sanitize } from "../../../core/sanitize.ts";
import {
  type BlockViews,
  cutRuns,
  type Laid,
  type MarkdownStops,
  type PageLayout,
  type PageLine,
  padRuns,
  type ReaderData,
  type Run,
  type RunStyle,
  runsWidth,
  type Stop,
  type ViewContext,
  type ViewState,
} from "./runs.ts";
import { tableLines } from "./table.ts";
import { BLOCK_VIEWS, MARKDOWN_STOPS } from "./views.ts";
import { wrapChars, wrapTokens } from "./wrap.ts";

export interface LayoutOptions {
  readonly width: number;
  readonly icons: Icons;
  /** `BLOCK_VIEWS` unless given. */
  readonly views?: BlockViews;
  /** `MARKDOWN_STOPS` unless given. */
  readonly markdownStops?: MarkdownStops;
  readonly state?: ViewState;
  readonly data?: Partial<ReaderData>;
  /** False unless given. */
  readonly readOnly?: boolean;
  /** A page line as written, 0-based; a one-line block with no view draws its own. */
  readonly sourceLine?: (line: number) => string;
}

const TEXT: RunStyle = { fg: "text" };
const MUTED: RunStyle = { fg: "mutedText" };
const HEADING: RunStyle = { fg: "accent", bold: true };
const BAR: RunStyle = { fg: "mutedText" };
const RULE: RunStyle = { fg: "border" };
const CODE: RunStyle = { fg: "text", bg: "surface" };
const CODE_LABEL: RunStyle = { fg: "mutedText", bg: "surface" };
const CHECKED: RunStyle = { fg: "accent" };
const BULLETS = ["•", "◦", "▪"];
const BAR_TEXT = "│ ";

/** A state that keeps nothing, for a layout with no reader around it. */
const NO_STATE: ViewState = {
  get: (_key, initial) => initial,
  set() {},
};

/** The least width the text of a nested block keeps; indents and bars past it are cut. */
function textRoom(width: number): number {
  return Math.min(width, Math.max(8, Math.floor(width / 3)));
}

/** The item a list level belongs to: its quote level and the cells of its mark. */
interface Frame {
  readonly quote: number;
  readonly cells: number;
  readonly ordered: boolean;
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
    const frame = frames[level] ?? { quote: at, cells: 2, ordered: false };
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
        : { text: icons.checkboxOff, style: MUTED },
      { text: " ", style: TEXT },
    );
  }
  return runs;
}

/** Where a markdown run's lines and stops go, and what its stops come from. */
interface Out {
  readonly lines: PageLine[];
  readonly stops: Stop[];
  readonly hooks: MarkdownStops;
  readonly context: ViewContext;
}

/** One markdown block's lines, after the lead its list depth and quote level give. */
function blockLines(block: PageBlock, key: string, frames: Frame[], into: Out): void {
  const { width, icons } = into.context;
  const out = into.lines;
  const before = lead(frames, block.depth, block.quote, width);
  const room = Math.max(1, width - runsWidth(before));
  const base = block.quote > 0 ? MUTED : TEXT;
  switch (block.kind) {
    case "heading":
      withLead(wrapTokens(block.tokens, HEADING, room, `${key}:0`), before, before, out);
      return;
    case "paragraph":
      withLead(wrapTokens(block.tokens, base, room, `${key}:0`), before, before, out);
      return;
    case "item": {
      const mark = itemMark(block, icons);
      const markCells = Math.min(runsWidth(mark), Math.max(0, room - 1));
      const shownMark = cutRuns(mark, markCells);
      frames.length = block.depth;
      frames[block.depth] = {
        quote: block.quote,
        cells: markCells,
        ordered: block.ordered === true,
      };
      const text = wrapTokens(block.tokens, base, room - markCells, `${key}:0`);
      const hang: Run[] = markCells > 0 ? [{ text: " ".repeat(markCells), style: TEXT }] : [];
      const first = out.length;
      withLead(text, [...before, ...shownMark], [...before, ...hang], out);
      taskStop(block, `${key}:task`, first, runsWidth(before), into);
      return;
    }
    case "code": {
      // A cell of padding each side while there is room for text between them.
      const padding = room >= 3 ? 1 : 0;
      const inner = room - 2 * padding;
      const pad: Run[] = padding > 0 ? [{ text: " ", style: CODE }] : [];
      if (block.fenced && block.lang.length > 0) {
        const label = cutRuns([{ text: block.lang, style: CODE_LABEL }], inner, true);
        out.push({ runs: [...before, ...pad, ...padRuns(label, room - padding, CODE)] });
      }
      for (const [part, line] of block.lines.entries()) {
        for (const runs of wrapChars(line, CODE, inner, `${key}:${part}`)) {
          out.push({ runs: [...before, ...pad, ...padRuns(runs, room - padding, CODE)] });
        }
      }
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
    case "table":
      withLead(tableLines(block, base, room, key), before, before, out);
      return;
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

/**
 * Whether a blank line goes between two blocks: always, but between two items of one list. An item
 * at another quote level, or whose level held an item of the other kind, starts another list.
 */
function apart(previous: PageBlock, block: PageBlock, frames: readonly Frame[]): boolean {
  if (previous.kind !== "item" || block.kind !== "item") return true;
  if (previous.quote !== block.quote) return true;
  const level = frames[block.depth];
  return level !== undefined && level.ordered !== (block.ordered === true);
}

/** A run of markdown: a blank line between blocks, none between two items of one list. */
function markdownLaid(node: MarkdownNode, context: ViewContext, hooks: MarkdownStops): Laid {
  const into: Out = { lines: [], stops: [], hooks, context };
  const frames: Frame[] = [];
  let previous: PageBlock | undefined;
  for (const [index, block] of node.blocks.entries()) {
    if (previous !== undefined && apart(previous, block, frames)) {
      const depth = Math.min(previous.depth, block.depth);
      const quote = Math.min(previous.quote, block.quote);
      into.lines.push({ runs: lead(frames, depth, quote, context.width) });
    }
    if (block.kind !== "item") frames.length = Math.min(frames.length, block.depth);
    blockLines(block, `${node.id}:${index}`, frames, into);
    previous = block;
  }
  return { lines: into.lines, stops: into.stops };
}

function nodeLaid(
  node: PageNode,
  context: ViewContext,
  views: BlockViews,
  hooks: MarkdownStops,
): Laid {
  if (node.kind === "markdown") return markdownLaid(node, context, hooks);
  const view = views[node.name];
  if (view !== undefined) return view.layout(node, context);
  if (node.kind === "container") return context.nodes(node.children, context.width);
  const source = context.sourceLine(node.line);
  return {
    lines: wrapChars(source, MUTED, context.width, undefined).map((runs) => ({ runs })),
    stops: [],
  };
}

/** Nodes one below the other with a blank line between each two that draw something. */
function nodesLaid(
  nodes: readonly PageNode[],
  context: ViewContext,
  views: BlockViews,
  hooks: MarkdownStops,
): Laid {
  const lines: PageLine[] = [];
  const stops: Stop[] = [];
  for (const node of nodes) {
    const laid = nodeLaid(node, context, views, hooks);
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
  const views = options.views ?? BLOCK_VIEWS;
  const hooks = options.markdownStops ?? MARKDOWN_STOPS;
  const state = options.state ?? NO_STATE;
  const data = options.data ?? {};
  const sourceLine = (line: number) => sanitize(options.sourceLine?.(line) ?? "");
  const contextAt = (at: number): ViewContext => ({
    width: at,
    icons: options.icons,
    state,
    data,
    readOnly: options.readOnly === true,
    nodes: (nodes, nodesWidth) =>
      nodesLaid(nodes, contextAt(Math.max(1, nodesWidth)), views, hooks),
    sourceLine,
  });
  return { width, ...nodesLaid(page.nodes, contextAt(width), views, hooks) };
}
