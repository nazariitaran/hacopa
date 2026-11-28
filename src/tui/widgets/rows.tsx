import type { BoxRenderable, MouseEvent, ScrollBarRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useMemo,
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

/** The cursor's index for a key; a key that is gone keeps the place the cursor had. */
export function useCursorIndex(
  keys: (index: number) => RowKey,
  count: number,
  cursor: RowKey | undefined,
): number {
  const last = useRef(0);
  let index = -1;
  if (cursor !== undefined) {
    for (let i = 0; i < count; i++) {
      if (keys(i) === cursor) {
        index = i;
        break;
      }
    }
  }
  if (index < 0) index = Math.min(last.current, count - 1);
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

/** The first row shown, moved as little as it takes to show the cursor. */
function reveal(top: number, cursor: number, height: number | undefined): number {
  if (cursor < 0) return top;
  if (cursor < top) return cursor;
  if (height === undefined) return top;
  if (cursor >= top + height) return cursor - height + 1;
  return top;
}

function clampTop(top: number, count: number, height: number | undefined): number {
  const most = height === undefined ? count - 1 : count - height;
  return Math.max(0, Math.min(top, most));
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
  readonly position: number;
  readonly onScroll: (position: number) => void;
  /** True while the caller is syncing scrollbar geometry so programmatic updates do not echo. */
  readonly syncing?: RefObject<boolean>;
}) {
  const { bar, size, position, onScroll, syncing } = props;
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
      sizeScrollBar(bar.current, size, bar.current.viewportSize);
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
  readonly onOpen?: (index: number) => void;
  readonly onClose?: (index: number) => void;
  /** A click on a row, after it has moved the cursor there. */
  readonly onRowClick?: (index: number) => void;
  /** A row above the rows, such as a table's header. */
  readonly header?: ReactNode;
  /** One row, a single line, drawn only while it is on screen. */
  readonly renderRow: (index: number, selected: boolean) => ReactNode;
  readonly rowKey: (index: number) => RowKey;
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
  const { count, cursor, header, renderRow, rowKey, focused = false, title, active } = props;
  const lit = focused || props.drawFocused === true;
  const colours = useColours();
  const icons = useIcons();
  const ownTarget = useRef<KitBoxRenderable | null>(null);
  const target = props.target ?? ownTarget;
  const viewport = useRef<BoxRenderable | null>(null);
  const bar = useRef<ScrollBarRenderable | null>(null);
  const syncingBar = useRef(false);
  // Rows past the viewport are clipped, so a screen's height of rows is enough before it is measured.
  const { width: screenWidth, height: screenHeight } = useScreenSize();

  const measured = useCallback((): number | undefined => {
    const height = viewport.current?.height ?? 0;
    return height > 0 ? height : undefined;
  }, []);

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
    needReveal && height !== undefined ? reveal(view.top, cursor, height) : view.top;
  const top = clampTop(revealedTop, count, height);
  const stillPending = needReveal && height === undefined;
  if (moved || top !== view.top || stillPending !== view.reveal) {
    setView({ top, cursor, key: cursorKey, reveal: stillPending });
  }

  const latest = useRef(props);
  const shownTop = useRef(top);
  const pendingReveal = useRef(stillPending);
  useLayoutEffect(() => {
    latest.current = props;
    shownTop.current = top;
    pendingReveal.current = stillPending;
  });

  const control = useMemo<RowsControl>(() => {
    const at = () => latest.current;
    return {
      hasRows: () => at().count > 0,
      move(to) {
        const { count: rows, cursor: from, onCursor } = at();
        if (rows === 0) return;
        // The cursor is the caller's: a move starts from the one it last drew.
        const next = nextIndex(Math.max(0, from), to, rows, Math.max(1, measured() ?? 1));
        if (next !== from) onCursor(next);
      },
      open() {
        const { cursor: index, onOpen } = at();
        if (index >= 0) onOpen?.(index);
      },
      close() {
        const { cursor: index, onClose } = at();
        if (index >= 0) onClose?.(index);
      },
    };
  }, [measured]);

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
      const row = event.y - rows.y;
      const index = shownTop.current + row;
      const width = rows.width - MARK_WIDTH;
      const shown = hoverNow.current;
      // Past the rows (on the scrollbar, say) only the full text already shown keeps itself.
      const overRows = event.x >= rows.x && event.x < rows.x + rows.width;
      const overShown =
        shown !== null &&
        event.y === box.y + shown.y &&
        event.x >= box.x + shown.x &&
        event.x < box.x + shown.x + shown.width;
      const full =
        row < 0 ||
        row >= rows.height ||
        index >= latest.current.count ||
        width <= 0 ||
        !(overRows || overShown)
          ? undefined
          : fullText(index, width);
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
        x: x - box.x,
        y: rows.y + row - box.y,
        width: Math.max(1, Math.min(needed, screenWidth - x)),
        text: full.text,
      });
    },
    [target, screenWidth, setHover],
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
      setView((current) => {
        const clamped = clampTop(Math.round(next), rows, measured());
        return clamped === current.top && !current.reveal
          ? current
          : { ...current, top: clamped, reveal: false };
      });
    },
    [measured],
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

  // A new height can hide a cursor that was in view, as on the first layout of a widget opened on a
  // far row, or leave blank rows below the last one once the viewport grows.
  const laidOut = useRef<number | undefined>(undefined);
  const onSize = useCallback(function (this: BoxRenderable) {
    const height = this.height;
    if (bar.current !== null) {
      syncingBar.current = true;
      try {
        sizeScrollBar(bar.current, bar.current.scrollSize, height);
      } finally {
        syncingBar.current = false;
      }
    }
    if (height <= 0) return;
    const before = laidOut.current;
    laidOut.current = height;
    const { cursor: at, count: rows } = latest.current;
    const shown = shownTop.current;
    const pending = pendingReveal.current;
    pendingReveal.current = false;
    const wasShown = pending || before === undefined || (at >= shown && at < shown + before);
    const next = clampTop(wasShown ? reveal(shown, at, height) : shown, rows, height);
    if (next !== shown) {
      setView((current) => ({ ...current, top: next, cursor: at, reveal: false }));
    }
  }, []);

  const shownHover =
    hover !== null &&
    hover.top === top &&
    hover.index < count &&
    rowKey(hover.index) === hover.key &&
    props.fullText !== undefined
      ? hover
      : null;

  const rows: ReactNode[] = [];
  const end = Math.min(count, top + screenHeight);
  for (let index = top; index < end; index++) {
    const selected = index === cursor;
    const changed = props.isChanged?.(index) === true;
    rows.push(
      <box
        key={rowKey(index)}
        flexDirection="row"
        height={1}
        flexShrink={0}
        {...given({
          backgroundColor: selected ? (lit ? colours.selection : colours.surface) : undefined,
        })}
        onMouseDown={() => onRowDown(index)}
      >
        {changed ? (
          <box flexDirection="row" width={MARK_WIDTH} flexShrink={0}>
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
        {renderRow(index, selected)}
      </box>,
    );
  }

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
      <ScrollBar bar={bar} size={count} position={top} onScroll={scrollTo} syncing={syncingBar} />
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
