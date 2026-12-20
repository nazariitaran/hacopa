import type { BoxRenderable, MouseEvent, ScrollBarRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { useAvailabilityReport } from "../commands/availability.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours, useIcons } from "../theme.tsx";
import { ChangedMark } from "./changed-mark.tsx";
import { ROWS_LAYER, type RowMove, type RowsControl, registerRows } from "./commands.ts";
import { lineWidth } from "./cut.ts";
import { given } from "./given.ts";
import type { KitBoxRenderable } from "./renderables.ts";
import { useScreenSize } from "./screen-size.ts";
import { sizeScrollBar } from "./scroll-bar.ts";
import { Line } from "./text.tsx";

export type RowKey = string | number;

/** What the props of every row widget share. */
export interface RowsProps {
  /** The widget's keys work only while it has focus; the caller moves focus. */
  readonly focused?: boolean;
  /** Draws the cursor as with focus while focus is elsewhere, as in a palette whose field moves it. */
  readonly drawFocused?: boolean;
  /** A click anywhere in the widget asks the caller for focus. */
  readonly onFocusRequest?: () => void;
  /** Drawn in the border, shortened to fit; with no title the widget has no border. */
  readonly title?: string;
  /** Shown when there are no rows. */
  readonly empty?: string;
  /** False while the widget's screen is not on top. */
  readonly active?: ReactiveMatcher;
}

export const DEFAULT_EMPTY = "Nothing to show";
/** The cells before a row's text, where the cursor mark goes. */
export const MARK_WIDTH = 2;

/** The cursor's index for a key; a key that is gone keeps the place the cursor had, null has none. */
export function useCursorIndex(
  keys: (index: number) => RowKey,
  count: number,
  cursor: RowKey | undefined | null,
): number {
  const last = useRef(0);
  let index = -1;
  if (cursor !== undefined && cursor !== null) {
    for (let i = 0; i < count; i++) {
      if (keys(i) === cursor) {
        index = i;
        break;
      }
    }
  }
  if (index < 0 && cursor !== null) index = Math.min(last.current, count - 1);
  useLayoutEffect(() => {
    last.current = Math.max(0, index);
  });
  return index;
}

export function nextIndex(current: number, to: RowMove, count: number, page: number): number {
  const last = count - 1;
  switch (to) {
    case "up":
      return Math.max(0, current - 1);
    case "down":
      return Math.min(last, current + 1);
    case "page-up":
      return Math.max(0, current - page);
    case "page-down":
      return Math.min(last, current + page);
    case "first":
      return 0;
    case "last":
      return last;
  }
}

/** The first row of the rows that fit whole in `height` lines and end with `last`. */
function topEndingAt(last: number, height: number, lineCount: (index: number) => number): number {
  if (last <= 0) return 0;
  let used = lineCount(last);
  let first = last;
  while (first > 0) {
    const above = lineCount(first - 1);
    if (used + above > height) break;
    used += above;
    first--;
  }
  return first;
}

/** True when row `cursor` fits whole inside `height` lines starting from `top`. */
function isRowShown(
  top: number,
  cursor: number,
  height: number,
  lineCount: ((index: number) => number) | undefined,
): boolean {
  if (cursor < top) return false;
  if (lineCount === undefined) return cursor < top + height;
  let used = 0;
  for (let i = top; i <= cursor; i++) {
    used += lineCount(i);
    if (used > height) return false;
  }
  return true;
}

/** The first row shown, moved as little as it takes to show the cursor whole. */
function reveal(
  top: number,
  cursor: number,
  height: number | undefined,
  lineCount?: (index: number) => number,
): number {
  if (cursor < 0) return top;
  if (cursor < top) return cursor;
  if (height === undefined) return top;
  if (lineCount === undefined) {
    return cursor >= top + height ? cursor - height + 1 : top;
  }
  let used = 0;
  for (let i = top; i <= cursor; i++) {
    used += lineCount(i);
    if (used > height) return topEndingAt(cursor, height, lineCount);
  }
  return top;
}

function clampTop(
  top: number,
  count: number,
  height: number | undefined,
  lineCount?: (index: number) => number,
): number {
  if (count <= 0 || top <= 0) return 0;
  if (height === undefined) return Math.min(top, count - 1);
  if (lineCount === undefined) return Math.max(0, Math.min(top, count - height));
  return Math.min(top, topEndingAt(count - 1, height, lineCount));
}

/** Scrollbar size in row steps so the thumb spans `[0, maxTop]` for both fixed and variable rows. */
function scrollSizeFor(
  count: number,
  height: number | undefined,
  lineCount?: (index: number) => number,
): number {
  if (lineCount === undefined || height === undefined || count === 0) return count;
  const maxTop = topEndingAt(count - 1, height, lineCount);
  return maxTop === 0 ? Math.min(count, height) : maxTop + height;
}

/** Moves `current` by one viewport's worth of lines when rows differ in height. */
function pageMove(
  current: number,
  direction: "page-up" | "page-down",
  count: number,
  height: number,
  lineCount: (index: number) => number,
): number {
  if (direction === "page-down") {
    let used = 0;
    let next = current;
    while (next < count - 1) {
      used += lineCount(next);
      next++;
      if (used >= height) break;
    }
    return next;
  }
  let used = 0;
  let next = current;
  while (next > 0) {
    next--;
    used += lineCount(next);
    if (used >= height) break;
  }
  return next;
}

/** The rows a wheel event scrolls, up negative. */
export function wheelRows(event: MouseEvent): number {
  const scroll = event.scroll;
  if (scroll === undefined) return 0;
  const rows = Math.max(1, Math.round(scroll.delta));
  if (scroll.direction === "up") return -rows;
  if (scroll.direction === "down") return rows;
  return 0;
}

/** A vertical scrollbar on OpenTUI's, which keeps the `onChange` it was created with. */
export function ScrollBar(props: {
  readonly bar: RefObject<ScrollBarRenderable | null>;
  readonly size: number;
  /** What shows of `size`; without it, the view the caller last gave the bar itself. */
  readonly view?: number;
  readonly position: number;
  readonly onScroll: (position: number) => void;
  /** True while the caller is syncing scrollbar geometry so programmatic updates do not echo. */
  readonly syncing?: RefObject<boolean>;
}) {
  const { bar, size, view, position, onScroll, syncing } = props;
  const colours = useColours();
  const latest = useRef(onScroll);
  const ownSyncing = useRef(false);
  const guard = syncing ?? ownSyncing;
  useLayoutEffect(() => {
    latest.current = onScroll;
  });
  const onChange = useCallback(
    (value: number) => {
      if (!guard.current) latest.current(value);
    },
    [guard],
  );
  useLayoutEffect(() => {
    if (bar.current === null) return;
    guard.current = true;
    try {
      sizeScrollBar(bar.current, size, view ?? bar.current.viewportSize);
      bar.current.scrollPosition = position;
    } finally {
      guard.current = false;
    }
  });
  const track = useMemo(
    () => ({ backgroundColor: colours.surface, foregroundColor: colours.mutedText }),
    [colours],
  );
  return (
    <kit-scroll-bar
      ref={bar}
      orientation="vertical"
      width={1}
      flexShrink={0}
      showArrows={false}
      trackOptions={track}
      onChange={onChange}
    />
  );
}

export interface RowsViewProps extends RowsProps {
  readonly count: number;
  readonly cursor: number;
  readonly onCursor: (index: number) => void;
  /** A move past the first or the last row keeps its key instead of passing it on. */
  readonly keepsEdges?: boolean;
  /** False when there was nothing to open, so the key goes on. */
  readonly onOpen?: (index: number) => boolean;
  /** False when there was nothing to close, so the key goes on. */
  readonly onClose?: (index: number) => boolean;
  /** A click on a row, after it has moved the cursor there. */
  readonly onRowClick?: (index: number) => void;
  /** A row above the rows, such as a table's header. */
  readonly header?: ReactNode;
  /** One row, drawn only while it is on screen; `width` is the cells after the cursor mark. */
  readonly renderRow: (index: number, selected: boolean, width: number) => ReactNode;
  readonly rowKey: (index: number) => RowKey;
  /** Lines a row takes at `width` cells (after the cursor mark); 1 when omitted. */
  readonly rowHeight?: (index: number, width: number) => number;
  /** Expected outer width before first layout, so variable-height rows wrap on frame 1. */
  readonly widthHint?: number;
  /** True for a row changed by the last manual refresh; draws the one-cell mark in the margin. */
  readonly isChanged?: (index: number) => boolean;
  /** The focus target, for a widget that adds a layer of its own. */
  readonly target?: RefObject<KitBoxRenderable | null>;
  /** The cells before the empty text, so it starts where a row's text does; the mark's unless given. */
  readonly emptyInset?: number;
  /**
   * A row's whole text and the cells before it in the row, when the row's `width` cuts it; the
   * mouse over that row shows it in full, over what lies to the right.
   */
  readonly fullText?: (index: number, width: number) => FullText | undefined;
  readonly children?: ReactNode;
}

export interface FullText {
  readonly text: string;
  /** The cells of the row before the text, after the cursor mark. */
  readonly left: number;
}

/** The row under the mouse, where its full text goes inside the widget's box, and the top it was on. */
interface Hover {
  readonly index: number;
  readonly key: RowKey;
  readonly top: number;
  readonly rowWidth: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly text: string;
}

/**
 * The frame of a list, a tree or a table: focus, the border and title, the header, the rows on
 * screen, the scrollbar, the keys and the mouse.
 */
export function RowsView(props: RowsViewProps) {
  const {
    count,
    cursor,
    header,
    renderRow,
    rowKey,
    rowHeight,
    widthHint,
    focused = false,
    title,
    active,
  } = props;
  const lit = focused || props.drawFocused === true;
  const colours = useColours();
  const icons = useIcons();
  const ownTarget = useRef<KitBoxRenderable | null>(null);
  const target = props.target ?? ownTarget;
  const viewport = useRef<BoxRenderable | null>(null);
  const bar = useRef<ScrollBarRenderable | null>(null);
  const syncingBar = useRef(false);
  const [, relayout] = useReducer((n: number) => n + 1, 0);
  // Rows past the viewport are clipped, so a screen's height of rows is enough before it is measured.
  const { width: screenWidth, height: screenHeight } = useScreenSize();

  const measured = useCallback((): number | undefined => {
    const height = viewport.current?.height ?? 0;
    return height > 0 ? height : undefined;
  }, []);

  // Borders (2 when titled) plus marginRight (1) and the scrollbar (1).
  const chromeWidth = (title === undefined ? 0 : 2) + 2;
  const measuredWidth = viewport.current?.width ?? 0;
  const viewportWidth =
    measuredWidth > 0
      ? measuredWidth
      : widthHint !== undefined
        ? Math.max(0, widthHint - chromeWidth)
        : 0;
  const rowWidth = Math.max(0, viewportWidth - MARK_WIDTH);
  const lineCount =
    rowHeight !== undefined && rowWidth > 0
      ? (index: number) => Math.max(1, rowHeight(index, rowWidth))
      : undefined;

  // The stored first row is kept clamped, so rows that come back after a filter do not scroll it.
  // A cursor change while hidden (height unknown) stays pending until the viewport lays out again.
  const cursorKey = cursor >= 0 && cursor < count ? rowKey(cursor) : undefined;
  const [view, setView] = useState<{
    readonly top: number;
    readonly cursor: number;
    readonly key: RowKey | undefined;
    readonly reveal: boolean;
  }>({ top: 0, cursor, key: cursorKey, reveal: false });
  const height = measured();
  const moved = view.cursor !== cursor || view.key !== cursorKey;
  const needReveal = moved || view.reveal;
  const revealedTop =
    needReveal && height !== undefined ? reveal(view.top, cursor, height, lineCount) : view.top;
  const top = clampTop(revealedTop, count, height, lineCount);
  const stillPending = needReveal && height === undefined;
  if (moved || top !== view.top || stillPending !== view.reveal) {
    setView({ top, cursor, key: cursorKey, reveal: stillPending });
  }

  const latest = useRef(props);
  const shownTop = useRef(top);
  const pendingReveal = useRef(stillPending);
  const renderedViewportWidth = useRef(viewportWidth);
  useLayoutEffect(() => {
    latest.current = props;
    shownTop.current = top;
    pendingReveal.current = stillPending;
    renderedViewportWidth.current = viewportWidth;
  });

  const lineCountForWidth = useCallback(
    (vpWidth: number): ((index: number) => number) | undefined => {
      const measure = latest.current.rowHeight;
      const contentWidth = vpWidth - MARK_WIDTH;
      if (measure === undefined || contentWidth <= 0) return undefined;
      return (index: number) => Math.max(1, measure(index, contentWidth));
    },
    [],
  );

  const control = useMemo<RowsControl>(() => {
    const at = () => latest.current;
    return {
      hasRows: () => at().count > 0,
      move(to) {
        const { count: rows, cursor: from, onCursor } = at();
        if (rows === 0) return false;
        // The cursor is the caller's: a move starts from the one it last drew.
        const page = Math.max(1, measured() ?? 1);
        const heights = lineCountForWidth(viewport.current?.width ?? renderedViewportWidth.current);
        const start = Math.max(0, from);
        const next =
          heights !== undefined && (to === "page-up" || to === "page-down")
            ? pageMove(start, to, rows, page, heights)
            : nextIndex(start, to, rows, page);
        if (next === from) return at().keepsEdges === true;
        onCursor(next);
        return true;
      },
      open() {
        const { cursor: index, onOpen } = at();
        return index >= 0 && onOpen !== undefined && onOpen(index);
      },
      close() {
        const { cursor: index, onClose } = at();
        return index >= 0 && onClose !== undefined && onClose(index);
      },
    };
  }, [measured, lineCountForWidth]);

  useLayoutEffect(() => {
    const box = target.current;
    return box === null ? undefined : registerRows(box, control);
  }, [target, control]);

  useCommandLayer(ROWS_LAYER, { target, ...(active === undefined ? {} : { active }) });
  useAvailabilityReport(count === 0);

  const [hover, setShownHover] = useState<Hover | null>(null);
  // After each frame the renderer looks again at what is under the mouse, so the same row comes
  // back often; setting it only when it differs keeps those from rendering.
  const hoverNow = useRef<Hover | null>(null);
  const setHover = useCallback((next: Hover | null) => {
    const was = hoverNow.current;
    const same =
      next === null || was === null
        ? next === was
        : was.index === next.index &&
          was.key === next.key &&
          was.top === next.top &&
          was.rowWidth === next.rowWidth &&
          was.x === next.x &&
          was.y === next.y &&
          was.width === next.width &&
          was.text === next.text;
    if (same) return;
    hoverNow.current = next;
    setShownHover(next);
  }, []);
  const onPointer = useCallback(
    (event: MouseEvent) => {
      const fullText = latest.current.fullText;
      const box = target.current;
      const rows = viewport.current;
      if (fullText === undefined || box === null || rows === null) return;
      const relY = event.y - rows.y;
      const width = rows.width - MARK_WIDTH;
      // An absolute child is positioned inside its parent's border, which a title turns on.
      const inset = latest.current.title === undefined ? 0 : 1;
      const originX = box.x + inset;
      const originY = box.y + inset;
      const shown = hoverNow.current;
      // Past the rows (on the scrollbar, say) only the full text already shown keeps itself.
      const overRows = event.x >= rows.x && event.x < rows.x + rows.width;
      const overShown =
        shown !== null &&
        event.y === originY + shown.y &&
        event.x >= originX + shown.x &&
        event.x < originX + shown.x + shown.width;
      let index = -1;
      let rowStartY = 0;
      if (relY >= 0 && relY < rows.height && width > 0 && (overRows || overShown)) {
        const heights = lineCountForWidth(rows.width);
        if (heights === undefined) {
          index = shownTop.current + relY;
          rowStartY = relY;
        } else {
          let yOffset = 0;
          let i = shownTop.current;
          while (i < latest.current.count && yOffset < rows.height) {
            const h = heights(i);
            if (relY < yOffset + h) {
              index = i;
              rowStartY = yOffset;
              break;
            }
            yOffset += h;
            i++;
          }
        }
      }
      const full = index < 0 || index >= latest.current.count ? undefined : fullText(index, width);
      if (full === undefined) {
        setHover(null);
        return;
      }
      // It starts where the row's text does, moved left as far as it takes to fit on screen.
      const needed = lineWidth(full.text) + 1;
      const x = Math.max(0, Math.min(rows.x + MARK_WIDTH + full.left, screenWidth - needed));
      setHover({
        index,
        key: latest.current.rowKey(index),
        top: shownTop.current,
        rowWidth: width,
        x: x - originX,
        y: rows.y + rowStartY - originY,
        width: Math.max(1, Math.min(needed, screenWidth - x)),
        text: full.text,
      });
    },
    [target, screenWidth, setHover, lineCountForWidth],
  );
  const onPointerOut = useCallback(
    (event: MouseEvent) => {
      const box = target.current;
      // An out inside the box is the mouse moving from one of its parts to another.
      if (
        box !== null &&
        event.x >= box.x &&
        event.x < box.x + box.width &&
        event.y >= box.y &&
        event.y < box.y + box.height
      ) {
        return;
      }
      setHover(null);
    },
    [target, setHover],
  );

  const scrollTo = useCallback(
    (next: number) => {
      const { count: rows } = latest.current;
      pendingReveal.current = false;
      const heights = lineCountForWidth(viewport.current?.width ?? renderedViewportWidth.current);
      const clamped = clampTop(Math.round(next), rows, measured(), heights);
      // Wheel events that arrive in one write run before the next render; each builds on this one.
      shownTop.current = clamped;
      setView((current) => {
        return clamped === current.top && !current.reveal
          ? current
          : { ...current, top: clamped, reveal: false };
      });
    },
    [measured, lineCountForWidth],
  );

  const onWheel = useCallback(
    (event: MouseEvent) => {
      const rows = wheelRows(event);
      if (rows !== 0) scrollTo(shownTop.current + rows);
    },
    [scrollTo],
  );

  const onRowDown = useCallback((index: number) => {
    latest.current.onCursor(index);
    latest.current.onRowClick?.(index);
  }, []);

  // A new height or width can hide a cursor that was in view, as on the first layout of a widget
  // opened on a far row, or leave blank rows below the last one once the viewport grows.
  const laidOut = useRef<{ readonly height: number; readonly width: number } | undefined>(
    undefined,
  );
  const onSize = useCallback(
    function (this: BoxRenderable) {
      const nextHeight = this.height;
      const nextWidth = this.width;
      const { cursor: at, count: rows, rowHeight: measure } = latest.current;
      const nextHeights = lineCountForWidth(nextWidth);
      if (bar.current !== null) {
        syncingBar.current = true;
        try {
          sizeScrollBar(
            bar.current,
            nextHeight > 0 ? scrollSizeFor(rows, nextHeight, nextHeights) : bar.current.scrollSize,
            nextHeight,
          );
        } finally {
          syncingBar.current = false;
        }
      }
      if (nextHeight <= 0) return;
      const before = laidOut.current;
      laidOut.current = { height: nextHeight, width: nextWidth };
      const shown = shownTop.current;
      const pending = pendingReveal.current;
      pendingReveal.current = false;
      const prevHeights = before === undefined ? undefined : lineCountForWidth(before.width);
      const wasShown =
        pending || before === undefined || isRowShown(shown, at, before.height, prevHeights);
      const next = clampTop(
        wasShown ? reveal(shown, at, nextHeight, nextHeights) : shown,
        rows,
        nextHeight,
        nextHeights,
      );
      if (next !== shown) {
        setView((current) => ({ ...current, top: next, cursor: at, reveal: false }));
      } else if (
        measure !== undefined &&
        nextWidth > 0 &&
        nextWidth !== renderedViewportWidth.current
      ) {
        relayout();
      }
    },
    [lineCountForWidth],
  );

  const shownHover =
    hover !== null &&
    hover.top === top &&
    hover.rowWidth === rowWidth &&
    hover.index < count &&
    rowKey(hover.index) === hover.key &&
    props.fullText !== undefined
      ? hover
      : null;

  const rows: ReactNode[] = [];
  let usedLines = 0;
  for (let index = top; index < count; index++) {
    if (rows.length > 0 && usedLines >= screenHeight) break;
    const h = lineCount === undefined ? 1 : lineCount(index);
    const selected = index === cursor;
    const changed = props.isChanged?.(index) === true;
    rows.push(
      <box
        key={rowKey(index)}
        flexDirection="row"
        height={h}
        flexShrink={0}
        {...given({
          backgroundColor: selected ? (lit ? colours.selection : colours.surface) : undefined,
        })}
        onMouseDown={() => onRowDown(index)}
      >
        {changed ? (
          <box flexDirection="row" width={MARK_WIDTH} height={1} flexShrink={0}>
            <Line width={1} fg={lit ? colours.focus : colours.mutedText}>
              {selected ? icons.cursor : ""}
            </Line>
            <ChangedMark />
          </box>
        ) : (
          <Line width={MARK_WIDTH} fg={lit ? colours.focus : colours.mutedText}>
            {selected ? icons.cursor : ""}
          </Line>
        )}
        {renderRow(index, selected, rowWidth)}
      </box>,
    );
    usedLines += h;
  }

  const scrollSize = scrollSizeFor(count, height, lineCount);

  return (
    <kit-box
      ref={target}
      focusable
      focused={focused}
      // OpenTUI draws a border once any border colour is given, so they come with a title only.
      {...(title === undefined
        ? { border: false }
        : {
            border: true,
            fittedTitle: title,
            borderColor: focused ? colours.focus : colours.border,
            focusedBorderColor: colours.focus,
            titleColor: focused ? colours.focus : colours.accent,
          })}
      flexDirection="row"
      flexGrow={1}
      flexBasis={0}
      onMouseDown={() => latest.current.onFocusRequest?.()}
      onMouseScroll={onWheel}
      {...(props.fullText === undefined
        ? {}
        : { onMouseOver: onPointer, onMouseMove: onPointer, onMouseOut: onPointerOut })}
    >
      {/* A cell between the rows and the scrollbar, as the reader has it. */}
      <box flexDirection="column" flexGrow={1} flexBasis={0} minWidth={0} marginRight={1}>
        {header}
        <box
          ref={viewport}
          flexDirection="column"
          flexGrow={1}
          flexBasis={0}
          overflow="hidden"
          onSizeChange={onSize}
        >
          {count === 0 ? (
            <box
              flexDirection="row"
              height={1}
              flexShrink={0}
              paddingLeft={props.emptyInset ?? MARK_WIDTH}
            >
              <Line grow fg={colours.mutedText}>
                {props.empty ?? DEFAULT_EMPTY}
              </Line>
            </box>
          ) : (
            rows
          )}
        </box>
      </box>
      <ScrollBar
        bar={bar}
        size={scrollSize}
        position={top}
        onScroll={scrollTo}
        syncing={syncingBar}
      />
      {shownHover === null ? null : (
        <box
          position="absolute"
          left={shownHover.x}
          top={shownHover.y}
          width={shownHover.width}
          height={1}
          zIndex={1}
          flexDirection="row"
          backgroundColor={shownHover.index === cursor && lit ? colours.selection : colours.surface}
          onMouseDown={() => onRowDown(shownHover.index)}
        >
          <Line grow>{shownHover.text}</Line>
        </box>
      )}
      {props.children}
    </kit-box>
  );
}
