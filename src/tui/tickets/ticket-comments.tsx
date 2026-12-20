import type { BoxRenderable, MouseEvent, ScrollBarRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TicketComment } from "../../core/entities/comment.ts";
import { parsePage } from "../../core/markdown/segments.ts";
import { localDateTime } from "../../core/time.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours, useIcons } from "../theme.tsx";
import { ChangedMark } from "../widgets/changed-mark.tsx";
import { ROWS_LAYER, type RowsControl, registerRows, type Step } from "../widgets/commands.ts";
import { useControl, useLatest } from "../widgets/controls.ts";
import { lineWidth } from "../widgets/cut.ts";
import { given } from "../widgets/given.ts";
import { layoutPage } from "../widgets/markdown/layout.ts";
import { MarkdownLine } from "../widgets/markdown/markdown-lines.tsx";
import type { PageLine, ReaderData } from "../widgets/markdown/runs.ts";
import "../widgets/renderables.ts";
import type { KitBoxRenderable } from "../widgets/renderables.ts";
import { nextIndex, ScrollBar, wheelRows } from "../widgets/rows.tsx";
import { useScreenSize } from "../widgets/screen-size.ts";
import { sizeScrollBar } from "../widgets/scroll-bar.ts";
import { SectionTitle } from "../widgets/section-title.tsx";
import { Line } from "../widgets/text.tsx";
import { TextArea } from "../widgets/text-field.tsx";
import {
  COMMENT_COMPOSER_LAYER,
  COMMENT_COMPOSERS,
  type CommentComposerControl,
  TICKET_COMMENTS,
  TICKET_COMMENTS_LAYER,
  type TicketCommentsControl,
} from "./comment-commands.ts";

export interface TicketCommentsProps {
  readonly frame: "border" | "rule";
  /** The most rows the section takes; it takes fewer when its comments need fewer. */
  readonly maxHeight: number;
  readonly comments: readonly TicketComment[];
  /** Comment ids added on the last manual refresh. */
  readonly changedCommentIds?: ReadonlySet<number>;
  readonly cursor: number | undefined;
  readonly onCursorChange: (id: number) => void;
  readonly focused: boolean;
  readonly onFocusRequest: () => void;
  readonly onDeleteRequest: () => void;
  readonly data: Partial<ReaderData>;
  readonly active: ReactiveMatcher;
}

type CommentRow =
  | {
      readonly kind: "header";
      readonly comment: TicketComment;
      readonly index: number;
      readonly key: string;
    }
  | {
      readonly kind: "body";
      readonly comment: TicketComment;
      readonly index: number;
      readonly line: PageLine;
      readonly key: string;
    };

interface RowRange {
  readonly start: number;
  readonly end: number;
}

function clampRowTop(top: number, totalRows: number, viewportRows: number | undefined): number {
  const most = viewportRows === undefined ? totalRows - 1 : totalRows - viewportRows;
  return Math.max(0, Math.min(Math.round(top), Math.max(0, most)));
}

/** First terminal row that keeps the focused comment visible inside `viewportRows`. */
function revealRowRange(
  top: number,
  range: RowRange | undefined,
  totalRows: number,
  viewportRows: number | undefined,
): number {
  if (range === undefined || totalRows === 0) return 0;
  const clamped = clampRowTop(top, totalRows, viewportRows);
  if (viewportRows === undefined || viewportRows <= 0) return Math.min(clamped, range.start);
  // A comment taller than the viewport starts with its header at the top.
  if (range.end - range.start >= viewportRows)
    return clampRowTop(range.start, totalRows, viewportRows);
  if (range.start < clamped) return clampRowTop(range.start, totalRows, viewportRows);
  if (range.end > clamped + viewportRows) {
    return clampRowTop(range.end - viewportRows, totalRows, viewportRows);
  }
  return clamped;
}

/** The comments, oldest first, opened on the one under the cursor. */
export function TicketComments(props: TicketCommentsProps) {
  const { comments, cursor, onCursorChange, focused, data, active } = props;
  const colours = useColours();
  const icons = useIcons();
  const { width: screenWidth, height: screenHeight } = useScreenSize();
  const target = useRef<KitBoxRenderable | null>(null);
  const viewport = useRef<BoxRenderable | null>(null);
  const bar = useRef<ScrollBarRenderable | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number | undefined>(undefined);
  const viewportHeightRef = useRef<number | undefined>(undefined);
  const [viewportHeight, setViewportHeight] = useState<number | undefined>(undefined);

  const selectedIndex = useMemo(() => {
    if (comments.length === 0) return -1;
    const at = cursor === undefined ? -1 : comments.findIndex((comment) => comment.id === cursor);
    return Math.max(at, 0);
  }, [comments, cursor]);

  const effectiveWidth = viewportWidth ?? Math.max(12, screenWidth - 3);
  const bodyWidth = Math.max(10, effectiveWidth - 2);

  const { rows, ranges } = useMemo(() => {
    const flat: CommentRow[] = [];
    const spans: RowRange[] = [];
    for (let index = 0; index < comments.length; index++) {
      const comment = comments[index];
      if (comment === undefined) continue;
      const start = flat.length;
      flat.push({ kind: "header", comment, index, key: `c${comment.id}-h` });
      const sourceLines = comment.body.split("\n");
      const layout = layoutPage(parsePage(comment.body), {
        width: bodyWidth,
        icons,
        readOnly: true,
        data,
        sourceLine: (line) => sourceLines[line] ?? "",
      });
      let lineNumber = 0;
      for (const line of layout.lines) {
        flat.push({
          kind: "body",
          comment,
          index,
          line,
          key: `c${comment.id}-b${lineNumber++}`,
        });
      }
      spans.push({ start, end: flat.length });
    }
    return { rows: flat, ranges: spans };
  }, [comments, bodyWidth, icons, data]);

  const totalRows = rows.length;
  const selectedRange = selectedIndex >= 0 ? ranges[selectedIndex] : undefined;

  // The cursor's comment is shown again whenever it moves, or its rows or the room for them change.
  const place = `${selectedIndex} ${selectedRange?.start} ${selectedRange?.end} ${viewportHeight}`;
  const [view, setView] = useState({ top: 0, place: "" });
  const moved = view.place !== place;
  const top = moved
    ? revealRowRange(view.top, selectedRange, totalRows, viewportHeight)
    : clampRowTop(view.top, totalRows, viewportHeight);
  if (moved || top !== view.top) setView({ top, place });

  const latest = useLatest({ props, selectedIndex, top, totalRows, effectiveWidth });

  const scrollTo = useCallback(
    (next: number | ((top: number) => number)) => {
      const { totalRows: total } = latest.current;
      setView((current) => {
        const wanted = typeof next === "number" ? next : next(current.top);
        const clamped = clampRowTop(wanted, total, viewportHeightRef.current);
        return clamped === current.top ? current : { ...current, top: clamped };
      });
    },
    [latest],
  );

  /** False when the cursor is on the first or last comment and no rows remain past it. */
  const moveBy = useCallback(
    (step: 1 | -1) => {
      const { props: current, selectedIndex: from, top: shown, totalRows: total } = latest.current;
      if (current.comments.length === 0) return false;
      const next = Math.max(0, Math.min(current.comments.length - 1, Math.max(0, from) + step));
      const targetComment = current.comments[next];
      if (targetComment !== undefined && next !== from) {
        current.onCursorChange(targetComment.id);
        return true;
      }
      // Already at the first or last comment: scroll within a tall comment if rows remain.
      const scrolled = clampRowTop(shown + step, total, viewportHeightRef.current);
      if (scrolled === shown) return false;
      scrollTo(scrolled);
      return true;
    },
    [latest, scrollTo],
  );

  const rowsControl = useMemo<RowsControl>(
    () => ({
      move(to) {
        const {
          props: current,
          selectedIndex: from,
          top: shown,
          totalRows: total,
        } = latest.current;
        if (current.comments.length === 0) return false;
        const page = Math.max(1, viewportHeightRef.current ?? 3);
        if (to === "up") return moveBy(-1);
        if (to === "down") return moveBy(1);
        if (to === "page-up" || to === "page-down") {
          const delta = to === "page-up" ? -page : page;
          const scrolled = clampRowTop(shown + delta, total, viewportHeightRef.current);
          if (scrolled !== shown) {
            scrollTo(scrolled);
            return true;
          }
        }
        const next = nextIndex(Math.max(0, from), to, current.comments.length, page);
        const targetComment = current.comments[next];
        if (targetComment !== undefined && next !== from) {
          current.onCursorChange(targetComment.id);
        } else if (to === "first") {
          scrollTo(0);
        } else if (to === "last") {
          scrollTo(total);
        }
        return undefined;
      },
      open: () => false,
      close: () => false,
    }),
    [latest, moveBy, scrollTo],
  );

  useLayoutEffect(() => {
    const box = target.current;
    return box === null ? undefined : registerRows(box, rowsControl);
  }, [rowsControl]);

  useCommandLayer(ROWS_LAYER, { target, active });

  const commentsControl = useMemo<TicketCommentsControl>(
    () => ({
      move: moveBy,
      hasSelection: () => latest.current.props.comments.length > 0,
      deleteSelected: () => latest.current.props.onDeleteRequest(),
    }),
    [latest, moveBy],
  );
  useControl(TICKET_COMMENTS, target, commentsControl);
  useCommandLayer(TICKET_COMMENTS_LAYER, { target, active });

  const onWheel = useCallback(
    (event: MouseEvent) => {
      const delta = wheelRows(event);
      // From the state, not the last render: wheel events that arrive in one write each add to it.
      if (delta !== 0) scrollTo((top) => top + delta);
    },
    [scrollTo],
  );

  const onSize = useCallback(
    function (this: BoxRenderable) {
      if (bar.current !== null) {
        sizeScrollBar(bar.current, bar.current.scrollSize, Math.max(1, this.height));
      }
      if (this.height > 0) {
        viewportHeightRef.current = this.height;
        setViewportHeight(this.height);
      }
      if (this.width > 0 && this.width !== latest.current.effectiveWidth) {
        setViewportWidth(this.width);
      }
    },
    [latest],
  );

  const ruled = props.frame === "rule";
  // A rule and the gap above it, or the two borders.
  const chrome = 2;
  const height = Math.min(totalRows + chrome, props.maxHeight);
  const title = `Comments (${comments.length})`;
  const visibleEnd = Math.min(totalRows, top + (viewportHeight ?? screenHeight));
  const visibleRows = rows.slice(top, visibleEnd);

  return (
    <box
      flexDirection="column"
      height={height}
      flexShrink={1}
      minHeight={Math.min(height, chrome + 1)}
      paddingTop={ruled ? 1 : 0}
    >
      <kit-box
        ref={target}
        focusable
        focused={focused}
        {...(ruled
          ? {}
          : {
              border: true,
              fittedTitle: title,
              borderColor: focused ? colours.focus : colours.border,
              focusedBorderColor: colours.focus,
              titleColor: focused ? colours.focus : colours.accent,
            })}
        flexDirection="column"
        flexGrow={1}
        flexBasis={0}
        onMouseDown={() => latest.current.props.onFocusRequest()}
        onMouseScroll={onWheel}
      >
        {ruled ? <SectionTitle title={title} focused={focused} /> : null}
        <box flexDirection="row" flexGrow={1} flexBasis={0} minHeight={0}>
          <box
            ref={viewport}
            flexDirection="column"
            flexGrow={1}
            flexBasis={0}
            minWidth={0}
            marginRight={1}
            overflow="hidden"
            onSizeChange={onSize}
          >
            {visibleRows.map((row) => {
              const selected = row.index === selectedIndex;
              const onRowDown = () => {
                onCursorChange(row.comment.id);
                latest.current.props.onFocusRequest();
              };
              if (row.kind === "header") {
                const timestamp = ` ${localDateTime(row.comment.created)}`;
                const author = row.comment.author ?? "Anonymous";
                const isNew = props.changedCommentIds?.has(row.comment.id) === true;
                return (
                  <box
                    key={row.key}
                    flexDirection="row"
                    height={1}
                    flexShrink={0}
                    {...given({
                      backgroundColor: selected
                        ? focused
                          ? colours.selection
                          : colours.surface
                        : undefined,
                    })}
                    onMouseDown={onRowDown}
                  >
                    {isNew ? (
                      <box flexDirection="row" width={2} flexShrink={0}>
                        <Line width={1} fg={focused ? colours.focus : colours.mutedText}>
                          {selected ? icons.cursor : ""}
                        </Line>
                        <ChangedMark />
                      </box>
                    ) : (
                      <Line width={2} fg={focused ? colours.focus : colours.mutedText}>
                        {selected ? icons.cursor : ""}
                      </Line>
                    )}
                    <Line grow bold fg={colours.accent}>
                      {author}
                    </Line>
                    <Line width={lineWidth(timestamp)} shrink fg={colours.mutedText}>
                      {timestamp}
                    </Line>
                  </box>
                );
              }
              return (
                <box
                  key={row.key}
                  paddingLeft={2}
                  height={1}
                  flexShrink={0}
                  onMouseDown={onRowDown}
                >
                  <MarkdownLine line={row.line} />
                </box>
              );
            })}
          </box>
          <ScrollBar bar={bar} size={totalRows} position={top} onScroll={scrollTo} />
        </box>
      </kit-box>
    </box>
  );
}

export interface CommentComposerProps {
  readonly frame: "border" | "rule";
  /** The text area's rows. */
  readonly height: number;
  readonly draft: string;
  readonly onDraftChange: (value: string) => void;
  readonly onSubmit: () => void;
  readonly onCancel: () => void;
  readonly onNextPart: (step: Step, wrap?: boolean) => boolean;
  readonly focused: boolean;
  readonly onFocusRequest: () => void;
  readonly active: ReactiveMatcher;
}

/** Where a new comment is typed, under the comments. */
export function CommentComposer(props: CommentComposerProps) {
  const { draft, onDraftChange, height, focused, active } = props;
  const colours = useColours();
  const boxRef = useRef<KitBoxRenderable | null>(null);
  const latest = useLatest(props);
  const control = useMemo<CommentComposerControl>(
    () => ({
      submit: () => latest.current.onSubmit(),
      cancel: () => latest.current.onCancel(),
      nextPart: (step, wrap) => latest.current.onNextPart(step, wrap),
    }),
    [latest],
  );
  useControl(COMMENT_COMPOSERS, boxRef, control);
  useCommandLayer(COMMENT_COMPOSER_LAYER, { target: boxRef, within: true, active });
  const ruled = props.frame === "rule";
  const title = "New comment";
  return (
    <box flexDirection="column" flexShrink={0} paddingTop={ruled ? 1 : 0}>
      <kit-box
        ref={boxRef}
        {...(ruled
          ? {}
          : {
              border: true,
              fittedTitle: title,
              borderColor: focused ? colours.focus : colours.border,
              titleColor: focused ? colours.focus : colours.accent,
            })}
        flexDirection="column"
        flexShrink={0}
        onMouseDown={() => latest.current.onFocusRequest()}
      >
        {ruled ? <SectionTitle title={title} focused={focused} /> : null}
        <TextArea
          value={draft}
          onChange={onDraftChange}
          placeholder="Write a comment…"
          height={height}
          focused={focused}
          onFocusRequest={() => latest.current.onFocusRequest()}
          active={active}
        />
      </kit-box>
    </box>
  );
}
