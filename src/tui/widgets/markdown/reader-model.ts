import type { Icons } from "../../../core/icons.ts";
import type { ParsedPage } from "../../../core/markdown/segments.ts";
import type { CodeFiletype, SyntaxSpan } from "../../../core/syntax.ts";
import type { ThemeColours } from "../../../core/themes/tokens.ts";
import type { RowMove, Step } from "../commands.ts";
import type { CodeHighlighter, CodeRequest } from "./highlighter.ts";
import { type LayoutOptions, layoutPage } from "./layout.ts";
import {
  type BlockViews,
  type MarkdownStops,
  type PageLayout,
  type PageLine,
  type ReaderData,
  type Stop,
  type StopAction,
  stopColumns,
  type ViewState,
} from "./runs.ts";

/** A line of the reader on screen, which the model fills. */
export interface LineSlot {
  refresh(): void;
}

/** What a slot draws: a page line, with the cells of the focused stop on it. */
export interface ShownLine {
  /** The page line, from 0. */
  readonly index: number;
  readonly line: PageLine;
  readonly highlight?: { readonly from: number; readonly to: number };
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
  readonly focused: boolean;
  /** Where focus lands as the reader takes it: the first stop on screen for 1, the last for -1. */
  readonly entry?: Step | undefined;
  /** The body has not been read yet: an entry waits for it. */
  readonly reading?: boolean | undefined;
  /** Colours the code blocks; without it they draw plain. */
  readonly highlighter?: CodeHighlighter | undefined;
}

/** The scrollbar's part the model sets. */
export interface ScrollBarSlot {
  scrollSize: number;
  viewportSize: number;
  scrollPosition: number;
}

const KEPT_WIDTHS = 4;

/**
 * The reader's own state, outside React: the page laid out at the width it is drawn at (kept per
 * width, so a scroll lays nothing out), the first line on screen, the focused stop, and the blocks'
 * view state. Its slots draw from it, so a scroll or a resize needs no React render; it lasts as
 * long as the reader stays mounted.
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
   * can do has changed: a stop came on or off screen, or another took focus.
   */
  constructor(
    input: ReaderInput,
    onChange: () => void = () => {},
    onAvailability: () => void = () => {},
  ) {
    this.input = input;
    // A reader that mounts with focus, as when one key selects a page and the next moves to it.
    this.entering = input.focused ? (input.entry ?? null) : null;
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
    if (was.page !== next.page || was.highlighter !== next.highlighter) this.code = new Map();
    const layoutChanged =
      was.page !== next.page ||
      was.message !== next.message ||
      was.icons !== next.icons ||
      was.views !== next.views ||
      was.markdownStops !== next.markdownStops ||
      was.data !== next.data ||
      was.readOnly !== next.readOnly ||
      was.highlighter !== next.highlighter;
    if (!next.focused) this.entering = null;
    else if (!was.focused && next.entry !== undefined) this.entering = next.entry;
    if (layoutChanged) this.relayout();
    else if (was.colours !== next.colours || was.focused !== next.focused) this.refresh();
    this.enterWhenReady();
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
  }

  setHeight(height: number): void {
    if (height <= 0 || height === this.height) return;
    this.height = height;
    this.top = this.clamped(this.top);
    this.refresh();
    this.enterWhenReady();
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
    const stop = this.focusedStop(laid);
    if (stop !== undefined && index >= stop.line && index < stop.line + stop.height) {
      const { from, to } = stopColumns(stop, index);
      return { index, line, highlight: { from, to } };
    }
    return { index, line };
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

  /** The stop `tab` (1) or `shift+tab` (-1) moves to among those on screen, if any. */
  private walkTarget(step: Step): Stop | undefined {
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
    if (laid === undefined || laid.stops.length === 0) return "";
    const stop = this.focusedStop(laid);
    const actions = stop !== undefined && this.onScreen(stop) ? Object.keys(stop.actions) : [];
    return `${this.canWalk(1)} ${this.canWalk(-1)} ${actions.join(" ")}`;
  }

  private clamped(line: number): number {
    const count = this.layout()?.lines.length ?? 0;
    const most = Math.max(0, count - Math.max(1, this.height));
    return Math.max(0, Math.min(line, most));
  }

  private layOut(width: number): PageLayout {
    const { message, icons, views, markdownStops, data, readOnly, page, highlighter } = this.input;
    if (message !== undefined) {
      return {
        width,
        lines: [{ runs: [{ text: message, style: { fg: "mutedText" } }] }],
        stops: [],
      };
    }
    const options: LayoutOptions = {
      width,
      icons,
      state: this.state,
      sourceLine: (line) => this.sourceLine(line),
      ...(views === undefined ? {} : { views }),
      ...(markdownStops === undefined ? {} : { markdownStops }),
      ...(data === undefined ? {} : { data }),
      ...(readOnly === undefined ? {} : { readOnly }),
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
