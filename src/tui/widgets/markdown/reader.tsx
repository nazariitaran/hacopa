import type { BoxRenderable, MouseEvent, ScrollBarRenderable } from "@opentui/core";
import { useTerminalDimensions } from "@opentui/react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type ParsedPage, parsePage } from "../../../core/markdown/segments.ts";
import { notifyAvailability } from "../../commands/availability.ts";
import { useCommandLayer } from "../../commands/layers.tsx";
import { useColours, useIcons } from "../../theme.tsx";
import { ROWS_LAYER, type RowsControl, registerRows, type Step } from "../commands.ts";
import { type FocusProps, useLatest } from "../controls.ts";
import type { KitBoxRenderable } from "../renderables.ts";
import { wheelRows } from "../rows.tsx";
import { Line } from "../text.tsx";
import { READER_LAYER, READERS, type ReaderControl } from "./commands.ts";
import { useHighlighter } from "./highlighter-context.tsx";
import "./page-line.ts";
import { type ReaderInput, ReaderModel } from "./reader-model.ts";
import type { BlockViews, MarkdownStops, ReaderData } from "./runs.ts";

export interface ReaderProps extends FocusProps {
  /** The page's name, on the line above it. */
  readonly title: string;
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
}

export const EMPTY_PAGE = "This page is empty";

const parserProblems = (page: ParsedPage): number => page.problems.length;

function problemText(count: number, icon: string): string {
  return `${icon} ${count} ${count === 1 ? "problem" : "problems"}`;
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
  const { height: screenHeight } = useTerminalDimensions();
  const target = useRef<KitBoxRenderable | null>(null);
  const viewport = useRef<BoxRenderable | null>(null);
  const bar = useRef<ScrollBarRenderable | null>(null);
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
    }),
    [model],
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
  const layer = { target, ...(active === undefined ? {} : { active }) };
  useCommandLayer(ROWS_LAYER, layer);
  useCommandLayer(READER_LAYER, layer);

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
      const box = viewport.current;
      if (box === null) return;
      const row = event.y - box.y;
      const column = event.x - box.x;
      // The line above the page, the borders and the scrollbar hold no stop.
      if (row < 0 || row >= box.height || column < 0 || column >= box.width) return;
      model.click(row, column);
    },
    [model, latest],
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

  return (
    <kit-box
      ref={target}
      focusable
      focused={focused}
      border
      borderColor={focused ? colours.focus : colours.border}
      focusedBorderColor={colours.focus}
      flexDirection="column"
      flexGrow={1}
      flexBasis={0}
      onMouseDown={onMouseDown}
      onMouseScroll={onWheel}
    >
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
