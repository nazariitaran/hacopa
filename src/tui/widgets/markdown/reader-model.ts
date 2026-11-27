import type { PageThread, PageThreadAnchor } from "../../../core/comment.ts";
import type { Icons } from "../../../core/icons.ts";
import {
  CARET_HIGHLIGHT,
  createAnchor,
  createAnchors,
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
import { type ParsedPage, type Segment, segmentsOf } from "../../../core/markdown/segments.ts";
import type { CodeFiletype, SyntaxSpan } from "../../../core/syntax.ts";
import type { ThemeColours } from "../../../core/themes/tokens.ts";
import type { RowMove, Step } from "../commands.ts";
import type { CaretDirection } from "./commands.ts";
import type { CodeHighlighter, CodeRequest } from "./highlighter.ts";
import {
  applyLineHighlights,
  buildVisibleSegmentMap,
  type ColumnHighlightRange,
  expandsTabs,
  resolveOneAnchor,
  revealAncestors,
  segmentColumnToIndex,
  segmentIndexToColumn,
  threadHighlights,
  type VisibleSegmentMap,
} from "./highlights.ts";
import { type LayoutOptions, layoutPage } from "./layout.ts";
import {
  type BlockViews,
  cells,
  type MarkdownStops,
  type PageLayout,
  type PageLine,
  type ReaderData,
  type Run,
  type Stop,
  type StopAction,
  segmentAt,
  stopColumns,
  type ViewState,
} from "./runs.ts";

/** Notice emitted when `c` is pressed on whitespace in keyboard select mode. */
export const MOVE_ONTO_WORD_NOTICE = "move onto a word to comment";

/** Maximum laid-out line width in the reader so lines stay readable on wide terminals. */
export const MAX_READER_WIDTH = 100;

/** Request to reveal a thread in the reader: either a thread id or `{ id, seq }` to re-reveal. */
export type RevealThreadRequest = number | { readonly id: number; readonly seq: number };

/** A line of the reader on screen, which the model fills. */
export interface LineSlot {
  refresh(): void;
}

/** What a slot draws: a page line, with highlighted runs and the cells of the focused stop on it. */
export interface ShownLine {
  /** The page line, from 0. */
  readonly index: number;
  readonly line: PageLine;
  /** Runs with thread, selection, and caret highlights applied; `line.runs` when none. */
  readonly runs: readonly Run[];
  /** Increments whenever thread highlights, active thread, selection or caret change. */
  readonly highlightVersion: number;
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
  /** Problems to mark inline on refused blocks. */
  readonly problems?: readonly PageCheckProblem[] | undefined;
  readonly focused: boolean;
  /** Where focus lands as the reader takes it: the first stop on screen for 1, the last for -1. */
  readonly entry?: Step | undefined;
  /** The body has not been read yet: an entry waits for it. */
  readonly reading?: boolean | undefined;
  /** Colours the code blocks; without it they draw plain. */
  readonly highlighter?: CodeHighlighter | undefined;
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

/** The scrollbar's part the model sets. */
export interface ScrollBarSlot {
  scrollSize: number;
  viewportSize: number;
  scrollPosition: number;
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
  /**
   * The colours of the shown page's code blocks by filetype and text, kept here so the
   * highlighter's own store cannot drop them; null while asked for, and for a block left plain.
   * Each text is asked for once per page.
   */
  private code = new Map<string, readonly SyntaxSpan[] | null>();
  private disposed = false;
  private readonly layouts = new Map<number, PageLayout>();
  private lineStarts: number[] | undefined;
  private segmentCache: SegmentCache | undefined;
  private threadRanges: ReadonlyMap<string, readonly ColumnHighlightRange[]> | undefined;
  private selectRanges: ReadonlyMap<string, readonly ColumnHighlightRange[]> | undefined;
  private visibleCache: { layout: PageLayout; map: VisibleSegmentMap } | undefined;
  private selectState: SelectState | null = null;
  private readonly selectListeners = new Set<() => void>();
  private highlightVersion = 0;
  private lastRevealKey: string | null = null;
  private pendingReveal: number | null = null;
  private width = 0;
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
        this.values.set(key, value);
        this.relayout();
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
    if (was.page !== next.page) {
      this.segmentCache = undefined;
      this.threadRanges = undefined;
      this.visibleCache = undefined;
      if (this.selectState !== null) this.clearSelectState();
    }
    if (was.page !== next.page || was.highlighter !== next.highlighter) this.code = new Map();
    if (was.threads !== next.threads) this.threadRanges = undefined;

    const layoutChanged =
      was.page !== next.page ||
      was.message !== next.message ||
      was.icons !== next.icons ||
      was.views !== next.views ||
      was.markdownStops !== next.markdownStops ||
      was.data !== next.data ||
      was.readOnly !== next.readOnly ||
      was.problems !== next.problems ||
      was.highlighter !== next.highlighter;

    const highlightsChanged =
      was.page !== next.page ||
      was.threads !== next.threads ||
      was.activeThreadId !== next.activeThreadId;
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

    if (layoutChanged) this.relayout();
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
    for (const { key, value } of updates) {
      if (this.values.get(key) !== value || !this.values.has(key)) {
        this.values.set(key, value);
        stateChanged = true;
      }
    }
    if (stateChanged) this.relayout();

    const laid = this.layout();
    if (laid === undefined) return;
    const seg = byKey.get(resolved.segmentKey)?.segment;
    const tabs = seg !== undefined && expandsTabs(seg);
    const colStart = seg === undefined ? 0 : segmentIndexToColumn(seg.text, resolved.start, tabs);
    const colEnd = seg === undefined ? 0 : segmentIndexToColumn(seg.text, resolved.end, tabs);

    let targetLine: number | undefined;
    let fallbackLine: number | undefined;
    for (let i = 0; i < laid.lines.length; i++) {
      const line = laid.lines[i];
      if (line === undefined) continue;
      for (const run of line.runs) {
        if (run.segment !== resolved.segmentKey || run.column === undefined) continue;
        if (fallbackLine === undefined) fallbackLine = i;
        const runEnd = run.column + cells(run.text);
        if (run.column < colEnd && runEnd > colStart) {
          targetLine = i;
          break;
        }
      }
      if (targetLine !== undefined) break;
    }
    const lineIndex = targetLine ?? fallbackLine;
    if (lineIndex !== undefined) this.ensureLineVisible(lineIndex);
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
    this.top = this.clamped(this.top);
    this.refresh();
    this.enterWhenReady();
    this.revealWhenReady();
  }

  setHeight(height: number): void {
    if (height <= 0 || height === this.height) return;
    this.height = height;
    this.top = this.clamped(this.top);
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

    const runs = this.highlightedRuns(line.runs);
    const stop = this.selectState === null ? this.focusedStop(laid) : undefined;
    if (stop !== undefined && index >= stop.line && index < stop.line + stop.height) {
      const { from, to } = stopColumns(stop, index);
      return {
        index,
        line,
        runs,
        highlightVersion: this.highlightVersion,
        highlight: { from, to },
      };
    }
    return { index, line, runs, highlightVersion: this.highlightVersion };
  }

  move(to: RowMove): void {
    const page = Math.max(1, this.height);
    switch (to) {
      case "up":
        this.scrollTo(this.top - 1);
        return;
      case "down":
        this.scrollTo(this.top + 1);
        return;
      case "page-up":
        this.scrollTo(this.top - page);
        return;
      case "page-down":
        this.scrollTo(this.top + page);
        return;
      case "first":
        this.scrollTo(0);
        return;
      case "last":
        this.scrollTo(Number.MAX_SAFE_INTEGER);
        return;
    }
  }

  scrollTo(line: number): void {
    const next = this.clamped(Math.round(line));
    if (next === this.top) return;
    this.top = next;
    this.refresh();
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

  /** A click on a cell of the viewport: the stop under it takes focus and the click. */
  click(row: number, column: number): boolean {
    this.entering = null;
    const laid = this.layout();
    if (laid === undefined || row < 0 || column < 0 || column >= this.width) return false;
    if (this.height > 0 && row >= this.height) return false;
    const line = this.top + row;
    // A stop inside another, as a link in a task item, comes after it and takes the click.
    const stop = laid.stops.findLast((each) => {
      if (line < each.line || line >= each.line + each.height) return false;
      const { from, to } = stopColumns(each, line);
      return column >= from && column < to;
    });
    if (stop === undefined) return false;
    this.focusStop(stop);
    const click = stop.actions.click;
    return (
      click === undefined || click({ line: line - stop.line, column: column - stop.from }) !== false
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
    const at = segmentAt(line.runs, column);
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
    if (targetLine !== undefined) this.ensureLineVisible(targetLine);
    this.refresh();
    return true;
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
    // A stop moved to scrolls into view, its first line first when it is taller than the screen.
    const height = Math.max(1, this.height);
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
    return laid.stops.filter((stop) => this.onScreen(stop));
  }

  /** What the commands' checks would answer now, as one string to compare. */
  private available(): string {
    const laid = this.layout();
    const stop = laid === undefined ? undefined : this.focusedStop(laid);
    const actions =
      this.selectState === null && stop !== undefined && this.onScreen(stop)
        ? Object.keys(stop.actions)
        : [];
    return `${this.canWalk(1)} ${this.canWalk(-1)} ${actions.join(" ")}|${this.inSelectMode()}|${this.canSelect()}`;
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
      for (const run of line.runs) {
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
      for (const run of line.runs) {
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
    if (threads.size === 0 && (select === undefined || select.size === 0)) return runs;
    const active = this.input.activeThreadId ?? null;
    return applyLineHighlights(
      runs,
      (segmentKey) => {
        const t = threads.get(segmentKey);
        const s = select?.get(segmentKey);
        if (t === undefined) return s;
        if (s === undefined) return t;
        return [...t, ...s];
      },
      active,
    );
  }

  // -------------------------------------------------------------------------------------------
  // Layout & lifecycle

  private layOut(width: number): PageLayout {
    const contentWidth = Math.min(width, MAX_READER_WIDTH);
    const { message, icons, views, markdownStops, data, readOnly, problems, page, highlighter } =
      this.input;
    if (message !== undefined) {
      return {
        width: contentWidth,
        lines: [{ runs: [{ text: message, style: { fg: "mutedText" } }] }],
        stops: [],
      };
    }
    const options: LayoutOptions = {
      width: contentWidth,
      icons,
      state: this.state,
      sourceLine: (line) => this.sourceLine(line),
      ...(views === undefined ? {} : { views }),
      ...(markdownStops === undefined ? {} : { markdownStops }),
      ...(data === undefined ? {} : { data }),
      ...(readOnly === undefined ? {} : { readOnly }),
      ...(problems === undefined ? {} : { problems }),
    };
    if (highlighter === undefined) return layoutPage(page, options);
    const known = this.code;
    const wanted: CodeRequest[] = [];
    const code = (filetype: CodeFiletype, text: string) => {
      const key = `${filetype}\n${text}`;
      if (known.has(key)) return known.get(key) ?? undefined;
      const spans = highlighter.colours(filetype, text);
      known.set(key, spans ?? null);
      if (spans === undefined) wanted.push({ filetype, text });
      return spans;
    };
    const laid = layoutPage(page, { ...options, code });
    if (wanted.length > 0) this.highlight(highlighter, wanted, known);
    return laid;
  }

  /**
   * Asks for the colours of the code blocks without them, and lays the page out again once they
   * come, while the reader still shows the page it asked for.
   */
  private highlight(
    highlighter: CodeHighlighter,
    wanted: readonly CodeRequest[],
    known: Map<string, readonly SyntaxSpan[] | null>,
  ): void {
    highlighter.request(wanted).then(
      (answers) => {
        let came = false;
        for (const [index, { filetype, text }] of wanted.entries()) {
          const spans = answers[index];
          if (spans === undefined) continue;
          known.set(`${filetype}\n${text}`, spans);
          came = true;
        }
        if (came && !this.disposed && this.code === known) this.relayout();
      },
      // The highlighter never rejects; were it to, the page stays as it is.
      () => {},
    );
  }

  /** The reader is gone: an answer that comes later lays nothing out. */
  dispose(): void {
    this.disposed = true;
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

  private relayout(): void {
    this.layouts.clear();
    this.visibleCache = undefined;
    if (this.selectState !== null) this.clearSelectState();
    this.top = this.clamped(this.top);
    this.refresh();
  }

  private updateBar(): void {
    const bar = this.bar;
    if (bar === null) return;
    bar.scrollSize = this.layout()?.lines.length ?? 0;
    bar.viewportSize = Math.max(1, this.height);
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
