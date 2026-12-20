import {
  type BoxRenderable,
  CliRenderEvents,
  type CliRenderer,
  type MouseEvent,
  type ScrollBarRenderable,
} from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useRenderer } from "@opentui/react";
import {
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { PageThread, PageThreadAnchor } from "../../../core/entities/comment.ts";
import { checkDiagram } from "../../../core/markdown/diagram/check.ts";
import { checkPage, type PageCheckProblem } from "../../../core/markdown/page-check.ts";
import { type ParsedPage, parsePage } from "../../../core/markdown/segments.ts";
import { notifyAvailability } from "../../commands/availability.ts";
import { useCommandLayer } from "../../commands/layers.tsx";
import { useColours, useIcons } from "../../theme.tsx";
import { ROWS_LAYER, type RowsControl, registerRows, type Step } from "../commands.ts";
import { type FocusProps, useLatest } from "../controls.ts";
import type { KitBoxRenderable } from "../renderables.ts";
import { wheelRows } from "../rows.tsx";
import { useScreenSize } from "../screen-size.ts";
import { SectionTitle } from "../section-title.tsx";
import { Line } from "../text.tsx";
import {
  FIND_TARGETS,
  type FindTargetControl,
  READER_FIND_CLOSE_LAYER,
  READER_FIND_OPEN_LAYER,
  READER_FINDS,
  READER_LAYER,
  READER_SELECT_LAYER,
  READERS,
  type ReaderControl,
  type ReaderFindControl,
} from "./commands.ts";
import { FindBar } from "./find-bar.tsx";
import { KitPageLineRenderable } from "./page-line.ts";
import {
  MAX_READER_WIDTH,
  type MouseSelectedLine,
  type ReaderInput,
  ReaderModel,
  type RevealThreadRequest,
} from "./reader-model.ts";
import type { BlockViews, MarkdownStops, ReaderData } from "./runs.ts";

export interface ReaderProps extends FocusProps {
  /** The page's name, drawn in the pane's border title. */
  readonly title: string;
  /** A border with the title in it, unless a rule: the title on a line of its own, no border. */
  readonly frame?: "border" | "rule";
  /** Minimum height of the reader box, in terminal rows. */
  readonly minHeight?: number;
  /**
   * Given, the reader takes the rows its page and frame need, at most this many, rather than the
   * room its parent leaves; a longer page scrolls.
   */
  readonly fitRows?: number;
  /** The page's source: null for an empty page, undefined while it has not been read. */
  readonly body: string | null | undefined;
  /** Shown for an empty page. */
  readonly empty?: string;
  /** Problems the page has, listed with their lines above the page; `checkPage()` unless given. */
  readonly problems?: (page: ParsedPage) => readonly PageCheckProblem[];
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
  /** Exposes find controls so an enclosing pane (such as the Docs tree) can open find here. */
  readonly findHandle?: Ref<FindTargetControl> | undefined;
}

export const EMPTY_PAGE = "This page is empty";

/** Most individual problem lines shown in the header before collapsing the rest. */
const MAX_SHOWN_PROBLEMS = 3;

const defaultProblems = (page: ParsedPage): readonly PageCheckProblem[] =>
  checkPage(page, undefined, checkDiagram);

function problemSummary(count: number, icon: string): string {
  return `${icon} ${count} ${count === 1 ? "problem" : "problems"}`;
}

function uniqueProblemLines(problems: readonly PageCheckProblem[]): string {
  const seen = new Set<number>();
  for (const problem of problems) seen.add(problem.line);
  return [...seen].sort((a, b) => a - b).join(", ");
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

/** Cells a wheel event scrolls a code block by for each step of the wheel. */
const WHEEL_COLUMNS = 4;

/** The cells a wheel event scrolls sideways, left negative; up is left when `shift` turns the wheel. */
function wheelColumns(event: MouseEvent): number {
  const scroll = event.scroll;
  if (scroll === undefined) return 0;
  const cells = Math.max(1, Math.round(scroll.delta)) * WHEEL_COLUMNS;
  return scroll.direction === "left" || scroll.direction === "up" ? -cells : cells;
}

interface PointerDown {
  readonly x: number;
  readonly y: number;
  readonly row: number;
  readonly column: number;
  /** The left button, the only one a click-only stop answers. */
  readonly left: boolean;
  /** The first line on screen, so a click whose page scrolled under it reaches no click-only stop. */
  readonly top: number;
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
  const renderer = useRenderer();
  const { height: screenHeight } = useScreenSize();
  const target = useRef<KitBoxRenderable | null>(null);
  const viewport = useRef<BoxRenderable | null>(null);
  const bar = useRef<ScrollBarRenderable | null>(null);
  const pointerDown = useRef<PointerDown | null>(null);
  const boxHeightRef = useRef<number | undefined>(undefined);
  const [boxHeight, setBoxHeight] = useState<number | undefined>(undefined);
  const contentSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const [findSize, setFindSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [findFocused, setShownFindFocused] = useState(false);
  const findFocusedRef = useRef(false);
  const setFindFocused = useCallback((next: boolean) => {
    if (findFocusedRef.current === next) return;
    findFocusedRef.current = next;
    setShownFindFocused(next);
  }, []);
  const problemCountRef = useRef(0);
  const latest = useLatest(props);

  const page = useMemo(() => parsePage(body ?? ""), [body]);
  const findProblems = props.problems ?? defaultProblems;
  const problemList = useMemo(() => {
    const found = findProblems(page);
    return found.length <= 1 ? found : [...found].sort((a, b) => a.line - b.line);
  }, [findProblems, page]);
  const problemCount = problemList.length;
  problemCountRef.current = problemCount;
  useLayoutEffect(() => {
    const measured = boxHeightRef.current;
    if (problemCount > 1 && measured !== undefined && measured !== boxHeight) {
      setBoxHeight(measured);
    }
  }, [problemCount, boxHeight]);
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
    screenRows: screenHeight,
    problems: problemList,
    focused,
    entry: props.entry,
    reading: body === undefined,
    threads: props.threads,
    activeThreadId: props.activeThreadId,
    revealThreadId: props.revealThreadId,
    onActivateThread: props.onActivateThread,
    onComment: props.onComment,
    onNotice: props.onNotice,
  };
  const [pageRows, setPageRows] = useState<number | undefined>(undefined);
  const [model] = useState(
    () =>
      new ReaderModel(
        input,
        () => {
          target.current?.requestRender();
          // The page's rows change with its width, which only the model's slots know.
          if (latest.current.fitRows === undefined) return;
          const lines = model.layout()?.lines.length;
          if (lines !== undefined) setPageRows((was) => (was === lines ? was : lines));
        },
        notifyAvailability,
      ),
  );
  useLayoutEffect(() => {
    model.update(input);
  });
  const subscribeFind = useCallback(
    (onChange: () => void) => model.subscribeFind(onChange),
    [model],
  );
  const getFindSnapshot = useCallback(() => model.findSnapshot(), [model]);
  const find = useSyncExternalStore(subscribeFind, getFindSnapshot, getFindSnapshot);

  // If find closes externally (e.g. body became empty on refresh), drop find input focus.
  useLayoutEffect(() => {
    if (!find.open && findFocusedRef.current) setFindFocused(false);
  }, [find.open, setFindFocused]);

  // If focus moved to a sibling pane (while this screen is still on top), keep the find bar
  // visible but drop its input focus so returning to the reader focuses the document.
  useLayoutEffect(() => {
    const onTop = active === undefined || active.get();
    if (!focused && onTop && findFocusedRef.current) setFindFocused(false);
  }, [focused, active, setFindFocused]);

  useLayoutEffect(() => {
    model.setBar(bar.current);
    return () => {
      model.setBar(null);
      // The footer stops offering the reader's keys once it is gone.
      notifyAvailability();
    };
  }, [model]);

  // Notify the footer when a mouse selection in this reader starts or clears.
  // A covered reader does not listen: its keys are off, and it checks again once it is active.
  const canMouseComment = props.onComment !== undefined;
  useEffect(() => {
    if (!canMouseComment) return undefined;
    let had = false;
    let listening = false;
    const check = () => {
      if (!had && renderer.getSelection() === null) return;
      const lines = mouseSelectedLines(renderer, model);
      const now = lines.length > 0 && model.anchorsFromMouseSelection(lines).length > 0;
      if (now === had) return;
      had = now;
      notifyAvailability();
    };
    const listen = () => {
      const on = active === undefined || active.get();
      if (on === listening) return;
      listening = on;
      if (on) {
        renderer.on(CliRenderEvents.SELECTION, check);
        renderer.on(CliRenderEvents.FRAME, check);
        check();
      } else {
        renderer.off(CliRenderEvents.SELECTION, check);
        renderer.off(CliRenderEvents.FRAME, check);
      }
    };
    listen();
    const unsubscribe = active?.subscribe(listen);
    return () => {
      unsubscribe?.();
      renderer.off(CliRenderEvents.SELECTION, check);
      renderer.off(CliRenderEvents.FRAME, check);
    };
  }, [renderer, model, canMouseComment, active]);

  const rows = useMemo<RowsControl>(
    () => ({ move: (to) => model.move(to), open: () => false, close: () => false }),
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
  const findTarget = useMemo<FindTargetControl>(
    () => ({
      canFind: () => model.canFind(),
      openFind: () => {
        if (!model.openFind()) return false;
        const size = contentSizeRef.current;
        setFindSize((was) =>
          was.width === size.width && was.height === size.height ? was : { ...size },
        );
        setFindFocused(true);
        notifyAvailability();
        return true;
      },
    }),
    [model, setFindFocused],
  );
  const readerFind = useMemo<ReaderFindControl>(
    () => ({
      isFindOpen: () => model.isFindOpen(),
      hasMatches: () => model.findSnapshot().count > 0,
      stepFind: (step) => model.stepFind(step),
      closeFind: () => {
        if (!model.isFindOpen()) return false;
        // Blur before unmount so an unmounted `<input>` never leaves `currentFocusedEditor` set.
        if (findFocusedRef.current) renderer.currentFocusedEditor?.blur();
        setFindFocused(false);
        const closed = model.closeFind();
        notifyAvailability();
        return closed;
      },
    }),
    [model, renderer, setFindFocused],
  );
  useImperativeHandle(props.findHandle, () => findTarget, [findTarget]);
  useLayoutEffect(() => {
    const box = target.current;
    if (box === null) return undefined;
    const untieRows = registerRows(box, rows);
    const untieReader = READERS.register(box, reader);
    const untieFindTarget = FIND_TARGETS.register(box, findTarget);
    const untieReaderFind = READER_FINDS.register(box, readerFind);
    return () => {
      untieRows();
      untieReader();
      untieFindTarget();
      untieReaderFind();
    };
  }, [rows, reader, findTarget, readerFind]);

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
  const findCloseActive = useMemo<ReactiveMatcher>(
    () => ({
      get: () => model.isFindOpen() && !model.inSelectMode(),
      subscribe(onChange) {
        const offFind = model.subscribeFind(onChange);
        const offSelect = model.subscribeSelectMode(onChange);
        return () => {
          offFind();
          offSelect();
        };
      },
    }),
    [model],
  );
  const rowsActive = useMemo(() => combineMatchers(notInSelect, active), [notInSelect, active]);
  const selectActive = useMemo(() => combineMatchers(inSelect, active), [inSelect, active]);
  const closeActive = useMemo(
    () => combineMatchers(findCloseActive, active),
    [findCloseActive, active],
  );
  const layer = { target, ...(active === undefined ? {} : { active }) };
  useCommandLayer(ROWS_LAYER, { target, active: rowsActive });
  useCommandLayer(READER_LAYER, layer);
  useCommandLayer(READER_FIND_OPEN_LAYER, layer);
  // Direct focus (priority 30) when reader is focused so Escape beats `PAGE_THREADS_LAYER` (25);
  // `within: true` (priority 25) while the find `<input>` inside `<kit-box>` holds focus.
  useCommandLayer(READER_FIND_CLOSE_LAYER, { target, within: findFocused, active: closeActive });
  useCommandLayer(READER_SELECT_LAYER, { target, active: selectActive });

  const onBoxSize = useCallback(function (this: BoxRenderable) {
    if (this.height <= 0) return;
    boxHeightRef.current = this.height;
    if (problemCountRef.current <= 1) return;
    setBoxHeight((was) => (was === this.height ? was : this.height));
  }, []);
  const onContentSize = useCallback(
    function (this: BoxRenderable) {
      if (this.width <= 0 || this.height <= 0) return;
      const innerWidth = Math.max(1, this.width - 1 - (latest.current.frame === "rule" ? 0 : 1));
      const next = { width: innerWidth, height: this.height };
      contentSizeRef.current = next;
      model.setContentWidth(innerWidth);
      if (!model.isFindOpen()) return;
      setFindSize((was) => (was.width === next.width && was.height === next.height ? was : next));
    },
    [model, latest],
  );
  const onSize = useCallback(
    function (this: BoxRenderable) {
      model.setHeight(this.height);
    },
    [model],
  );
  const onWheel = useCallback(
    (event: MouseEvent) => {
      const direction = event.scroll?.direction;
      const sideways = direction === "left" || direction === "right";
      if (sideways || event.modifiers.shift) {
        const box = viewport.current;
        const cells = wheelColumns(event);
        if (box !== null && model.scrollCodeAt(event.y - box.y, event.x - box.x, cells)) return;
      }
      const lines = wheelRows(event);
      if (lines !== 0) model.scrollBy(lines);
    },
    [model],
  );
  const onMouseDown = useCallback(
    (event: MouseEvent) => {
      // Clicking the document keeps an open find bar visible while returning focus to the reader.
      if (findFocusedRef.current) {
        renderer.currentFocusedEditor?.blur();
        setFindFocused(false);
        notifyAvailability();
      }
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
        left: event.button === 0,
        top: model.firstLine(),
        hitStop,
        dragged: false,
      };
    },
    [model, latest, renderer, setFindFocused],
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
      const leftInPlace = down.left && model.firstLine() === down.top;
      if (leftInPlace && model.release(down.row, down.column)) return;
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
  const ruled = props.frame === "rule";
  const fitRows = props.fitRows;
  const frameRows = ruled ? 1 : 2;
  const shownProblems = (() => {
    const seen = new Map<string, number>();
    return problemList.slice(0, MAX_SHOWN_PROBLEMS).map((problem) => {
      const base = `${problem.line}:${problem.rule}:${problem.message}`;
      const count = (seen.get(base) ?? 0) + 1;
      seen.set(base, count);
      return { problem, key: `${base}#${count}` };
    });
  })();
  const extraProblems = Math.max(0, problemCount - shownProblems.length);
  const listedRows = 1 + shownProblems.length + (extraProblems > 0 ? 1 : 0);
  // A fitted reader knows the height it takes before drawing it; the measured one would come a frame late.
  const heightForList =
    fitRows === undefined || pageRows === undefined
      ? boxHeight
      : Math.min(fitRows, Math.max(1, pageRows) + frameRows + listedRows);
  const compactProblems = heightForList !== undefined && heightForList < 8;
  const problemRows =
    problemCount === 0 ? 0 : problemCount === 1 || compactProblems ? 1 : listedRows;
  const sized =
    fitRows === undefined
      ? { flexGrow: 1, flexBasis: 0 }
      : pageRows === undefined
        ? // Laid out for its width only, out of the flow and unpainted, so no frame shows the
          // reader at a height it is not going to keep.
          { position: "absolute" as const, width: "100%" as const, height: fitRows, opacity: 0 }
        : {
            height: Math.max(
              1,
              // A blank page lays out no line, and the box would close on its border.
              Math.min(fitRows, Math.max(1, pageRows) + frameRows + problemRows),
            ),
            flexShrink: 0,
          };

  const findInputFocused = focused && find.open && findFocused;

  return (
    <kit-box
      ref={target}
      focusable
      focused={focused && !findInputFocused}
      {...(ruled
        ? {}
        : {
            border: true,
            fittedTitle: title,
            titleColor: focused ? colours.focus : colours.accent,
            borderColor: focused ? colours.focus : colours.border,
            focusedBorderColor: colours.focus,
          })}
      flexDirection="column"
      {...sized}
      {...(props.minHeight === undefined ? {} : { minHeight: props.minHeight })}
      onSizeChange={onBoxSize}
      onMouseDown={onMouseDown}
      onMouseDrag={onMouseDrag}
      onMouseUp={onMouseUp}
      onMouseScroll={onWheel}
    >
      {ruled ? <SectionTitle title={title} focused={focused} /> : null}
      {problemCount > 0 && (
        <box flexDirection="column" flexShrink={0} paddingLeft={1} paddingRight={1}>
          {problemCount === 1 ? (
            <Line fg={colours.warning}>
              {`${problemSummary(1, icons.warning)} · line ${problemList[0]?.line ?? 1}: ${problemList[0]?.message ?? ""}`}
            </Line>
          ) : compactProblems ? (
            <Line fg={colours.warning}>
              {`${problemSummary(problemCount, icons.warning)} (lines ${uniqueProblemLines(problemList)})`}
            </Line>
          ) : (
            <>
              <Line bold fg={colours.warning}>
                {problemSummary(problemCount, icons.warning)}
              </Line>
              {shownProblems.map(({ problem, key }) => (
                <Line
                  key={key}
                  fg={colours.warning}
                >{`  line ${problem.line}: ${problem.message}`}</Line>
              ))}
              {extraProblems > 0 && (
                <Line fg={colours.mutedText}>{`  and ${extraProblems} more`}</Line>
              )}
            </>
          )}
        </box>
      )}
      <box
        position="relative"
        flexDirection="row"
        flexGrow={1}
        flexBasis={0}
        paddingLeft={ruled ? 0 : 1}
        onSizeChange={onContentSize}
      >
        {/* Past the widest line the page is centred, so a wide reader leaves no empty strip on one side. */}
        <box
          flexDirection="column"
          alignItems="center"
          flexGrow={1}
          flexBasis={0}
          minWidth={0}
          marginRight={1}
        >
          <box
            ref={viewport}
            flexDirection="column"
            width="100%"
            maxWidth={MAX_READER_WIDTH}
            flexGrow={1}
            flexBasis={0}
            overflow="hidden"
            onSizeChange={onSize}
          >
            {slots}
          </box>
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
        {find.open ? (
          <FindBar
            query={find.query}
            count={find.count}
            activeIndex={find.active}
            focused={findInputFocused}
            viewportHeight={findSize.height}
            viewportWidth={findSize.width}
            dock={find.dock}
            active={active}
            onChange={(next) => model.setFindQuery(next)}
            onFocusRequest={() => {
              latest.current.onFocusRequest?.();
              setFindFocused(true);
              notifyAvailability();
            }}
          />
        ) : null}
      </box>
    </kit-box>
  );
}
