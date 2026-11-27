import {
  type BoxRenderable,
  CliRenderEvents,
  type CliRenderer,
  type MouseEvent,
  type ScrollBarRenderable,
} from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useRenderer, useTerminalDimensions } from "@opentui/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PageThread, PageThreadAnchor } from "../../../core/comment.ts";
import { type ParsedPage, parsePage } from "../../../core/markdown/segments.ts";
import { notifyAvailability } from "../../commands/availability.ts";
import { useCommandLayer } from "../../commands/layers.tsx";
import { useColours, useIcons } from "../../theme.tsx";
import { ROWS_LAYER, type RowsControl, registerRows, type Step } from "../commands.ts";
import { type FocusProps, useLatest } from "../controls.ts";
import type { KitBoxRenderable } from "../renderables.ts";
import { wheelRows } from "../rows.tsx";
import { Line } from "../text.tsx";
import { READER_LAYER, READER_SELECT_LAYER, READERS, type ReaderControl } from "./commands.ts";
import { useHighlighter } from "./highlighter-context.tsx";
import { KitPageLineRenderable } from "./page-line.ts";
import {
  type MouseSelectedLine,
  type ReaderInput,
  ReaderModel,
  type RevealThreadRequest,
} from "./reader-model.ts";
import type { BlockViews, MarkdownStops, ReaderData } from "./runs.ts";

export interface ReaderProps extends FocusProps {
  /** The page's name, on the line above it (or in the border when `borderTitle` is true). */
  readonly title: string;
  /** Draw `title` as the box's border title instead of an inner heading line. */
  readonly borderTitle?: boolean;
  /** Minimum height of the reader box, in terminal rows. */
  readonly minHeight?: number;
  /** The page's source: null for an empty page, undefined while it has not been read. */
  readonly body: string | null | undefined;
  /** Shown for an empty page. */
  readonly empty?: string;
  /** How many problems the page has, for the line above it; the parser's unless given. */
  readonly problems?: (page: ParsedPage) => number;
  /** `BLOCK_VIEWS` unless given. */
  readonly views?: BlockViews;
  /** `MARKDOWN_STOPS` unless given. */
  readonly markdownStops?: MarkdownStops;
  /** What the block views and the stops draw from; the same object until it changes. */
  readonly data?: Partial<ReaderData>;
  /** Draws the page and writes nothing to it: a task's box does not tick. */
  readonly readOnly?: boolean;
  /**
   * Where focus lands when the reader takes it: the first stop on screen for 1, the last for -1.
   * Unset, the stop that had it keeps it.
   */
  readonly entry?: Step;
  /** Page comment threads; only open, non-detached anchors are highlighted. */
  readonly threads?: readonly PageThread[] | undefined;
  /** The currently active thread id, highlighted with `commentActive`. */
  readonly activeThreadId?: number | null | undefined;
  /** Reveals a thread: opens hidden tabs/expanders and scrolls its first anchor into view. */
  readonly revealThreadId?: RevealThreadRequest | null | undefined;
  /** Called when the user clicks a highlighted thread cell. */
  readonly onActivateThread?: ((threadId: number) => void) | undefined;
  /** Called when the user comments on a mouse selection or keyboard caret/selection. */
  readonly onComment?: ((anchors: readonly PageThreadAnchor[]) => void) | undefined;
  /** Called to show a notice, such as pressing `c` on whitespace in keyboard select mode. */
  readonly onNotice?: ((message: string) => void) | undefined;
}

export const EMPTY_PAGE = "This page is empty";

const parserProblems = (page: ParsedPage): number => page.problems.length;

function problemText(count: number, icon: string): string {
  return `${icon} ${count} ${count === 1 ? "problem" : "problems"}`;
}

function combineMatchers(a: ReactiveMatcher, b: ReactiveMatcher | undefined): ReactiveMatcher {
  if (b === undefined) return a;
  return {
    get: () => a.get() && b.get(),
    subscribe(onChange) {
      const offA = a.subscribe(onChange);
      const offB = b.subscribe(onChange);
      return () => {
        offA();
        offB();
      };
    },
  };
}

/** Extracts mouse-selected `kit-page-line` ranges belonging to `model`. */
function mouseSelectedLines(renderer: CliRenderer, model: ReaderModel): MouseSelectedLine[] {
  const selection = renderer.getSelection();
  if (selection === null) return [];
  const lines: MouseSelectedLine[] = [];
  for (const renderable of selection.selectedRenderables) {
    if (!(renderable instanceof KitPageLineRenderable)) continue;
    if (renderable.model !== model) continue;
    const pageLine = renderable.pageLine;
    if (pageLine === undefined) continue;
    const range = renderable.getSelection();
    if (range === null || range.end <= range.start) continue;
    lines.push({ pageLine, runs: renderable.runs, start: range.start, end: range.end });
  }
  return lines;
}

interface PointerDown {
  readonly x: number;
  readonly y: number;
  readonly row: number;
  readonly column: number;
  hitStop: boolean;
  dragged: boolean;
}

/**
 * A page drawn from markdown: its name and problem count on a line above it, then the page, of which
 * only the lines on screen are drawn. The row keys and the wheel scroll it; `tab` walks the stops on
 * screen and `enter` acts on one. Its scroll, its focused stop and its blocks' state are its own, so
 * a covered reader keeps them, and a new page wants a new reader (`key`).
 */
export function Reader(props: ReaderProps) {
  const { title, body, focused = false, active } = props;
  const colours = useColours();
  const icons = useIcons();
  const highlighter = useHighlighter();
  const renderer = useRenderer();
  const { height: screenHeight } = useTerminalDimensions();
  const target = useRef<KitBoxRenderable | null>(null);
  const viewport = useRef<BoxRenderable | null>(null);
  const bar = useRef<ScrollBarRenderable | null>(null);
  const pointerDown = useRef<PointerDown | null>(null);
  const latest = useLatest(props);

  const page = useMemo(() => parsePage(body ?? ""), [body]);
  const countProblems = props.problems ?? parserProblems;
  const count = useMemo(() => countProblems(page), [countProblems, page]);
  const input: ReaderInput = {
    page,
    source: body ?? "",
    message: body === null ? (props.empty ?? EMPTY_PAGE) : body === undefined ? "" : undefined,
    icons,
    colours,
    views: props.views,
    markdownStops: props.markdownStops,
    data: props.data,
    readOnly: props.readOnly,
    focused,
    entry: props.entry,
    reading: body === undefined,
    highlighter,
    threads: props.threads,
    activeThreadId: props.activeThreadId,
    revealThreadId: props.revealThreadId,
    onActivateThread: props.onActivateThread,
    onComment: props.onComment,
    onNotice: props.onNotice,
  };
  const [model] = useState(
    () => new ReaderModel(input, () => target.current?.requestRender(), notifyAvailability),
  );
  useLayoutEffect(() => {
    model.update(input);
  });
  useLayoutEffect(() => {
    model.setBar(bar.current);
    return () => {
      model.setBar(null);
      model.dispose();
      // The footer stops offering the reader's keys once it is gone.
      notifyAvailability();
    };
  }, [model]);

  // Notify the footer when a mouse selection in this reader starts or clears.
  const canMouseComment = props.onComment !== undefined;
  useEffect(() => {
    if (!canMouseComment) return undefined;
    let had = false;
    const check = () => {
      const lines = mouseSelectedLines(renderer, model);
      const now = lines.length > 0 && model.anchorsFromMouseSelection(lines).length > 0;
      if (now === had) return;
      had = now;
      notifyAvailability();
    };
    renderer.on(CliRenderEvents.SELECTION, check);
    renderer.on(CliRenderEvents.FRAME, check);
    return () => {
      renderer.off(CliRenderEvents.SELECTION, check);
      renderer.off(CliRenderEvents.FRAME, check);
    };
  }, [renderer, model, canMouseComment]);

  const rows = useMemo<RowsControl>(
    () => ({ move: (to) => model.move(to), open() {}, close() {} }),
    [model],
  );
  const reader = useMemo<ReaderControl>(
    () => ({
      walk: (step) => model.walk(step),
      canWalk: (step) => model.canWalk(step),
      act: (action) => model.act(action),
      canAct: (action) => model.canAct(action),
      canSelect: () => model.canSelect(),
      enterSelect: () => {
        const entered = model.enterSelect();
        if (entered) renderer.clearSelection();
        return entered;
      },
      canComment: (r) => {
        if (!model.hasCommentHandler()) return false;
        if (model.inSelectMode()) return true;
        return model.anchorsFromMouseSelection(mouseSelectedLines(r, model)).length > 0;
      },
      comment: (r) => {
        if (!model.hasCommentHandler()) return false;
        if (model.inSelectMode()) return model.commentFromSelect();
        const anchors = model.anchorsFromMouseSelection(mouseSelectedLines(r, model));
        if (anchors.length === 0) return false;
        r.clearSelection();
        notifyAvailability();
        latest.current.onComment?.(anchors);
        return true;
      },
      inSelectMode: () => model.inSelectMode(),
      moveCaret: (direction, extend) => model.moveCaret(direction, extend),
      exitSelect: () => model.exitSelect(),
    }),
    [model, renderer, latest],
  );
  useLayoutEffect(() => {
    const box = target.current;
    if (box === null) return undefined;
    const untieRows = registerRows(box, rows);
    const untieReader = READERS.register(box, reader);
    return () => {
      untieRows();
      untieReader();
    };
  }, [rows, reader]);

  const inSelect = useMemo<ReactiveMatcher>(
    () => ({
      get: () => model.inSelectMode(),
      subscribe: (onChange) => model.subscribeSelectMode(onChange),
    }),
    [model],
  );
  const notInSelect = useMemo<ReactiveMatcher>(
    () => ({
      get: () => !model.inSelectMode(),
      subscribe: (onChange) => model.subscribeSelectMode(onChange),
    }),
    [model],
  );
  const rowsActive = useMemo(() => combineMatchers(notInSelect, active), [notInSelect, active]);
  const selectActive = useMemo(() => combineMatchers(inSelect, active), [inSelect, active]);
  const layer = { target, ...(active === undefined ? {} : { active }) };
  useCommandLayer(ROWS_LAYER, { target, active: rowsActive });
  useCommandLayer(READER_LAYER, layer);
  useCommandLayer(READER_SELECT_LAYER, { target, active: selectActive });

  const onSize = useCallback(
    function (this: BoxRenderable) {
      model.setHeight(this.height);
    },
    [model],
  );
  const onWheel = useCallback(
    (event: MouseEvent) => {
      const lines = wheelRows(event);
      if (lines !== 0) model.scrollBy(lines);
    },
    [model],
  );
  const onMouseDown = useCallback(
    (event: MouseEvent) => {
      latest.current.onFocusRequest?.();
      model.exitSelect();
      const box = viewport.current;
      if (box === null) {
        pointerDown.current = null;
        return;
      }
      const row = event.y - box.y;
      const column = event.x - box.x;
      // The line above the page, the borders and the scrollbar hold no stop or highlight.
      if (row < 0 || row >= box.height || column < 0 || column >= box.width) {
        pointerDown.current = null;
        return;
      }
      const hitStop = model.click(row, column);
      pointerDown.current = {
        x: event.x,
        y: event.y,
        row,
        column,
        hitStop,
        dragged: false,
      };
    },
    [model, latest],
  );
  const onMouseDrag = useCallback(() => {
    if (pointerDown.current !== null) pointerDown.current.dragged = true;
  }, []);
  const onMouseUp = useCallback(
    (event: MouseEvent) => {
      const down = pointerDown.current;
      pointerDown.current = null;
      if (down === null || down.hitStop || down.dragged) return;
      if (event.x !== down.x || event.y !== down.y) return;
      if ((renderer.getSelection()?.getSelectedText() ?? "") !== "") return;
      model.activateThreadAt(down.row, down.column);
    },
    [model, renderer],
  );
  const onBarChange = useCallback((position: number) => model.scrollTo(position), [model]);
  const track = useMemo(
    () => ({ backgroundColor: colours.surface, foregroundColor: colours.mutedText }),
    [colours],
  );

  const slots = [];
  for (let slot = 0; slot < screenHeight; slot++) {
    slots.push(<kit-page-line key={slot} model={model} slot={slot} height={1} flexShrink={0} />);
  }
  const problems = count > 0 ? problemText(count, icons.warning) : "";
  const borderHeading = props.borderTitle
    ? count > 0
      ? `${title}  ${problems}`
      : title
    : undefined;

  return (
    <kit-box
      ref={target}
      focusable
      focused={focused}
      border
      {...(borderHeading === undefined
        ? {}
        : {
            fittedTitle: borderHeading,
            titleColor: focused ? colours.focus : colours.accent,
          })}
      borderColor={focused ? colours.focus : colours.border}
      focusedBorderColor={colours.focus}
      flexDirection="column"
      flexGrow={1}
      flexBasis={0}
      {...(props.minHeight === undefined ? {} : { minHeight: props.minHeight })}
      onMouseDown={onMouseDown}
      onMouseDrag={onMouseDrag}
      onMouseUp={onMouseUp}
      onMouseScroll={onWheel}
    >
      {props.borderTitle !== true && (
        <box flexDirection="row" height={1} flexShrink={0} gap={2}>
          <Line grow bold fg={focused ? colours.focus : colours.accent}>
            {title}
          </Line>
          {count > 0 && (
            <Line width={Bun.stringWidth(problems)} shrink fg={colours.warning}>
              {problems}
            </Line>
          )}
        </box>
      )}
      <box flexDirection="row" flexGrow={1} flexBasis={0}>
        <box
          ref={viewport}
          flexDirection="column"
          flexGrow={1}
          flexBasis={0}
          minWidth={0}
          overflow="hidden"
          onSizeChange={onSize}
        >
          {slots}
        </box>
        {/* The bar hides while the page fits; its column stays, so the page keeps its width. */}
        <box width={1} flexShrink={0}>
          <kit-scroll-bar
            ref={bar}
            orientation="vertical"
            width={1}
            flexGrow={1}
            showArrows={false}
            trackOptions={track}
            onChange={onBarChange}
          />
        </box>
      </box>
    </kit-box>
  );
}
