import type { PageThread, PageThreadAnchor } from "../../../core/entities/comment.ts";
import type { Icons } from "../../../core/icons.ts";
import {
  CARET_HIGHLIGHT,
  createAnchor,
  createAnchors,
  type HighlightId,
  resolveAnchor,
  SEARCH_ACTIVE_HIGHLIGHT,
  SEARCH_MATCH_HIGHLIGHT,
  SELECTION_HIGHLIGHT,
  type SelectionPoint,
} from "../../../core/markdown/anchors.ts";
import {
  caretRange,
  moveLeft,
  moveRight,
  moveVertical,
  selectionSpan,
  spanRanges,
  wordSpan,
} from "../../../core/markdown/caret.ts";
import type { PageCheckProblem } from "../../../core/markdown/page-check.ts";
import {
  type DocumentMatch,
  DocumentSearchIndex,
  type DocumentSearchResults,
  EMPTY_SEARCH_RESULTS,
} from "../../../core/markdown/search.ts";
import {
  type CodeBlock,
  type ParsedPage,
  type Segment,
  segmentsOf,
  walk,
} from "../../../core/markdown/segments.ts";
import type { CodeFiletype } from "../../../core/markdown/syntax/filetypes.ts";
import type { TokenSpan } from "../../../core/markdown/syntax/scanner.ts";
import { tokenizeCode } from "../../../core/markdown/syntax/tokenize.ts";
import type { ThemeColours } from "../../../core/themes/tokens.ts";
import type { RowMove, Step } from "../commands.ts";
import { type ScrollBarSlot, sizeScrollBar } from "../scroll-bar.ts";
import { eachFullRun, isBarOnly, maxScrollOf, regionRuns, splicedRuns } from "./code-scroll.ts";
import type { CaretDirection } from "./commands.ts";
import {
  applyLineHighlights,
  buildVisibleSegmentMap,
  type ColumnHighlightRange,
  collapsedNodeIds,
  expandsTabs,
  resolveOneAnchor,
  revealAncestors,
  segmentColumnToIndex,
  segmentIndexToColumn,
  segmentRangesToColumns,
  threadHighlights,
  type VisibleSegmentMap,
} from "./highlights.ts";
import { type LayoutOptions, layoutPage } from "./layout.ts";
import {
  type BlockViews,
  cells,
  type FenceView,
  fenceViewOf,
  type HScrollActions,
  type MarkdownStops,
  type PageLayout,
  type PageLine,
  type ReaderData,
  type Run,
  type ScrollRegion,
  type Stop,
  type StopAction,
  segmentAt,
  stopColumns,
  type ViewState,
} from "./runs.ts";
import { FENCE_VIEWS } from "./views.ts";

/** Notice emitted when `c` is pressed on whitespace in keyboard select mode. */
export const MOVE_ONTO_WORD_NOTICE = "move onto a word to comment";

/** Maximum laid-out line width in the reader so lines stay readable on wide terminals. */
export const MAX_READER_WIDTH = 100;

/** Request to reveal a thread in the reader: either a thread id or `{ id, seq }` to re-reveal. */
export type RevealThreadRequest = number | { readonly id: number; readonly seq: number };

/** The stop under a cell of the viewport, and the page line and column of that cell. */
interface StopHit {
  readonly stop: Stop;
  readonly line: number;
  readonly column: number;
}

/** A line of the reader on screen, which the model fills. */
export interface LineSlot {
  refresh(): void;
}

/** What a slot draws: a page line, with highlighted runs and the cells of the focused stop on it. */
export interface ShownLine {
  /** The page line, from 0. */
  readonly index: number;
  readonly line: PageLine;
  /** The line's runs as scrolled sideways, with thread, selection, and caret highlights applied. */
  readonly runs: readonly Run[];
  /** Increments whenever thread highlights, active thread, selection or caret change. */
  readonly highlightVersion: number;
  /** On a line that scrolls sideways, increments whenever a code block is scrolled. */
  readonly scrollVersion?: number;
  /** The line is a code block's scrollbar with no text beside it, so there is nothing to copy. */
  readonly barOnly?: boolean;
  readonly highlight?: { readonly from: number; readonly to: number };
}

/** One selected `kit-page-line` from OpenTUI's mouse selection. */
export interface MouseSelectedLine {
  readonly pageLine: number;
  readonly runs: readonly Run[];
  readonly start: number;
  readonly end: number;
}

export interface ReaderInput {
  readonly page: ParsedPage;
  /** The page's source, for the lines of blocks drawn as written. */
  readonly source: string;
  /** Drawn in `mutedText` in place of the page, as for an empty page. */
  readonly message?: string | undefined;
  readonly icons: Icons;
  readonly colours: ThemeColours;
  readonly views?: BlockViews | undefined;
  readonly markdownStops?: MarkdownStops | undefined;
  readonly data?: Partial<ReaderData> | undefined;
  readonly readOnly?: boolean | undefined;
  /** The terminal's height, for the blocks that keep to a part of it. */
  readonly screenRows?: number | undefined;
  /** Problems to mark inline on refused blocks. */
  readonly problems?: readonly PageCheckProblem[] | undefined;
  readonly focused: boolean;
  /** Where focus lands as the reader takes it: the first stop on screen for 1, the last for -1. */
  readonly entry?: Step | undefined;
  /** The body has not been read yet: an entry waits for it. */
  readonly reading?: boolean | undefined;
  /** Page comment threads; only open, non-detached anchors are highlighted. */
  readonly threads?: readonly PageThread[] | undefined;
  /** The currently active thread id, highlighted with `commentActive`. */
  readonly activeThreadId?: number | null | undefined;
  /** Reveals the named thread (opening hidden tabs/expanders and scrolling it into view). */
  readonly revealThreadId?: RevealThreadRequest | null | undefined;
  /** Called when the user clicks a highlighted thread cell. */
  readonly onActivateThread?: ((threadId: number) => void) | undefined;
  /** Called when the user comments on a mouse selection or keyboard caret/selection. */
  readonly onComment?: ((anchors: readonly PageThreadAnchor[]) => void) | undefined;
  /** Called to show a notice, such as pressing `c` on whitespace in keyboard select mode. */
  readonly onNotice?: ((message: string) => void) | undefined;
}

interface SelectState {
  caret: SelectionPoint;
  anchor: SelectionPoint | null;
  goal: number | undefined;
}

interface SegmentCache {
  readonly segments: readonly Segment[];
  readonly byKey: ReadonlyMap<string, { readonly index: number; readonly segment: Segment }>;
}

/** Preferred width of the floating search box in terminal cells, clamped to fit narrow panes. */
export const FIND_BAR_PREFERRED_WIDTH = 34;
export const FIND_BAR_MIN_WIDTH = 16;

/** Compute the floating search bar's width in terminal cells for an available content width. */
export function findBarWidth(viewportWidth: number): number {
  const available = viewportWidth > 0 ? viewportWidth : FIND_BAR_PREFERRED_WIDTH;
  return Math.max(
    Math.min(FIND_BAR_MIN_WIDTH, available),
    Math.min(FIND_BAR_PREFERRED_WIDTH, available),
  );
}

/** Compute the floating search bar's height in terminal rows: 1 when compact, 3 when framed. */
export function findBarHeight(viewportHeight: number): 1 | 3 {
  return viewportHeight > 0 && viewportHeight < 4 ? 1 : 3;
}

export type FindBarDock = "top" | "bottom";

/** Snapshot of in-document find state, read by the floating search box. */
export interface FindSnapshot {
  readonly open: boolean;
  readonly query: string;
  readonly count: number;
  /** 0-based active match index, or -1 when there are no matches. */
  readonly active: number;
  /** Vertical dock: top-right normally, bottom-right when a top match sits behind the bar. */
  readonly dock: FindBarDock;
}

interface MatchLocation {
  readonly line: number;
  /** Columns on the line, or in the region's code when it has one, as that can scroll under them. */
  readonly start: number;
  readonly end: number;
  readonly region?: ScrollRegion;
}

const KEPT_WIDTHS = 4;

function revealKey(request: RevealThreadRequest | null | undefined): string | null {
  if (request === null || request === undefined) return null;
  return typeof request === "number" ? String(request) : `${request.id}:${request.seq}`;
}

function revealId(request: RevealThreadRequest | null | undefined): number | null {
  if (request === null || request === undefined) return null;
  return typeof request === "number" ? request : request.id;
}

/**
 * The reader's own state, outside React: the page laid out at the width it is drawn at (kept per
 * width, so a scroll lays nothing out), the first line on screen, the focused stop, the blocks'
 * view state, thread highlights, and keyboard select mode. Its slots draw from it, so a scroll,
 * resize, or caret move needs no React render; it lasts as long as the reader stays mounted.
 */
export class ReaderModel {
  private input: ReaderInput;
  private readonly values = new Map<string, unknown>();
  /** How far each code block is scrolled sideways; a block that shrank is clamped as it is read. */
  private readonly codeScroll = new Map<string, number>();
  private scrollVersion = 0;
  private readonly hscroll: HScrollActions = {
    offset: (key) => this.codeScroll.get(key) ?? 0,
    scrollBy: (key, delta, maxScroll) => {
      const from = Math.min(maxScroll, this.codeScroll.get(key) ?? 0);
      if (!this.setCodeScroll(key, from + delta, maxScroll)) return false;
      this.updateFindDock();
      this.refresh();
      return true;
    },
  };
  /** Cached syntax spans for the shown page's code blocks by filetype and text. */
  private code = new Map<string, readonly TokenSpan[]>();
  private readonly layouts = new Map<number, PageLayout>();
  private lineStarts: number[] | undefined;
  private segmentCache: SegmentCache | undefined;
  private threadRanges: ReadonlyMap<string, readonly ColumnHighlightRange[]> | undefined;
  private selectRanges: ReadonlyMap<string, readonly ColumnHighlightRange[]> | undefined;
  private visibleCache: { layout: PageLayout; map: VisibleSegmentMap } | undefined;
  private selectState: SelectState | null = null;
  private readonly selectListeners = new Set<() => void>();
  private searchIndexCache: DocumentSearchIndex | undefined;
  private findOpen = false;
  private findQuery = "";
  private rawFindResults: DocumentSearchResults = EMPTY_SEARCH_RESULTS;
  private findResults: DocumentSearchResults = EMPTY_SEARCH_RESULTS;
  private activeMatchIndex = -1;
  private activeMatchLocation: MatchLocation | undefined;
  private findDock: FindBarDock = "top";
  private findAnchor: { segment: number; offset: number } = { segment: 0, offset: 0 };
  private readonly searchRangesCache = new Map<string, readonly ColumnHighlightRange[]>();
  private findSnapshotCache: FindSnapshot = {
    open: false,
    query: "",
    count: 0,
    active: -1,
    dock: "top",
  };
  private readonly findListeners = new Set<() => void>();
  private highlightVersion = 0;
  private lastRevealKey: string | null = null;
  private pendingReveal: number | null = null;
  private width = 0;
  private contentWidth = 0;
  private height = 0;
  private top = 0;
  private stopKey: string | null = null;
  /** The entry focus came in with, until the page is laid out with its body to take it. */
  private entering: Step | null = null;
  private readonly slots = new Set<LineSlot>();
  private bar: ScrollBarSlot | null = null;
  private readonly onChange: () => void;
  private readonly onAvailability: () => void;
  private availability = "";
  readonly state: ViewState;

  /**
   * `onChange` asks for a frame; `onAvailability` tells the footer that what the reader's commands
   * can do has changed: a stop came on or off screen, another took focus, or select mode changed.
   */
  constructor(
    input: ReaderInput,
    onChange: () => void = () => {},
    onAvailability: () => void = () => {},
  ) {
    this.input = input;
    // A reader that mounts with focus, as when one key selects a page and the next moves to it.
    this.entering = input.focused ? (input.entry ?? null) : null;
    this.lastRevealKey = revealKey(input.revealThreadId);
    this.pendingReveal = revealId(input.revealThreadId);
    this.onChange = onChange;
    this.onAvailability = onAvailability;
    this.state = {
      get: <T>(key: string, initial: T): T =>
        this.values.has(key) ? (this.values.get(key) as T) : initial,
      set: (key, value) => {
        if (this.values.get(key) === value && this.values.has(key)) return;
        const prevAnchor = this.findOpen ? this.activeMatchAnchor() : undefined;
        this.values.set(key, value);
        this.relayout(false, false);
        if (this.findOpen) {
          if (!key.endsWith(":open") && !key.endsWith(":tab")) {
            this.recomputeFindResults(prevAnchor);
            this.highlightVersion++;
          } else {
            this.updateFindDock();
          }
        }
        this.refresh();
      },
    };
  }

  get colours(): ThemeColours {
    return this.input.colours;
  }

  get focused(): boolean {
    return this.input.focused;
  }

  /** Takes the props the reader was drawn with; only what changed lays the page out again. */
  update(next: ReaderInput): void {
    const was = this.input;
    this.input = next;
    if (was.source !== next.source) this.lineStarts = undefined;
    const prevAnchor =
      was.page !== next.page && this.findOpen ? this.activeMatchAnchor() : undefined;
    if (was.page !== next.page) {
      this.segmentCache = undefined;
      this.threadRanges = undefined;
      this.visibleCache = undefined;
      this.searchIndexCache = undefined;
      this.searchRangesCache.clear();
      this.code = new Map();
      if (this.selectState !== null) this.clearSelectState();
    }
    if (was.threads !== next.threads) this.threadRanges = undefined;

    let findChanged = false;
    if (next.message !== undefined) {
      if (this.findOpen) {
        this.resetFindState();
        findChanged = true;
      }
    } else if (was.page !== next.page && this.findOpen) {
      findChanged = true;
    }

    const layoutChanged =
      was.page !== next.page ||
      was.message !== next.message ||
      was.icons !== next.icons ||
      was.views !== next.views ||
      was.markdownStops !== next.markdownStops ||
      was.data !== next.data ||
      was.readOnly !== next.readOnly ||
      was.problems !== next.problems;

    const highlightsChanged =
      was.page !== next.page ||
      was.threads !== next.threads ||
      was.activeThreadId !== next.activeThreadId ||
      findChanged;
    if (highlightsChanged) this.highlightVersion++;

    const nextRevealKey = revealKey(next.revealThreadId);
    if (nextRevealKey !== this.lastRevealKey) {
      this.lastRevealKey = nextRevealKey;
      this.pendingReveal = revealId(next.revealThreadId);
    }

    if (!next.focused) {
      this.entering = null;
      if (this.selectState !== null) this.clearSelectState();
    } else if (!was.focused && next.entry !== undefined) {
      this.entering = next.entry;
    }

    if (layoutChanged) {
      this.relayout(false, false);
      if (was.page !== next.page && this.findOpen && next.message === undefined) {
        this.recomputeFindResults(prevAnchor);
      }
      this.refresh();
    }
    // Only a diagram's rows follow the screen's height, and they hold no text, so the text's
    // segments and a keyboard selection over them stay as they were.
    else if (was.screenRows !== next.screenRows) this.relayout(true);
    else if (
      was.colours !== next.colours ||
      was.focused !== next.focused ||
      was.onComment !== next.onComment ||
      highlightsChanged
    ) {
      this.refresh();
    }
    this.enterWhenReady();
    this.revealWhenReady();
  }

  /**
   * Takes the entry focus came in with once the page is laid out with its body: the first (1) or
   * last (-1) stop on screen takes focus, and with none on screen no stop has it.
   */
  private enterWhenReady(): void {
    const step = this.entering;
    if (step === null || !this.input.focused || this.input.reading === true) return;
    const laid = this.layout();
    if (laid === undefined || this.height <= 0) return;
    this.entering = null;
    const shown = this.stopsOnScreen(laid);
    const target = step === 1 ? shown[0] : shown.at(-1);
    if (target !== undefined) this.focusStop(target);
    else if (this.stopKey !== null) {
      this.stopKey = null;
      this.refresh();
    }
  }

  /**
   * Reveals a pending thread once the layout and viewport height are ready: opens any closed
   * expanders or inactive tabs containing its first non-detached anchor, and scrolls it into view.
   */
  private revealWhenReady(): void {
    const id = this.pendingReveal;
    if (id === null || this.input.reading === true) return;
    if (this.width <= 0 || this.height <= 0) return;
    const thread = this.input.threads?.find((t) => t.id === id);
    // Keep pendingReveal when threads have not arrived yet so a later update retries it.
    if (thread === undefined) return;
    this.pendingReveal = null;

    const { segments, byKey } = this.segments();
    let resolved:
      | { readonly segmentKey: string; readonly start: number; readonly end: number }
      | undefined;
    for (const anchor of thread.anchors) {
      if (anchor.detached) continue;
      resolved = resolveOneAnchor(segments, byKey, anchor);
      if (resolved !== undefined) break;
    }
    if (resolved === undefined) return;

    const updates = revealAncestors(this.input.page.nodes, resolved.segmentKey);
    let stateChanged = false;
    let fenceStateChanged = false;
    for (const { key, value } of updates) {
      if (this.values.get(key) !== value || !this.values.has(key)) {
        this.values.set(key, value);
        stateChanged = true;
        if (!key.endsWith(":open") && !key.endsWith(":tab")) fenceStateChanged = true;
      }
    }
    if (stateChanged) {
      const prevAnchor = fenceStateChanged && this.findOpen ? this.activeMatchAnchor() : undefined;
      this.relayout(false, false);
      if (fenceStateChanged && this.findOpen) {
        this.recomputeFindResults(prevAnchor);
        this.highlightVersion++;
      } else if (this.findOpen) {
        this.updateFindDock();
      }
      this.refresh();
    }

    const laid = this.layout();
    if (laid === undefined) return;
    const seg = byKey.get(resolved.segmentKey)?.segment;
    const tabs = seg !== undefined && expandsTabs(seg);
    const colStart = seg === undefined ? 0 : segmentIndexToColumn(seg.text, resolved.start, tabs);
    const colEnd = seg === undefined ? 0 : segmentIndexToColumn(seg.text, resolved.end, tabs);

    const found = this.locate(laid, resolved.segmentKey, colStart, colEnd);
    if (found === undefined) return;
    const panned =
      found.region !== undefined && this.ensureCodeColumnVisible(found.region, colStart, colEnd);
    this.ensureLineVisible(found.line);
    if (panned) {
      this.updateFindDock();
      this.refresh();
    }
  }

  /**
   * Where columns of a segment are drawn, first to last: their first line, or the segment's first
   * when none of them shows, as in a cut table cell.
   */
  private locate(
    laid: PageLayout,
    segmentKey: string,
    colStart: number,
    colEnd: number,
  ): MatchLocation | undefined {
    let found: MatchLocation | undefined;
    let fallback: MatchLocation | undefined;
    for (let i = 0; i < laid.lines.length && found === undefined; i++) {
      const line = laid.lines[i];
      if (line === undefined) continue;
      eachFullRun(line, (run, width, at, region) => {
        if (run.segment !== segmentKey || run.column === undefined) return false;
        if (region !== undefined) {
          found = { line: i, start: colStart, end: colEnd, region };
          return true;
        }
        fallback ??= { line: i, start: at, end: at + width };
        if (run.column >= colEnd || run.column + width <= colStart) return false;
        found = {
          line: i,
          start: at + Math.max(0, colStart - run.column),
          end: at + Math.min(width, colEnd - run.column),
        };
        return true;
      });
    }
    return found ?? fallback;
  }

  attach(slot: LineSlot): () => void {
    this.slots.add(slot);
    return () => this.slots.delete(slot);
  }

  setBar(bar: ScrollBarSlot | null): void {
    this.bar = bar;
    this.updateBar();
  }

  /** The width the slots are laid out at; a hidden reader's zero is ignored. */
  setWidth(width: number): void {
    if (width <= 0 || width === this.width) return;
    this.width = width;
    this.activeMatchLocation = undefined;
    this.top = this.clamped(this.top);
    if (this.findOpen && this.findQuery.length > 0) {
      this.refilterFindResults();
    } else {
      this.updateFindDock();
    }
    this.refresh();
    this.enterWhenReady();
    this.revealWhenReady();
  }

  /** Available width of the content row (excluding scrollbar and outer padding) for find bar geometry. */
  setContentWidth(width: number): void {
    if (width <= 0 || width === this.contentWidth) return;
    this.contentWidth = width;
    if (this.findOpen) this.updateFindDock();
  }

  setHeight(height: number): void {
    if (height <= 0 || height === this.height) return;
    this.height = height;
    this.top = this.clamped(this.top);
    this.updateFindDock();
    this.refresh();
    this.enterWhenReady();
    this.revealWhenReady();
  }

  /** The page laid out at the slots' width, once they have one. */
  layout(): PageLayout | undefined {
    if (this.width <= 0) return undefined;
    const cached = this.layouts.get(this.width);
    if (cached !== undefined) return cached;
    const laid = this.layOut(this.width);
    if (this.layouts.size >= KEPT_WIDTHS) {
      const oldest = this.layouts.keys().next().value;
      if (oldest !== undefined) this.layouts.delete(oldest);
    }
    this.layouts.set(this.width, laid);
    return laid;
  }

  /** The first line on screen. */
  firstLine(): number {
    return this.top;
  }

  lineAt(slot: number): ShownLine | undefined {
    const laid = this.layout();
    const index = this.top + slot;
    const line = laid?.lines[index];
    if (laid === undefined || line === undefined) return undefined;

    const stop = this.selectState === null ? this.focusedStop(laid) : undefined;
    const on = stop !== undefined && index >= stop.line && index < stop.line + stop.height;
    const span = on ? stopColumns(stop, index) : undefined;
    const highlight = span !== undefined && span.to > span.from ? span : undefined;
    return {
      index,
      line,
      runs: this.highlightedRuns(this.scrolledRuns(line, highlight)),
      highlightVersion: this.highlightVersion,
      ...(line.regions === undefined
        ? {}
        : { scrollVersion: this.scrollVersion, barOnly: isBarOnly(line) }),
      ...(highlight === undefined ? {} : { highlight }),
    };
  }

  /** The line's runs with its code blocks at their scroll; `focus` is the focused stop's cells. */
  private scrolledRuns(
    line: PageLine,
    focus?: { readonly from: number; readonly to: number },
  ): readonly Run[] {
    return splicedRuns(line, (region) =>
      regionRuns(
        region,
        this.codeOffset(region),
        this.input.focused && focus?.from === region.from,
      ),
    );
  }

  private codeOffset(region: ScrollRegion): number {
    return Math.min(maxScrollOf(region), this.codeScroll.get(region.key) ?? 0);
  }

  /** Quiet: the caller refreshes. False when the block was already there. */
  private setCodeScroll(key: string, offset: number, maxScroll: number): boolean {
    const next = Math.max(0, Math.min(maxScroll, offset));
    if (next === (this.codeScroll.get(key) ?? 0)) return false;
    this.codeScroll.set(key, next);
    this.scrollVersion++;
    return true;
  }

  /**
   * Scrolls the code block under a cell of the viewport sideways; false when there is none, true
   * when there is, though it is already as far as it goes.
   */
  scrollCodeAt(row: number, column: number, delta: number): boolean {
    if (row < 0 || (this.height > 0 && row >= this.height)) return false;
    const region = this.layout()?.lines[this.top + row]?.regions?.find(
      (each) => column >= each.from && column < each.from + each.room,
    );
    if (region === undefined) return false;
    this.hscroll.scrollBy(region.key, delta, maxScrollOf(region));
    return true;
  }

  /**
   * Scrolls a code block so columns of its code show, with a few cells beside them, their start
   * first when they are wider than the block. Quiet: the caller refreshes when it returns true.
   */
  private ensureCodeColumnVisible(region: ScrollRegion, colStart: number, colEnd: number): boolean {
    const { inner } = region;
    const offset = this.codeOffset(region);
    const margin = Math.min(4, Math.floor(inner / 4));
    let next = offset;
    if (colStart < offset) next = colStart - margin;
    else if (colEnd > offset + inner) next = Math.min(colStart, colEnd - inner + margin);
    return next !== offset && this.setCodeScroll(region.key, next, maxScrollOf(region));
  }

  /** False when the page was already scrolled as far as the move goes. */
  move(to: RowMove): boolean {
    const page = Math.max(1, this.height);
    const was = this.top;
    switch (to) {
      case "up":
        this.scrollTo(this.top - 1);
        break;
      case "down":
        this.scrollTo(this.top + 1);
        break;
      case "page-up":
        this.scrollTo(this.top - page);
        break;
      case "page-down":
        this.scrollTo(this.top + page);
        break;
      case "first":
        this.scrollTo(0);
        break;
      case "last":
        this.scrollTo(Number.MAX_SAFE_INTEGER);
        break;
    }
    return this.top !== was;
  }

  scrollTo(line: number, repaint = true): void {
    const next = this.clamped(Math.round(line));
    if (next === this.top) return;
    this.top = next;
    if (repaint) {
      if (this.findOpen) this.updateFindDock();
      this.refresh();
    }
  }

  scrollBy(lines: number): void {
    this.scrollTo(this.top + lines);
  }

  private ensureLineVisible(lineIndex: number): void {
    const height = Math.max(1, this.height);
    if (lineIndex < this.top) this.scrollTo(lineIndex);
    else if (lineIndex >= this.top + height) this.scrollTo(lineIndex - height + 1);
  }

  /** The stop `tab` (1) or `shift+tab` (-1) moves to among those on screen, if any. */
  private walkTarget(step: Step): Stop | undefined {
    if (this.selectState !== null) return undefined;
    const laid = this.layout();
    if (laid === undefined) return undefined;
    const shown = this.stopsOnScreen(laid);
    const current = this.focusedStop(laid);
    const at = current === undefined ? -1 : shown.indexOf(current);
    if (at < 0) return step === 1 ? shown[0] : shown.at(-1);
    return shown[at + step];
  }

  canWalk(step: Step): boolean {
    return this.walkTarget(step) !== undefined;
  }

  /** Moves focus to the next or previous stop on screen; past the last, none has it. */
  walk(step: Step): boolean {
    this.entering = null;
    const target = this.walkTarget(step);
    if (target === undefined) {
      if (this.stopKey !== null) {
        this.stopKey = null;
        this.refresh();
      }
      return false;
    }
    this.focusStop(target);
    return true;
  }

  /** The focused stop's action of that name, while the stop is on screen. */
  private action(name: string): StopAction | undefined {
    if (this.selectState !== null) return undefined;
    const laid = this.layout();
    if (laid === undefined) return undefined;
    const stop = this.focusedStop(laid);
    return stop !== undefined && this.onScreen(stop) ? stop.actions[name] : undefined;
  }

  canAct(name: string): boolean {
    return this.action(name) !== undefined;
  }

  /** Runs the focused stop's action of that name; false when it has none or it did nothing. */
  act(name: string): boolean {
    const action = this.action(name);
    return action !== undefined && action() !== false;
  }

  /** A press on a cell of the viewport: the stop under it takes focus and the click. */
  click(row: number, column: number): boolean {
    this.entering = null;
    const hit = this.stopAt(row, column, false);
    if (hit === undefined) return false;
    this.focusStop(hit.stop);
    return this.runClick(hit);
  }

  /**
   * A click that ended where it began on a cell of the viewport: runs the click of the `clickOnly`
   * stop under it, if any.
   */
  release(row: number, column: number): boolean {
    const hit = this.stopAt(row, column, true);
    return hit !== undefined && this.runClick(hit);
  }

  private stopAt(row: number, column: number, clickOnly: boolean): StopHit | undefined {
    const laid = this.layout();
    if (laid === undefined || row < 0 || column < 0 || column >= this.width) return undefined;
    if (this.height > 0 && row >= this.height) return undefined;
    const line = this.top + row;
    // A stop inside another, as a link in a task item, comes after it and takes the click.
    const stop = laid.stops.findLast((each) => {
      if ((each.clickOnly === true) !== clickOnly) return false;
      if (line < each.line || line >= each.line + each.height) return false;
      const { from, to } = stopColumns(each, line);
      return column >= from && column < to;
    });
    return stop === undefined ? undefined : { stop, line, column };
  }

  private runClick({ stop, line, column }: StopHit): boolean {
    const click = stop.actions.click;
    return (
      click === undefined ||
      click({ line: line - stop.line, column: column - stopColumns(stop, line).from }) !== false
    );
  }

  /** The open thread id covering the cell `(row, column)` in the viewport, if any. */
  threadAt(row: number, column: number): number | undefined {
    const map = this.threadHighlightMap();
    if (map.size === 0) return undefined;
    const laid = this.layout();
    if (laid === undefined || row < 0 || column < 0 || column >= this.width) return undefined;
    if (this.height > 0 && row >= this.height) return undefined;
    const line = laid.lines[this.top + row];
    if (line === undefined) return undefined;
    const at = segmentAt(this.scrolledRuns(line), column);
    if (at === undefined) return undefined;
    const ranges = map.get(at.segment);
    if (ranges === undefined) return undefined;
    const active = this.input.activeThreadId ?? null;
    let first: number | undefined;
    for (const range of ranges) {
      if (at.column >= range.colStart && at.column < range.colEnd && typeof range.id === "number") {
        if (range.id === active) return range.id;
        if (first === undefined) first = range.id;
      }
    }
    return first;
  }

  /** Activates the highlighted thread under `(row, column)`, if any. */
  activateThreadAt(row: number, column: number): boolean {
    const id = this.threadAt(row, column);
    if (id === undefined) return false;
    this.input.onActivateThread?.(id);
    return true;
  }

  // -------------------------------------------------------------------------------------------
  // Keyboard select mode & mouse selection -> anchors

  inSelectMode(): boolean {
    return this.selectState !== null;
  }

  subscribeSelectMode(listener: () => void): () => void {
    this.selectListeners.add(listener);
    return () => this.selectListeners.delete(listener);
  }

  private notifySelectListeners(): void {
    for (const listener of this.selectListeners) listener();
  }

  private clearSelectState(): void {
    if (this.selectState === null) return;
    this.selectState = null;
    this.selectRanges = undefined;
    this.highlightVersion++;
    this.notifySelectListeners();
  }

  /** True when the reader can enter keyboard select mode (`v`). */
  canSelect(): boolean {
    return (
      this.input.onComment !== undefined && this.selectState === null && this.hasVisibleSegment()
    );
  }

  /** Enters keyboard select mode at the first visible text in the viewport. */
  enterSelect(): boolean {
    if (this.input.onComment === undefined || this.selectState !== null) return false;
    const first = this.firstVisiblePoint();
    if (first === undefined) return false;
    this.selectState = { caret: first, anchor: null, goal: undefined };
    this.rebuildSelectRanges();
    this.highlightVersion++;
    this.notifySelectListeners();
    this.refresh();
    return true;
  }

  /** Exits keyboard select mode. */
  exitSelect(): boolean {
    if (this.selectState === null) return false;
    this.clearSelectState();
    this.refresh();
    return true;
  }

  /** Moves the keyboard caret, extending the selection from anchor when `extend` is true. */
  moveCaret(direction: CaretDirection, extend: boolean): boolean {
    const state = this.selectState;
    if (state === null) return false;
    const visible = this.visibleSegments();
    if (visible === undefined || visible.segments.length === 0) return false;

    if (extend) {
      if (state.anchor === null) state.anchor = state.caret;
    } else {
      state.anchor = null;
    }

    switch (direction) {
      case "left": {
        state.caret = this.stepHorizontal(visible, state.caret, -1);
        state.goal = undefined;
        break;
      }
      case "right": {
        state.caret = this.stepHorizontal(visible, state.caret, 1);
        state.goal = undefined;
        break;
      }
      case "up": {
        const moved = moveVertical(visible.segments, state.caret, -1, visible.linesOf, state.goal);
        state.caret = moved.point;
        state.goal = moved.goal;
        break;
      }
      case "down": {
        const moved = moveVertical(visible.segments, state.caret, 1, visible.linesOf, state.goal);
        state.caret = moved.point;
        state.goal = moved.goal;
        break;
      }
    }

    this.rebuildSelectRanges();
    this.highlightVersion++;
    const targetLine = visible.pageLineOf(state.caret);
    if (targetLine !== undefined) {
      if (this.ensureCaretColumnVisible(targetLine)) this.updateFindDock();
      this.ensureLineVisible(targetLine);
    }
    this.refresh();
    return true;
  }

  /** Scrolls the code block on the caret's line so the caret shows. Quiet, as the one it calls. */
  private ensureCaretColumnVisible(line: number): boolean {
    for (const region of this.layout()?.lines[line]?.regions ?? []) {
      const segment = region.fullRuns?.[0]?.run.segment;
      const ranges = segment === undefined ? undefined : this.selectRanges?.get(segment);
      const caret = ranges?.find((range) => range.id === CARET_HIGHLIGHT);
      if (caret === undefined) continue;
      return this.ensureCodeColumnVisible(region, caret.colStart, caret.colEnd);
    }
    return false;
  }

  /**
   * Moves one grapheme left or right, skipping hardbreaks (`\n`) and any undrawn columns (such as
   * collapsed wrap spaces or truncated table-cell tails) so the caret always lands on a drawn cell.
   */
  private stepHorizontal(
    visible: VisibleSegmentMap,
    from: SelectionPoint,
    dir: -1 | 1,
  ): SelectionPoint {
    const step = dir === -1 ? moveLeft : moveRight;
    let next = step(visible.segments, from);
    while (next.segment !== from.segment || next.index !== from.index) {
      const seg = visible.segments[next.segment];
      if (seg === undefined) break;
      const char = seg.text[next.index];
      const col = segmentIndexToColumn(seg.text, next.index, expandsTabs(seg));
      if (char !== "\n" && visible.isDrawnColumn(next.segment, col)) return next;
      const advanced = step(visible.segments, next);
      if (advanced.segment === next.segment && advanced.index === next.index) return from;
      next = advanced;
    }
    return next;
  }

  /**
   * Comments on the current keyboard selection, or the word under the bare caret. Emits a notice
   * and stays in select mode if the caret sits on whitespace with no word.
   */
  commentFromSelect(): boolean {
    const state = this.selectState;
    if (state === null || this.input.onComment === undefined) return false;
    const visible = this.visibleSegments();
    if (visible === undefined) return false;

    const span =
      state.anchor !== null
        ? selectionSpan(visible.segments, state.anchor, state.caret)
        : wordSpan(visible.segments, state.caret);
    const anchors = span === undefined ? [] : createAnchors(visible.segments, span.from, span.to);
    if (anchors.length === 0) {
      this.input.onNotice?.(MOVE_ONTO_WORD_NOTICE);
      return true;
    }
    this.clearSelectState();
    this.refresh();
    this.input.onComment(anchors);
    return true;
  }

  /** Whether `onComment` is wired on this reader. */
  hasCommentHandler(): boolean {
    return this.input.onComment !== undefined;
  }

  /** Converts OpenTUI's mouse-selected page lines into `PageThreadAnchor[]` for touched segments only. */
  anchorsFromMouseSelection(selectedLines: readonly MouseSelectedLine[]): PageThreadAnchor[] {
    if (selectedLines.length === 0 || this.input.message !== undefined) return [];
    const { segments, byKey } = this.segments();
    if (segments.length === 0) return [];

    const ordered = [...selectedLines].sort((a, b) => a.pageLine - b.pageLine);
    const touched = new Map<string, { index: number; start: number; end: number }>();

    for (const selected of ordered) {
      if (selected.end <= selected.start) continue;
      let at = 0;
      for (const run of selected.runs) {
        const width = cells(run.text);
        const runEnd = at + width;
        if (run.segment !== undefined && run.column !== undefined && width > 0) {
          const ovStart = Math.max(at, selected.start);
          const ovEnd = Math.min(runEnd, selected.end);
          if (ovEnd > ovStart) {
            const entry = byKey.get(run.segment);
            if (entry !== undefined) {
              const tabs = expandsTabs(entry.segment);
              const segColStart = run.column + (ovStart - at);
              const segColEnd = run.column + (ovEnd - at);
              const startIdx = segmentColumnToIndex(entry.segment.text, segColStart, "floor", tabs);
              const endIdx = segmentColumnToIndex(entry.segment.text, segColEnd, "ceil", tabs);
              if (endIdx > startIdx) {
                const existing = touched.get(run.segment);
                if (existing === undefined) {
                  touched.set(run.segment, { index: entry.index, start: startIdx, end: endIdx });
                } else {
                  existing.start = Math.min(existing.start, startIdx);
                  existing.end = Math.max(existing.end, endIdx);
                }
              }
            }
          }
        }
        at = runEnd;
      }
    }

    const anchors: PageThreadAnchor[] = [];
    for (const span of touched.values()) {
      const anchor = createAnchor(segments, span.index, span.start, span.end);
      if (anchor !== undefined) anchors.push(anchor);
    }
    return anchors;
  }

  /** The key of the focused stop, while one has focus. */
  focusedStopKey(): string | null {
    return this.stopKey;
  }

  private focusStop(stop: Stop): void {
    this.stopKey = stop.key;
    // A stop moved to scrolls into view, its first line first when it is taller than the screen; a
    // tall one already in view stays, so a press on a code block's bar does not jump to its top.
    const height = Math.max(1, this.height);
    if (stop.height > height && this.onScreen(stop)) {
      this.refresh();
      return;
    }
    if (stop.line < this.top) this.top = this.clamped(stop.line);
    else if (stop.line + stop.height > this.top + height) {
      this.top = this.clamped(Math.min(stop.line, stop.line + stop.height - height));
    }
    this.refresh();
  }

  private focusedStop(laid: PageLayout): Stop | undefined {
    const key = this.stopKey;
    return key === null ? undefined : laid.stops.find((stop) => stop.key === key);
  }

  private onScreen(stop: Stop): boolean {
    const end = this.top + Math.max(1, this.height);
    return stop.line < end && stop.line + stop.height > this.top;
  }

  private stopsOnScreen(laid: PageLayout): Stop[] {
    return laid.stops.filter((stop) => stop.clickOnly !== true && this.onScreen(stop));
  }

  /** What the commands' checks would answer now, as one string to compare. */
  private available(): string {
    const laid = this.layout();
    const stop = laid === undefined ? undefined : this.focusedStop(laid);
    const actions =
      this.selectState === null && stop !== undefined && this.onScreen(stop)
        ? Object.keys(stop.actions)
        : [];
    return `${this.canWalk(1)} ${this.canWalk(-1)} ${actions.join(" ")}|${this.inSelectMode()}|${this.canSelect()}|${this.canFind()}|${this.findOpen}|${this.findResults.count > 0}`;
  }

  private clamped(line: number): number {
    const count = this.layout()?.lines.length ?? 0;
    const most = Math.max(0, count - Math.max(1, this.height));
    return Math.max(0, Math.min(line, most));
  }

  // -------------------------------------------------------------------------------------------
  // Lazy caches for segments, thread highlights, and keyboard select ranges

  private segments(): SegmentCache {
    if (this.segmentCache !== undefined) return this.segmentCache;
    const segments = this.input.message !== undefined ? [] : segmentsOf(this.input.page);
    const byKey = new Map<string, { readonly index: number; readonly segment: Segment }>();
    for (let index = 0; index < segments.length; index++) {
      const segment = segments[index];
      if (segment !== undefined) byKey.set(segment.key, { index, segment });
    }
    this.segmentCache = { segments, byKey };
    return this.segmentCache;
  }

  private threadHighlightMap(): ReadonlyMap<string, readonly ColumnHighlightRange[]> {
    if (this.threadRanges !== undefined) return this.threadRanges;
    const threads = this.input.threads;
    if (threads === undefined || threads.length === 0 || this.input.message !== undefined) {
      this.threadRanges = new Map();
      return this.threadRanges;
    }
    const { segments, byKey } = this.segments();
    this.threadRanges = threadHighlights(segments, byKey, threads);
    return this.threadRanges;
  }

  private visibleSegments(): VisibleSegmentMap | undefined {
    const laid = this.layout();
    if (laid === undefined || this.input.message !== undefined) return undefined;
    if (this.visibleCache?.layout === laid) return this.visibleCache.map;
    const { byKey } = this.segments();
    const map = buildVisibleSegmentMap(laid, byKey);
    this.visibleCache = { layout: laid, map };
    return map;
  }

  /** Fast viewport-only check for whether any commentable text is currently on screen. */
  private hasVisibleSegment(): boolean {
    const laid = this.layout();
    if (laid === undefined || this.input.message !== undefined) return false;
    const end = Math.min(laid.lines.length, this.top + Math.max(1, this.height));
    for (let i = this.top; i < end; i++) {
      const line = laid.lines[i];
      if (line === undefined) continue;
      for (const run of this.scrolledRuns(line)) {
        if (run.segment !== undefined && run.column !== undefined && run.text.length > 0) {
          return true;
        }
      }
    }
    return false;
  }

  /** First visible segment point in the current viewport, skipping off-screen lines. */
  private firstVisiblePoint(): SelectionPoint | undefined {
    const laid = this.layout();
    if (laid === undefined || this.input.message !== undefined) return undefined;
    const end = Math.min(laid.lines.length, this.top + Math.max(1, this.height));
    for (let i = this.top; i < end; i++) {
      const line = laid.lines[i];
      if (line === undefined) continue;
      for (const run of this.scrolledRuns(line)) {
        if (run.segment === undefined || run.column === undefined || run.text.length === 0)
          continue;
        const visible = this.visibleSegments();
        if (visible === undefined) return undefined;
        const segIndex = visible.indexByKey.get(run.segment);
        if (segIndex === undefined) continue;
        const seg = visible.segments[segIndex];
        if (seg === undefined) continue;
        const index = segmentColumnToIndex(seg.text, run.column, "floor", expandsTabs(seg));
        return { segment: segIndex, index };
      }
    }
    return undefined;
  }

  private rebuildSelectRanges(): void {
    const state = this.selectState;
    if (state === null) {
      this.selectRanges = undefined;
      return;
    }
    const visible = this.visibleSegments();
    if (visible === undefined) {
      this.selectRanges = undefined;
      return;
    }
    const map = new Map<string, ColumnHighlightRange[]>();
    const addRange = (
      segIndex: number,
      start: number,
      end: number,
      id: typeof CARET_HIGHLIGHT | typeof SELECTION_HIGHLIGHT,
    ) => {
      const seg = visible.segments[segIndex];
      if (seg === undefined) return;
      const tabs = expandsTabs(seg);
      const colStart = segmentIndexToColumn(seg.text, start, tabs);
      const colEnd = segmentIndexToColumn(seg.text, end, tabs);
      if (colEnd <= colStart) return;
      let list = map.get(seg.key);
      if (list === undefined) {
        list = [];
        map.set(seg.key, list);
      }
      list.push({ colStart, colEnd, id });
    };

    if (state.anchor !== null) {
      const span = selectionSpan(visible.segments, state.anchor, state.caret);
      if (span !== undefined) {
        for (const range of spanRanges(visible.segments, span)) {
          addRange(range.segment, range.start, range.end, SELECTION_HIGHLIGHT);
        }
      }
    }
    const caret = caretRange(visible.segments, state.caret);
    if (caret !== undefined) {
      addRange(caret.segment, caret.start, caret.end, CARET_HIGHLIGHT);
    }
    this.selectRanges = map;
  }

  private highlightedRuns(runs: readonly Run[]): readonly Run[] {
    const threads = this.threadHighlightMap();
    const select = this.selectRanges;
    const hasSearch = this.findOpen && this.findResults.count > 0;
    if (threads.size === 0 && (select === undefined || select.size === 0) && !hasSearch) {
      return runs;
    }
    const active = this.input.activeThreadId ?? null;
    return applyLineHighlights(
      runs,
      (segmentKey) => {
        const t = threads.get(segmentKey);
        const s = select?.get(segmentKey);
        const f = hasSearch ? this.searchRangesFor(segmentKey) : undefined;
        if (f === undefined) {
          if (t === undefined) return s;
          if (s === undefined) return t;
          return [...t, ...s];
        }
        if (t === undefined && s === undefined) return f;
        return [...(t ?? []), ...(s ?? []), ...f];
      },
      active,
    );
  }

  // -------------------------------------------------------------------------------------------
  // In-document find

  /** True when the document has loaded, non-empty content that can be searched. */
  canFind(): boolean {
    return this.input.message === undefined && this.input.reading !== true;
  }

  isFindOpen(): boolean {
    return this.findOpen;
  }

  findSnapshot(): FindSnapshot {
    return this.findSnapshotCache;
  }

  subscribeFind(listener: () => void): () => void {
    this.findListeners.add(listener);
    return () => this.findListeners.delete(listener);
  }

  private notifyFindListeners(): void {
    const next: FindSnapshot = {
      open: this.findOpen,
      query: this.findQuery,
      count: this.findResults.count,
      active: this.activeMatchIndex,
      dock: this.findDock,
    };
    const prev = this.findSnapshotCache;
    if (
      prev.open === next.open &&
      prev.query === next.query &&
      prev.count === next.count &&
      prev.active === next.active &&
      prev.dock === next.dock
    ) {
      return;
    }
    this.findSnapshotCache = next;
    for (const listener of [...this.findListeners]) listener();
  }

  /** Opens in-document find (or keeps the existing query when already open). */
  openFind(): boolean {
    if (!this.canFind()) return false;
    if (this.selectState !== null) this.clearSelectState();
    if (this.stopKey !== null) this.stopKey = null;
    if (!this.findOpen) {
      this.findOpen = true;
      this.findQuery = "";
      this.rawFindResults = EMPTY_SEARCH_RESULTS;
      this.findResults = EMPTY_SEARCH_RESULTS;
      this.activeMatchIndex = -1;
      this.activeMatchLocation = undefined;
      this.findDock = "top";
      this.searchRangesCache.clear();
      this.findAnchor = this.viewportSearchAnchor();
      this.notifyFindListeners();
      this.refresh();
    } else {
      this.refresh();
    }
    return true;
  }

  /** Closes in-document find and clears all match highlights, keeping scroll position. */
  closeFind(): boolean {
    if (!this.findOpen) return false;
    this.resetFindState();
    this.highlightVersion++;
    this.refresh();
    return true;
  }

  /** Updates the search query, jumps to the nearest drawn match from the current anchor, and highlights. */
  setFindQuery(query: string): void {
    if (!this.findOpen || query === this.findQuery) return;
    this.findQuery = query;
    this.searchRangesCache.clear();
    if (query.length === 0) {
      this.rawFindResults = EMPTY_SEARCH_RESULTS;
      this.findResults = EMPTY_SEARCH_RESULTS;
      this.activeMatchIndex = -1;
      this.activeMatchLocation = undefined;
      this.findDock = "top";
    } else {
      this.rawFindResults = this.searchIndex().search(query);
      this.findResults = this.filterReachable(this.rawFindResults);
      this.activeMatchIndex =
        this.findResults.count === 0
          ? -1
          : this.findResults.nearestFrom(this.findAnchor.segment, this.findAnchor.offset);
      this.resolveAndScrollActiveMatch(1);
    }
    this.highlightVersion++;
    this.notifyFindListeners();
    this.refresh();
  }

  /** Steps to the next (`1`) or previous (`-1`) drawn match, wrapping around. */
  stepFind(step: Step): boolean {
    const count = this.findResults.count;
    if (!this.findOpen || count === 0) return false;
    const prevMatch = this.findResults.at(this.activeMatchIndex);
    if (prevMatch !== undefined) this.searchRangesCache.delete(prevMatch.segmentKey);

    this.activeMatchIndex =
      this.activeMatchIndex < 0
        ? step > 0
          ? 0
          : count - 1
        : (this.activeMatchIndex + step + count) % count;

    this.resolveAndScrollActiveMatch(step);
    const nextMatch = this.findResults.at(this.activeMatchIndex);
    if (nextMatch !== undefined) {
      this.searchRangesCache.delete(nextMatch.segmentKey);
      this.findAnchor = { segment: nextMatch.segment, offset: nextMatch.start };
    }
    this.highlightVersion++;
    this.notifyFindListeners();
    this.refresh();
    return true;
  }

  private resetFindState(): void {
    this.findOpen = false;
    this.findQuery = "";
    this.rawFindResults = EMPTY_SEARCH_RESULTS;
    this.findResults = EMPTY_SEARCH_RESULTS;
    this.activeMatchIndex = -1;
    this.activeMatchLocation = undefined;
    this.findDock = "top";
    this.searchRangesCache.clear();
    this.notifyFindListeners();
  }

  /** Collects code blocks inside collapsed nodes whose fence view defines `hidesCode()`. */
  private collapsedFenceViews(
    collapsed: ReadonlySet<string>,
  ): ReadonlyMap<string, { readonly block: CodeBlock; readonly view: FenceView }> {
    const fences = new Map<string, { readonly block: CodeBlock; readonly view: FenceView }>();
    if (collapsed.size === 0) return fences;
    walk(this.input.page.nodes, (node) => {
      if (node.kind !== "markdown" || !collapsed.has(node.id)) return;
      for (const [index, block] of node.blocks.entries()) {
        if (block.kind !== "code") continue;
        const view = fenceViewOf(FENCE_VIEWS, block);
        if (view?.hidesCode !== undefined) {
          fences.set(`${node.id}:${index}`, { block, view });
        }
      }
    });
    return fences;
  }

  /**
   * Filters raw search results to matches that are currently drawn or inside collapsed containers
   * (excluding visible dropped table columns and fences whose `FenceView.hidesCode()` hides code).
   */
  private filterReachable(raw: DocumentSearchResults): DocumentSearchResults {
    if (raw.count === 0) return raw;
    const visible = this.visibleSegments()?.indexByKey;
    if (visible === undefined) return raw;
    const collapsed = collapsedNodeIds(this.input.page.nodes, this.state);
    const collapsedFences = this.collapsedFenceViews(collapsed);
    const fenceHidden = new Map<string, boolean>();
    return raw.filter((segmentKey) => {
      if (visible.has(segmentKey)) return true;
      const firstSep = segmentKey.indexOf(":");
      const nodeId = firstSep < 0 ? segmentKey : segmentKey.slice(0, firstSep);
      if (!collapsed.has(nodeId)) return false;
      const lastSep = segmentKey.lastIndexOf(":");
      const blockKey = lastSep < 0 ? segmentKey : segmentKey.slice(0, lastSep);
      const fence = collapsedFences.get(blockKey);
      if (fence !== undefined) {
        let hidden = fenceHidden.get(blockKey);
        if (hidden === undefined) {
          hidden = fence.view.hidesCode?.(fence.block, blockKey, this.state) === true;
          fenceHidden.set(blockKey, hidden);
        }
        return !hidden;
      }
      return true;
    });
  }

  /** Captures a context-based anchor for the active match so refresh/fence changes track it across edits. */
  private activeMatchAnchor(): PageThreadAnchor | undefined {
    const match = this.findResults.at(this.activeMatchIndex);
    const idx = this.searchIndexCache;
    if (match === undefined || idx === undefined) return undefined;
    return createAnchor(idx.segments, match.segment, match.start, match.end);
  }

  private recomputeFindResults(prevAnchor: PageThreadAnchor | undefined): void {
    this.searchRangesCache.clear();
    this.activeMatchLocation = undefined;
    if (this.findQuery.length === 0) {
      this.rawFindResults = EMPTY_SEARCH_RESULTS;
      this.findResults = EMPTY_SEARCH_RESULTS;
      this.activeMatchIndex = -1;
      this.findDock = "top";
      this.findAnchor = this.viewportSearchAnchor();
      this.notifyFindListeners();
      return;
    }
    const idx = this.searchIndex();
    this.rawFindResults = idx.search(this.findQuery);
    this.findResults = this.filterReachable(this.rawFindResults);
    const resolved = prevAnchor === undefined ? undefined : resolveAnchor(idx.segments, prevAnchor);
    if (resolved !== undefined) {
      this.findAnchor = { segment: resolved.segment, offset: resolved.start };
    } else {
      this.findAnchor = this.viewportSearchAnchor();
    }
    if (this.findResults.count === 0) {
      this.activeMatchIndex = -1;
      this.findDock = "top";
    } else {
      this.activeMatchIndex = this.findResults.nearestFrom(
        this.findAnchor.segment,
        this.findAnchor.offset,
      );
      this.resolveAndScrollActiveMatch(1);
    }
    this.notifyFindListeners();
  }

  /** Re-filters cached raw results after a width change (e.g. table columns appearing/disappearing). */
  private refilterFindResults(): void {
    const prevMatch = this.findResults.at(this.activeMatchIndex);
    const nextResults = this.filterReachable(this.rawFindResults);
    if (nextResults === this.findResults) {
      this.updateFindDock();
      return;
    }
    this.findResults = nextResults;
    this.searchRangesCache.clear();
    this.highlightVersion++;

    let kept = -1;
    if (prevMatch !== undefined && nextResults.count > 0) {
      const at = nextResults.nearestFrom(prevMatch.segment, prevMatch.start);
      const candidate = nextResults.at(at);
      if (
        candidate !== undefined &&
        candidate.segment === prevMatch.segment &&
        candidate.start === prevMatch.start
      ) {
        kept = at;
      }
    }
    if (kept >= 0) {
      this.activeMatchIndex = kept;
      this.findDock = this.dockFor(this.activeLocation());
    } else if (nextResults.count === 0) {
      this.activeMatchIndex = -1;
      this.activeMatchLocation = undefined;
      this.findDock = "top";
    } else {
      this.activeMatchIndex = nextResults.nearestFrom(
        this.findAnchor.segment,
        this.findAnchor.offset,
      );
      this.resolveAndScrollActiveMatch(1);
    }
    this.notifyFindListeners();
  }

  /** Builds the reusable search index over all document segments (reachability is filtered per query). */
  private searchIndex(): DocumentSearchIndex {
    if (this.searchIndexCache !== undefined) return this.searchIndexCache;
    this.searchIndexCache = new DocumentSearchIndex(this.segments().segments);
    return this.searchIndexCache;
  }

  /** First searchable segment and offset at or after the top of the current viewport. */
  private viewportSearchAnchor(): { segment: number; offset: number } {
    const laid = this.layout();
    if (laid === undefined) return { segment: 0, offset: 0 };
    const idx = this.searchIndex();
    const { byKey } = this.segments();
    for (let i = this.top; i < laid.lines.length; i++) {
      const line = laid.lines[i];
      if (line === undefined) continue;
      for (const run of this.scrolledRuns(line)) {
        if (run.segment === undefined || run.column === undefined || run.text.length === 0) {
          continue;
        }
        const segIdx = idx.indexOfKey(run.segment);
        if (segIdx < 0) continue;
        const seg = byKey.get(run.segment)?.segment;
        const offset =
          seg === undefined
            ? 0
            : segmentColumnToIndex(seg.text, run.column, "floor", expandsTabs(seg));
        return { segment: segIdx, offset };
      }
    }
    return { segment: 0, offset: 0 };
  }

  /** Lazily computes display-column search highlight ranges for one visible segment only. */
  private searchRangesFor(segmentKey: string): readonly ColumnHighlightRange[] | undefined {
    const cached = this.searchRangesCache.get(segmentKey);
    if (cached !== undefined) return cached.length === 0 ? undefined : cached;
    const entry = this.segments().byKey.get(segmentKey);
    if (entry === undefined) {
      this.searchRangesCache.set(segmentKey, []);
      return undefined;
    }
    const raw: { readonly start: number; readonly end: number; readonly id: HighlightId }[] = [];
    this.findResults.forSegment(segmentKey, (matchIdx, start, end) => {
      raw.push({
        start,
        end,
        id: matchIdx === this.activeMatchIndex ? SEARCH_ACTIVE_HIGHLIGHT : SEARCH_MATCH_HIGHLIGHT,
      });
    });
    const ranges = segmentRangesToColumns(entry.segment, raw);
    this.searchRangesCache.set(segmentKey, ranges);
    return ranges.length === 0 ? undefined : ranges;
  }

  /**
   * Auto-expands closed `details` / inactive `tabs` for the active match, checking drawn status
   * in O(1) via `visibleSegments().indexByKey` and computing `matchLocation()` only for the chosen
   * match. Quiet: caller refreshes once.
   */
  private resolveAndScrollActiveMatch(step: Step): void {
    const count = this.findResults.count;
    this.activeMatchLocation = undefined;
    if (count === 0 || this.width <= 0 || this.height <= 0) {
      this.findDock = "top";
      return;
    }
    const startIdx = this.activeMatchIndex < 0 ? (step > 0 ? 0 : count - 1) : this.activeMatchIndex;

    let visible = this.visibleSegments()?.indexByKey;
    const saved: { readonly key: string; readonly had: boolean; readonly prev: unknown }[] = [];
    let speculatedSig: string | null = null;
    const restoreSaved = (): void => {
      if (saved.length === 0) return;
      for (let i = saved.length - 1; i >= 0; i--) {
        const entry = saved[i];
        if (entry === undefined) continue;
        if (entry.had) this.values.set(entry.key, entry.prev);
        else this.values.delete(entry.key);
      }
      saved.length = 0;
      speculatedSig = null;
      this.relayout(true, false);
      visible = this.visibleSegments()?.indexByKey;
    };

    const commit = (candidateIdx: number, match: DocumentMatch, loc: MatchLocation): void => {
      if (candidateIdx !== this.activeMatchIndex) {
        const prev = this.findResults.at(this.activeMatchIndex);
        if (prev !== undefined) this.searchRangesCache.delete(prev.segmentKey);
        this.activeMatchIndex = candidateIdx;
        this.searchRangesCache.delete(match.segmentKey);
      }
      this.activeMatchLocation = loc;
      this.ensureMatchVisible(loc.line);
      if (loc.region !== undefined) this.ensureCodeColumnVisible(loc.region, loc.start, loc.end);
      this.findDock = this.dockFor(loc);
    };

    const updatesByNode = new Map<
      string,
      readonly { readonly key: string; readonly value: unknown }[]
    >();
    const ancestorsOf = (
      segmentKey: string,
    ): readonly { readonly key: string; readonly value: unknown }[] => {
      const colon = segmentKey.indexOf(":");
      const nodeId = colon < 0 ? segmentKey : segmentKey.slice(0, colon);
      let cached = updatesByNode.get(nodeId);
      if (cached === undefined) {
        // Pass empty fence views so custom fence views (such as rendered Mermaid diagrams) stay intact.
        cached = revealAncestors(this.input.page.nodes, segmentKey, {});
        updatesByNode.set(nodeId, cached);
      }
      return cached;
    };

    for (let attempt = 0; attempt < count; attempt++) {
      const candidateIdx = (startIdx + attempt * step + count) % count;
      const match = this.findResults.at(candidateIdx);
      if (match === undefined) continue;

      if (visible?.has(match.segmentKey)) {
        if (saved.length > 0) {
          const updates = ancestorsOf(match.segmentKey);
          const needsSpeculation = saved.every((entry) =>
            updates.some((u) => u.key === entry.key && u.value === this.values.get(entry.key)),
          );
          if (needsSpeculation) {
            const loc = this.matchLocation(match);
            if (loc !== undefined) {
              saved.length = 0;
              commit(candidateIdx, match, loc);
              return;
            }
            continue;
          }
          restoreSaved();
          if (!visible?.has(match.segmentKey)) continue;
        }
        const loc = this.matchLocation(match);
        if (loc !== undefined) {
          commit(candidateIdx, match, loc);
          return;
        }
        continue;
      }

      const updates = ancestorsOf(match.segmentKey);
      if (updates.length === 0) continue;
      const sig = updates.map((u) => `${u.key}=${String(u.value)}`).join("|");
      if (sig === speculatedSig) continue;

      restoreSaved();
      let changed = false;
      for (const { key, value } of updates) {
        const had = this.values.has(key);
        const prev = this.values.get(key);
        if (!had || prev !== value) {
          saved.push({ key, had, prev });
          this.values.set(key, value);
          changed = true;
        }
      }
      if (!changed) continue;
      speculatedSig = sig;
      this.relayout(true, false);
      visible = this.visibleSegments()?.indexByKey;
      if (visible?.has(match.segmentKey)) {
        const loc = this.matchLocation(match);
        if (loc !== undefined) {
          saved.length = 0;
          commit(candidateIdx, match, loc);
          return;
        }
      }
    }

    restoreSaved();
    // No match is laid out at the current width.
    this.activeMatchIndex = -1;
    this.findDock = "top";
  }

  private matchLocation(match: DocumentMatch): MatchLocation | undefined {
    const laid = this.layout();
    if (laid === undefined) return undefined;
    const seg = this.segments().byKey.get(match.segmentKey)?.segment;
    const tabs = seg !== undefined && expandsTabs(seg);
    const colStart = seg === undefined ? 0 : segmentIndexToColumn(seg.text, match.start, tabs);
    const colEnd = seg === undefined ? 0 : segmentIndexToColumn(seg.text, match.end, tabs);
    return this.locate(laid, match.segmentKey, colStart, colEnd);
  }

  /** The column on its line where a match ends, or none when its code block is scrolled off it. */
  private shownEnd({ region, start, end }: MatchLocation): number | undefined {
    if (region === undefined) return end;
    const offset = this.codeOffset(region);
    if (end <= offset || start >= offset + region.inner) return undefined;
    return region.from + region.padding + Math.min(region.inner, end - offset);
  }

  /**
   * Docks the floating bar at bottom-right when the active match sits in the top rows behind the
   * top-right bar and the viewport has room to move the bar to the bottom without covering it.
   */
  private dockFor(loc: MatchLocation | undefined): FindBarDock {
    if (loc === undefined || this.height <= 0) return "top";
    const barH = findBarHeight(this.height);
    const row = loc.line - this.top;
    if (row < 0 || row >= barH) return "top";
    const room = this.contentWidth > 0 ? this.contentWidth : this.width;
    const barW = findBarWidth(room);
    const laidWidth = this.layout()?.width ?? this.width;
    const viewportLeft = Math.floor(Math.max(0, room - laidWidth) / 2);
    const barLineColStart = room - barW - viewportLeft;
    const end = this.shownEnd(loc);
    const overlapsTop = end !== undefined && end > barLineColStart;
    return overlapsTop && row < this.height - barH ? "bottom" : "top";
  }

  private activeLocation(): MatchLocation | undefined {
    if (this.activeMatchLocation !== undefined) return this.activeMatchLocation;
    const active = this.findResults.at(this.activeMatchIndex);
    if (active === undefined) return undefined;
    if (!this.visibleSegments()?.indexByKey.has(active.segmentKey)) return undefined;
    const loc = this.matchLocation(active);
    this.activeMatchLocation = loc;
    return loc;
  }

  private updateFindDock(): void {
    if (!this.findOpen) return;
    const next = this.dockFor(this.activeLocation());
    if (next !== this.findDock) {
      this.findDock = next;
      this.notifyFindListeners();
    }
  }

  /**
   * Scrolls `lineIndex` into view with room below the top-right floating search box when viewport
   * height permits, while guaranteeing visibility down to 1-row viewports. Quiet: caller refreshes.
   */
  private ensureMatchVisible(lineIndex: number): void {
    const height = Math.max(1, this.height);
    const topClear = height >= 4 ? 3 : height >= 2 ? 1 : 0;
    const visibleTop = this.top === 0 ? 0 : this.top + topClear;
    if (lineIndex >= visibleTop && lineIndex < this.top + height) return;
    const context = Math.min(height - 1, Math.max(topClear, Math.floor(height / 3)));
    this.scrollTo(Math.max(0, lineIndex - context), false);
  }

  // -------------------------------------------------------------------------------------------
  // Layout & lifecycle

  private layOut(width: number): PageLayout {
    const contentWidth = Math.min(width, MAX_READER_WIDTH);
    const { message, icons, views, markdownStops, data, readOnly, screenRows, problems, page } =
      this.input;
    if (message !== undefined) {
      return {
        width: contentWidth,
        lines: [{ runs: [{ text: message, style: { fg: "mutedText" } }] }],
        stops: [],
      };
    }
    const known = this.code;
    const code = (filetype: CodeFiletype, text: string): readonly TokenSpan[] => {
      const key = `${filetype}\n${text}`;
      let spans = known.get(key);
      if (spans === undefined) {
        spans = tokenizeCode(filetype, text);
        known.set(key, spans);
      }
      return spans;
    };
    const options: LayoutOptions = {
      width: contentWidth,
      icons,
      state: this.state,
      sourceLine: (line) => this.sourceLine(line),
      code,
      hscroll: this.hscroll,
      ...(views === undefined ? {} : { views }),
      ...(markdownStops === undefined ? {} : { markdownStops }),
      ...(data === undefined ? {} : { data }),
      ...(readOnly === undefined ? {} : { readOnly }),
      ...(screenRows === undefined ? {} : { screenRows }),
      ...(problems === undefined ? {} : { problems }),
    };
    return layoutPage(page, options);
  }

  private sourceLine(line: number): string {
    const source = this.input.source;
    if (this.lineStarts === undefined) {
      const starts = [0];
      for (let at = source.indexOf("\n"); at >= 0; at = source.indexOf("\n", at + 1)) {
        starts.push(at + 1);
      }
      this.lineStarts = starts;
    }
    const start = this.lineStarts[line];
    if (start === undefined) return "";
    const end = this.lineStarts[line + 1];
    return source.slice(start, end === undefined ? undefined : end - 1).replace(/\r$/, "");
  }

  private relayout(keepSelect = false, repaint = true): void {
    this.layouts.clear();
    this.visibleCache = undefined;
    this.activeMatchLocation = undefined;
    if (keepSelect) this.rebuildSelectRanges();
    else if (this.selectState !== null) this.clearSelectState();
    this.top = this.clamped(this.top);
    if (repaint) this.refresh();
  }

  private updateBar(): void {
    const bar = this.bar;
    if (bar === null) return;
    sizeScrollBar(bar, this.layout()?.lines.length ?? 0, Math.max(1, this.height));
    bar.scrollPosition = this.top;
  }

  private refresh(): void {
    for (const slot of this.slots) slot.refresh();
    this.updateBar();
    this.onChange();
    const available = this.available();
    if (available !== this.availability) {
      this.availability = available;
      this.onAvailability();
    }
  }
}
