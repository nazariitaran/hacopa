// The reader's page as lines of runs, and what a block view is given and gives back. Pure: no
// OpenTUI or React, so the layout is tested without a renderer.
import type { Icons } from "../../../core/icons.ts";
import type {
  CodeBlock,
  ContainerNode,
  Inline,
  OneLineNode,
  PageNode,
  ParsedPage,
  TextBlock,
} from "../../../core/markdown/segments.ts";
import type { ColourToken } from "../../../core/themes/tokens.ts";

/** How a run is drawn: a theme token for its colour, and on what. */
export interface RunStyle {
  readonly fg: ColourToken;
  readonly bg?: ColourToken;
  readonly bold?: true;
  readonly italic?: true;
  readonly underline?: true;
  readonly strike?: true;
  /** A web link's URL (`webLinkUrl()`), drawn as a terminal hyperlink the terminal opens. */
  readonly link?: string;
}

export interface Run {
  /** One line's worth: no line break, no tab, no escape sequence. */
  readonly text: string;
  readonly style: RunStyle;
  /**
   * The key of the segment (`segmentsOf()`) its text belongs to, and the display column in that
   * segment's text where the run starts. Marks, bars and padding have none.
   */
  readonly segment?: string;
  readonly column?: number;
}

export interface PageLine {
  /** What shows before anything scrolls. */
  readonly runs: readonly Run[];
  /** The cells that scroll sideways, left to right; a line rebuilt around others' runs moves them. */
  readonly regions?: readonly ScrollRegion[];
}

/** A run of a code line that is not cut to the width, measured once so a slice of it is cheap. */
export interface IndexedRun {
  readonly run: Run;
  /** The display column in the code line where it starts. */
  readonly start: number;
  readonly width: number;
  /** Printable ASCII alone, so a column is a string index. */
  readonly ascii: boolean;
}

/** One line's part of a code block too wide for its room: a line of its code or its scrollbar. */
export interface ScrollRegion {
  /** The block's key, under which the reader keeps how far it is scrolled. */
  readonly key: string;
  readonly kind: "code" | "bar";
  /** The block's first column on the page line, and its cells with the padding. */
  readonly from: number;
  readonly room: number;
  /** The padding on each side, and the cells of code between. */
  readonly padding: number;
  readonly inner: number;
  /** The cells of the block's widest line. */
  readonly contentWidth: number;
  /** The whole line of a `code` region; none for an empty line. */
  readonly fullRuns?: readonly IndexedRun[];
}

/** How far the reader has scrolled its code blocks, by block key. */
export interface HScrollActions {
  offset(key: string): number;
  /** False when the block was already there. */
  scrollBy(key: string, delta: number, maxScroll: number): boolean;
}

/** What a key does to a stop; `false` when it had nothing to do, so the key goes on. */
export type StopAction = (at?: { readonly line: number; readonly column: number }) => unknown;

/**
 * What the keys do on a stop, by action name: `act` is `enter`, `click` a click inside it, given
 * where it landed in the stop. A command added with `stopCommand()` runs the action it names.
 */
export interface StopActions {
  readonly act?: StopAction;
  readonly click?: StopAction;
  readonly [action: string]: StopAction | undefined;
}

/** A place `tab` stops at: the cells it covers, from its first line. */
export interface Stop {
  /** Unique on the page and the same in every layout of it, so focus finds it again. */
  readonly key: string;
  readonly line: number;
  readonly height: number;
  /** The columns it covers on each of its lines, `to` excluded. */
  readonly from: number;
  readonly to: number;
  /**
   * The columns it covers on each line from its first, for a stop whose columns differ from line to
   * line, as a link that wraps; `from` and `to` then span them all.
   */
  readonly spans?: readonly StopSpan[];
  readonly actions: StopActions;
  /**
   * Reached by the mouse alone: `tab` passes it, it never takes focus, and its `click` runs on a
   * click that ends where it began, so a drag that starts on it still selects text.
   */
  readonly clickOnly?: true;
}

export interface StopSpan {
  readonly from: number;
  readonly to: number;
}

/** The columns a stop covers on a page line it holds. */
export function stopColumns(stop: Stop, line: number): StopSpan {
  return stop.spans?.[line - stop.line] ?? stop;
}

/**
 * The stop moved right by `shift(line)` cells, `line` counted as the stop's are: a stop with spans
 * moves each of its lines by its own shift, any other by its first line's.
 */
export function shiftedStop(stop: Stop, shift: (line: number) => number): Stop {
  const by = shift(stop.line);
  const moved = { ...stop, from: stop.from + by, to: stop.to + by };
  if (stop.spans === undefined) return moved;
  const spans = stop.spans.map((span, index) => {
    const each = shift(stop.line + index);
    return { from: span.from + each, to: span.to + each };
  });
  const from = Math.min(...spans.map((span) => span.from));
  const to = Math.max(...spans.map((span) => span.to));
  return { ...moved, from, to, spans };
}

/** A stretch of the page: its lines, and its stops with lines counted from its first. */
export interface Laid {
  readonly lines: PageLine[];
  readonly stops: Stop[];
}

export interface PageLayout extends Laid {
  readonly width: number;
}

/** What a reader keeps beside the parsed page while it stays mounted, by key: open tabs and the like. */
export interface ViewState {
  get<T>(key: string, initial: T): T;
  /** Lays the page out again. */
  set(key: string, value: unknown): void;
}

/**
 * What the reader's caller hands its block views, such as the project's tickets. A block that needs
 * something adds it here by declaration merging, in its own file. The reader lays the page out again
 * when it is given another object, so the caller keeps the same one while nothing in it changes.
 */
// biome-ignore lint/suspicious/noEmptyInterface: blocks add their fields by declaration merging.
export interface ReaderData {}

export interface ViewContext {
  readonly width: number;
  readonly icons: Icons;
  readonly state: ViewState;
  readonly data: Partial<ReaderData>;
  /** A reader that writes nothing: its stops change no stored content, such as a task's box. */
  readonly readOnly: boolean;
  /** The terminal's height, when known: a block that can run long keeps to a part of it. */
  readonly screenRows?: number;
  /** Nodes laid out as the page lays out its own, such as a block's children, at a width. */
  nodes(nodes: readonly PageNode[], width: number): Laid;
  /** A page line as written, 0-based, its escape sequences stripped. */
  sourceLine(line: number): string;
}

/** How one `:::` or `::` block draws: lines of runs at the context's width. */
export interface BlockView {
  layout(node: ContainerNode | OneLineNode, context: ViewContext): Laid;
}

export type BlockViews = { readonly [name: string]: BlockView | undefined };

/** A fenced code block, as a fence view is given it. */
export interface Fence {
  readonly page: ParsedPage;
  readonly block: CodeBlock;
  /** The block's key: its segments' keys start with it, and so do the keys of its view state. */
  readonly key: string;
  /** The block drawn as an ordinary code block at a width, with its segments. */
  code(width: number): Laid;
}

/** How a fenced code block of one language draws, before it is drawn as code. */
export interface FenceView {
  /** The block's lines and stops at the context's width; none, and it draws as code. */
  layout(fence: Fence, context: ViewContext): Laid | undefined;
  /** The view state that draws the block's text, so a thread anchored in it can be revealed. */
  reveal(key: string): readonly { readonly key: string; readonly value: unknown }[];
  /**
   * True while the view draws something other than the fence's code lines (so in-document search
   * skips the hidden raw source rather than matching undrawn lines). False/omitted draws code.
   */
  hidesCode?(block: CodeBlock, key: string, state: ViewState): boolean;
}

/** By the fence's language in lower case. */
export type FenceViews = { readonly [lang: string]: FenceView | undefined };

/**
 * The fenced block's view, if it has one. The language is page text, so only the map's own keys
 * count: `constructor` or `__proto__` would find the object's members.
 */
export function fenceViewOf(fences: FenceViews, block: CodeBlock): FenceView | undefined {
  if (!block.fenced) return undefined;
  const lang = block.lang.toLowerCase();
  return Object.hasOwn(fences, lang) ? fences[lang] : undefined;
}

/** A task item of the page's markdown: `- [ ]` or `- [x]`. */
export interface TaskItem {
  readonly block: TextBlock;
  readonly checked: boolean;
  /** The 0-based page line that holds its box, as `toggleTask()` takes it. */
  readonly taskLine: number;
}

/**
 * Where the markdown layout asks for stops on the markdown it draws itself, by what it draws. A hook
 * gives the stop's actions, or none for no stop.
 */
export interface MarkdownStops {
  /** A task item's stop covers its box and its text. */
  readonly task?: (item: TaskItem, context: ViewContext) => StopActions | undefined;
  /**
   * A wiki link, `[[Name]]` or `[[#12]]`, as an inline token with `page` or `ticket`: how it draws,
   * and its stop, which covers its text on every line it wraps to. None draws it in `accent`, with
   * no stop.
   */
  readonly link?: (link: Inline, context: ViewContext) => LinkLook | undefined;
}

/** How a wiki link draws: its colour, what follows its own text as part of it, and its stop. */
export interface LinkLook {
  readonly fg: ColourToken;
  /** One line of text drawn after the link's own, such as a ticket's title; it has no segment. */
  readonly after?: string;
  /** None for no stop. */
  readonly actions?: StopActions;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;

/** Display cells of text with no line break or tab. */
export function cells(text: string): number {
  return PRINTABLE_ASCII.test(text) ? text.length : Bun.stringWidth(text);
}

/** The graphemes of a text with their cells; printable ASCII is split by character. */
export function graphemesOf(text: string): { text: string; cells: number }[] {
  if (PRINTABLE_ASCII.test(text)) return [...text].map((char) => ({ text: char, cells: 1 }));
  return [...graphemes.segment(text)].map(({ segment }) => ({
    text: segment,
    cells: Bun.stringWidth(segment),
  }));
}

export function runsWidth(runs: readonly Run[]): number {
  let width = 0;
  for (const run of runs) width += cells(run.text);
  return width;
}

/**
 * The segment and the column in its text under a cell of a drawn line, as a selection's columns on
 * the line give it; none on a mark, a bar or padding. Inside a run, a cell is a column of its segment.
 */
export function segmentAt(
  runs: readonly Run[],
  column: number,
): { readonly segment: string; readonly column: number } | undefined {
  if (column < 0) return undefined;
  let at = 0;
  for (const run of runs) {
    const width = cells(run.text);
    if (column < at + width) {
      if (run.segment === undefined || run.column === undefined) return undefined;
      return { segment: run.segment, column: run.column + column - at };
    }
    at += width;
  }
  return undefined;
}

/**
 * The runs cut to `width` cells, never inside a grapheme; with `ellipsis`, the last cell is `…`, in
 * the style of the run it cuts when some of that run shows, else in `plain`, so the `…` never
 * extends a run, such as a link, that ended before the cut.
 */
export function cutRuns(
  runs: readonly Run[],
  width: number,
  ellipsis = false,
  plain: RunStyle = { fg: "text" },
): Run[] {
  if (runsWidth(runs) <= width) return [...runs];
  const room = ellipsis ? width - 1 : width;
  const out: Run[] = [];
  let used = 0;
  let cut: RunStyle | undefined;
  for (const run of runs) {
    const free = room - used;
    if (free <= 0) break;
    const width = cells(run.text);
    if (width <= free) {
      out.push(run);
      used += width;
      continue;
    }
    let kept = "";
    let keptCells = 0;
    for (const grapheme of graphemesOf(run.text)) {
      if (keptCells + grapheme.cells > free) break;
      kept += grapheme.text;
      keptCells += grapheme.cells;
    }
    if (kept.length > 0) {
      out.push({ ...run, text: kept });
      cut = run.style;
    }
    used += keptCells;
    break;
  }
  if (ellipsis && width > 0) {
    // A word cut at its end reads better than a space before the `…`.
    for (let end = out.at(-1); end?.text.endsWith(" "); end = out.at(-1)) {
      const trimmed = end.text.trimEnd();
      if (trimmed.length > 0) {
        out[out.length - 1] = { ...end, text: trimmed };
        break;
      }
      out.pop();
      if (end.style === cut) cut = undefined;
    }
    out.push({ text: "…", style: cut ?? plain });
  }
  return out;
}

/**
 * The graphemes of the runs that start from cell `from` up to `to`, `to` excluded, so slices that
 * meet hold every grapheme once: a wide one across the boundary is in the slice it starts in.
 */
export function sliceRuns(runs: readonly Run[], from: number, to: number): Run[] {
  const out: Run[] = [];
  let at = 0;
  for (const run of runs) {
    const start = at;
    at += cells(run.text);
    if (at <= from) continue;
    if (start >= to) break;
    if (start >= from && at <= to) {
      out.push(run);
      continue;
    }
    let text = "";
    let offset = -1;
    let position = start;
    for (const grapheme of graphemesOf(run.text)) {
      if (position >= from && position < to) {
        if (offset < 0) offset = position - start;
        text += grapheme.text;
      }
      position += grapheme.cells;
    }
    if (text.length === 0) continue;
    out.push(
      run.column === undefined ? { ...run, text } : { ...run, text, column: run.column + offset },
    );
  }
  return out;
}

/**
 * The cells from `from` of a line's indexed runs, at most `width` of them. A wide grapheme cut by
 * either edge leaves its cells inside blank in `fill`, so what follows keeps its column.
 */
export function sliceViewportRuns(
  runs: readonly IndexedRun[],
  from: number,
  width: number,
  fill: RunStyle,
): Run[] {
  const to = from + width;
  let low = 0;
  let high = runs.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    const entry = runs[middle];
    if (entry !== undefined && entry.start + entry.width > from) high = middle;
    else low = middle + 1;
  }
  const out: Run[] = [];
  for (let index = low; index < runs.length; index++) {
    const entry = runs[index];
    if (entry === undefined || entry.start >= to) break;
    // Characters with no width can fill a column with any number of runs, none of which shows.
    if (entry.width === 0) continue;
    const { run, start } = entry;
    if (entry.ascii) {
      const first = Math.max(0, from - start);
      const text = run.text.slice(first, Math.min(entry.width, to - start));
      out.push({ ...run, text, column: start + first });
      continue;
    }
    let text = "";
    let column = start;
    let at = start;
    const blank = (cells: number) => {
      if (cells > 0) out.push({ text: " ".repeat(cells), style: fill });
    };
    for (const grapheme of graphemesOf(run.text)) {
      const end = at + grapheme.cells;
      if (at >= to) break;
      if (at >= from && end <= to) {
        if (text.length === 0) column = at;
        text += grapheme.text;
      } else if (end > from) {
        if (text.length > 0) out.push({ ...run, text, column });
        text = "";
        blank(Math.min(end, to) - Math.max(at, from));
      }
      at = end;
    }
    if (text.length > 0) out.push({ ...run, text, column });
  }
  return out;
}

/** The runs padded with blank cells in `style` to `width`. */
export function padRuns(runs: readonly Run[], width: number, style: RunStyle): Run[] {
  const gap = width - runsWidth(runs);
  return gap > 0 ? [...runs, { text: " ".repeat(gap), style }] : [...runs];
}

/** The line's scroll regions moved right by `by` cells, to spread into a line rebuilt from it. */
export function movedRegions(
  line: PageLine | undefined,
  by: number,
): { readonly regions?: readonly ScrollRegion[] } {
  if (line?.regions === undefined) return {};
  return { regions: line.regions.map((region) => ({ ...region, from: region.from + by })) };
}

/**
 * Lines with runs put before each, as an indent, a bar or a mark: `first` before the first line,
 * `rest` before the others. The stops move right by the width put before them.
 */
export function prefixed(laid: Laid, first: readonly Run[], rest: readonly Run[] = first): Laid {
  const firstWidth = runsWidth(first);
  const restWidth = runsWidth(rest);
  const lines = laid.lines.map((line, index) => ({
    runs: [...(index === 0 ? first : rest), ...line.runs],
    ...movedRegions(line, index === 0 ? firstWidth : restWidth),
  }));
  const stops = laid.stops.map((stop) =>
    shiftedStop(stop, (line) => (line === 0 ? firstWidth : restWidth)),
  );
  return { lines, stops };
}

/** Stretches of the page one below the other, each stop moved down by the lines above it. */
export function stacked(parts: readonly Laid[]): Laid {
  const lines: PageLine[] = [];
  const stops: Stop[] = [];
  for (const part of parts) {
    const at = lines.length;
    for (const stop of part.stops) stops.push(at === 0 ? stop : { ...stop, line: stop.line + at });
    for (const line of part.lines) lines.push(line);
  }
  return { lines, stops };
}
