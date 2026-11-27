import type { BoxRenderable, MouseEvent, ScrollBarRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useTerminalDimensions } from "@opentui/react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TicketComment } from "../../core/comment.ts";
import { localDateTime } from "../../core/local-time.ts";
import { parsePage } from "../../core/markdown/segments.ts";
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
  readonly comments: readonly TicketComment[];
  /** Comment ids added on the last manual refresh. */
  readonly changedCommentIds?: ReadonlySet<number>;
  readonly cursor: number | undefined;
  readonly onCursorChange: (id: number) => void;
  readonly focused: boolean;
  readonly onFocusRequest: () => void;
  readonly composing: boolean;
  readonly composerFocused?: boolean;
  readonly composerAreaHeight?: number;
  readonly commentsMinHeight?: number;
  readonly onComposerFocusRequest?: () => void;
  readonly onComposerNextPart?: (step: Step) => void;
  readonly draft: string;
  readonly onDraftChange: (value: string) => void;
  readonly onSubmit: () => void;
  readonly onCancel: () => void;
  readonly onDeleteRequest: () => void;
  readonly data: Partial<ReaderData>;
  readonly active: ReactiveMatcher;
  /** True when the enclosing Ticket Detail screen is on top. */
  readonly isTop: boolean;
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

export function TicketComments(props: TicketCommentsProps) {
  const {
    comments,
    cursor,
    onCursorChange,
    focused,
    composing,
    draft,
    onDraftChange,
    data,
    active,
    isTop,
  } = props;
  const colours = useColours();
  const icons = useIcons();
  const { width: screenWidth, height: screenHeight } = useTerminalDimensions();
  const target = useRef<KitBoxRenderable | null>(null);
  const viewport = useRef<BoxRenderable | null>(null);
  const bar = useRef<ScrollBarRenderable | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number | undefined>(undefined);
  const viewportHeightRef = useRef<number | undefined>(undefined);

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

  const [view, setView] = useState({ top: 0, cursor: selectedIndex });
  const moved = view.cursor !== selectedIndex;
  const top = moved
    ? revealRowRange(view.top, selectedRange, totalRows, viewportHeightRef.current)
    : clampRowTop(view.top, totalRows, viewportHeightRef.current);
  if (moved || top !== view.top) setView({ top, cursor: selectedIndex });

  const latest = useLatest({
    props,
    selectedIndex,
    top,
    totalRows,
    selectedRange,
    effectiveWidth,
  });

  const scrollTo = useCallback(
    (next: number) => {
      const { totalRows: total } = latest.current;
      setView((current) => {
        const clamped = clampRowTop(next, total, viewportHeightRef.current);
        return clamped === current.top ? current : { ...current, top: clamped };
      });
    },
    [latest],
  );

  const moveBy = useCallback(
    (step: 1 | -1) => {
      const { props: current, selectedIndex: from, top: shown, totalRows: total } = latest.current;
      if (current.comments.length === 0) return;
      const next = Math.max(0, Math.min(current.comments.length - 1, Math.max(0, from) + step));
      const targetComment = current.comments[next];
      if (targetComment !== undefined && next !== from) {
        current.onCursorChange(targetComment.id);
        return;
      }
      // Already at the first or last comment: scroll within a tall comment if rows remain.
      const scrolled = clampRowTop(shown + step, total, viewportHeightRef.current);
      if (scrolled !== shown) scrollTo(scrolled);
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
        if (current.comments.length === 0) return;
        const page = Math.max(1, viewportHeightRef.current ?? 3);
        if (to === "up") {
          moveBy(-1);
          return;
        }
        if (to === "down") {
          moveBy(1);
          return;
        }
        if (to === "page-up" || to === "page-down") {
          const delta = to === "page-up" ? -page : page;
          const scrolled = clampRowTop(shown + delta, total, viewportHeightRef.current);
          if (scrolled !== shown) {
            scrollTo(scrolled);
            return;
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
      },
      open() {},
      close() {},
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
      hasSelection: () =>
        !(latest.current.props.composerFocused ?? latest.current.props.composing) &&
        latest.current.props.comments.length > 0,
      deleteSelected: () => latest.current.props.onDeleteRequest(),
    }),
    [latest, moveBy],
  );
  useControl(TICKET_COMMENTS, target, commentsControl);
  useCommandLayer(TICKET_COMMENTS_LAYER, { target, active });

  const onWheel = useCallback(
    (event: MouseEvent) => {
      const delta = wheelRows(event);
      if (delta !== 0) scrollTo(latest.current.top + delta);
    },
    [latest, scrollTo],
  );

  const onSize = useCallback(
    function (this: BoxRenderable) {
      if (bar.current !== null) bar.current.viewportSize = Math.max(1, this.height);
      if (this.height > 0) viewportHeightRef.current = this.height;
      const {
        props: current,
        selectedIndex: at,
        top: shown,
        totalRows: total,
        selectedRange: range,
        effectiveWidth: prevWidth,
      } = latest.current;
      if (current.comments.length === 0) return;
      if (this.width > 0 && this.width !== prevWidth) setViewportWidth(this.width);
      if (this.height > 0) {
        const next = revealRowRange(shown, range, total, this.height);
        if (next !== shown) setView({ top: next, cursor: at });
      }
    },
    [latest],
  );

  const title = comments.length > 0 ? `Comments (${comments.length})` : "Comments";
  const composerFocused = props.composerFocused ?? (isTop && composing);
  const boxFocused = isTop && focused && !composerFocused;
  const borderLit = isTop && (focused || composerFocused);
  const composerAreaHeight = props.composerAreaHeight ?? (screenHeight <= 26 ? 2 : 3);
  const composerRows = composerAreaHeight + 1;
  const minHeight = props.commentsMinHeight ?? (composing ? composerRows + 2 : 5);
  const layoutProps =
    comments.length === 0
      ? { flexShrink: 0, height: composing ? composerRows + 2 : 3 }
      : { flexGrow: 1, flexBasis: 0, minHeight };

  const visibleEnd = Math.min(
    totalRows,
    top + Math.max(1, viewportHeightRef.current ?? screenHeight),
  );
  const visibleRows = rows.slice(top, visibleEnd);

  return (
    <box flexDirection="column" {...layoutProps}>
      <kit-box
        ref={target}
        focusable
        focused={boxFocused}
        border
        fittedTitle={title}
        borderColor={borderLit ? colours.focus : colours.border}
        focusedBorderColor={colours.focus}
        titleColor={borderLit ? colours.focus : colours.accent}
        flexDirection="column"
        flexGrow={1}
        flexBasis={0}
        onMouseDown={() => {
          if (latest.current.props.comments.length > 0) {
            latest.current.props.onFocusRequest();
          }
        }}
        onMouseScroll={onWheel}
      >
        {comments.length > 0 || !composing ? (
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
              {comments.length === 0 ? (
                <Line fg={colours.mutedText}>No comments yet</Line>
              ) : (
                visibleRows.map((row) => {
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
                            ? boxFocused
                              ? colours.selection
                              : colours.surface
                            : undefined,
                        })}
                        onMouseDown={onRowDown}
                      >
                        {isNew ? (
                          <box flexDirection="row" width={2} flexShrink={0}>
                            <Line width={1} fg={boxFocused ? colours.focus : colours.mutedText}>
                              {selected ? icons.cursor : ""}
                            </Line>
                            <ChangedMark />
                          </box>
                        ) : (
                          <Line width={2} fg={boxFocused ? colours.focus : colours.mutedText}>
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
                })
              )}
            </box>
            {comments.length > 0 ? (
              <ScrollBar bar={bar} size={totalRows} position={top} onScroll={scrollTo} />
            ) : null}
          </box>
        ) : null}
        {composing ? (
          <CommentComposer
            draft={draft}
            onDraftChange={onDraftChange}
            onSubmit={props.onSubmit}
            onCancel={props.onCancel}
            onNextPart={props.onComposerNextPart}
            height={composerAreaHeight}
            focused={composerFocused}
            onFocusRequest={props.onComposerFocusRequest}
            active={active}
          />
        ) : null}
      </kit-box>
    </box>
  );
}

function CommentComposer(props: {
  readonly draft: string;
  readonly onDraftChange: (value: string) => void;
  readonly onSubmit: () => void;
  readonly onCancel: () => void;
  readonly onNextPart?: ((step: Step) => void) | undefined;
  readonly height: number;
  readonly focused: boolean;
  readonly onFocusRequest?: (() => void) | undefined;
  readonly active: ReactiveMatcher;
}) {
  const { draft, onDraftChange, height, focused, active } = props;
  const colours = useColours();
  const boxRef = useRef<BoxRenderable | null>(null);
  const latest = useLatest(props);
  const control = useMemo<CommentComposerControl>(
    () => ({
      submit: () => latest.current.onSubmit(),
      cancel: () => latest.current.onCancel(),
      nextPart: (step) => latest.current.onNextPart?.(step),
    }),
    [latest],
  );
  useControl(COMMENT_COMPOSERS, boxRef, control);
  useCommandLayer(COMMENT_COMPOSER_LAYER, { target: boxRef, within: true, active });
  return (
    <box
      ref={boxRef}
      flexDirection="column"
      flexShrink={0}
      onMouseDown={(event: MouseEvent) => {
        event.stopPropagation();
        latest.current.onFocusRequest?.();
      }}
    >
      <Line fg={colours.mutedText}>New comment</Line>
      <TextArea
        value={draft}
        onChange={onDraftChange}
        placeholder="Write a comment…"
        height={height}
        focused={focused}
        onFocusRequest={() => latest.current.onFocusRequest?.()}
        active={active}
      />
    </box>
  );
}
