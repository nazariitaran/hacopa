import type { BoxRenderable, MouseEvent, ScrollBarRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  isThreadDetached,
  type PageComment,
  type PageThread,
  type PageThreadAnchor,
  threadQuote,
} from "../../core/entities/comment.ts";
import { parsePage } from "../../core/markdown/segments.ts";
import { localDateTime } from "../../core/time.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours, useIcons } from "../theme.tsx";
import { ChangedMark } from "../widgets/changed-mark.tsx";
import { ROWS_LAYER, type RowsControl, registerRows } from "../widgets/commands.ts";
import { useControl, useLatest } from "../widgets/controls.ts";
import { lineWidth } from "../widgets/cut.ts";
import { layoutPage } from "../widgets/markdown/layout.ts";
import { MarkdownLine } from "../widgets/markdown/markdown-lines.tsx";
import type { PageLine, ReaderData } from "../widgets/markdown/runs.ts";
import "../widgets/renderables.ts";
import type { KitBoxRenderable } from "../widgets/renderables.ts";
import { ScrollBar, wheelRows } from "../widgets/rows.tsx";
import { sizeScrollBar } from "../widgets/scroll-bar.ts";
import { Line } from "../widgets/text.tsx";
import { TextArea } from "../widgets/text-field.tsx";

/** What marks a thread whose quoted text is gone from the page. */
export const TEXT_REMOVED = "Text removed";

import { useScreenSize } from "../widgets/screen-size.ts";
import {
  THREAD_COMPOSER_LAYER,
  THREAD_COMPOSERS,
  THREAD_PANEL_LAYER,
  THREAD_PANELS,
  type ThreadComposerControl,
  type ThreadPanelControl,
} from "./thread-commands.ts";

export type ThreadComposerMode =
  | { readonly kind: "new"; readonly anchors: readonly PageThreadAnchor[] }
  | { readonly kind: "reply"; readonly threadId: number };

export interface ThreadPanelProps {
  /** Active thread to inspect, when not creating a brand-new thread. */
  readonly thread: PageThread | undefined;
  /** 1-based position of `thread` in page order, when active. */
  readonly threadIndex: number;
  /** Total number of threads on the page. */
  readonly totalThreads: number;
  /** Thread comment ids added on the last manual refresh. */
  readonly changedCommentIds?: ReadonlySet<number>;
  /** Non-null when composing a new thread or replying to the active thread. */
  readonly composer: ThreadComposerMode | null;
  readonly draft: string;
  readonly onDraftChange: (value: string) => void;
  readonly onSubmit: () => void;
  readonly onCancel: () => void;
  readonly focused: boolean;
  readonly onFocusRequest: () => void;
  readonly data: Partial<ReaderData>;
  readonly active?: ReactiveMatcher;
  /** A change scrolls to the last row, as after a reply is posted. */
  readonly scrollEndSeq?: number;
  /** True when the enclosing screen is on top. */
  readonly isTop: boolean;
}

type PanelRow =
  | { readonly kind: "header"; readonly comment: PageComment; readonly key: string }
  | { readonly kind: "body"; readonly line: PageLine; readonly key: string }
  | { readonly kind: "blank"; readonly key: string };

function clampRowTop(top: number, totalRows: number, viewportRows: number | undefined): number {
  const most = viewportRows === undefined ? totalRows - 1 : totalRows - viewportRows;
  return Math.max(0, Math.min(Math.round(top), Math.max(0, most)));
}

/**
 * Displays the active page thread (status, detached badge, quoted text, and row-scrolled markdown
 * replies) and/or the inline new-thread / reply composer.
 */
export function ThreadPanel(props: ThreadPanelProps) {
  const {
    thread,
    threadIndex,
    totalThreads,
    composer,
    draft,
    onDraftChange,
    data,
    active,
    focused,
    isTop,
    scrollEndSeq = 0,
  } = props;
  const colours = useColours();
  const icons = useIcons();
  const { width: screenWidth, height: screenHeight } = useScreenSize();
  const target = useRef<KitBoxRenderable | null>(null);
  const bar = useRef<ScrollBarRenderable | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number | undefined>(undefined);
  const viewportHeightRef = useRef<number | undefined>(undefined);

  const effectiveWidth = viewportWidth ?? Math.max(16, Math.floor(screenWidth / 3) - 5);
  const bodyWidth = Math.max(10, effectiveWidth - 2);

  const rows = useMemo<readonly PanelRow[]>(() => {
    if (thread === undefined || composer?.kind === "new") return [];
    const flat: PanelRow[] = [];
    for (let i = 0; i < thread.comments.length; i++) {
      const comment = thread.comments[i];
      if (comment === undefined) continue;
      if (i > 0) flat.push({ kind: "blank", key: `t${thread.id}-sep-${comment.id}` });
      flat.push({ kind: "header", comment, key: `t${thread.id}-c${comment.id}-h` });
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
        flat.push({ kind: "body", line, key: `t${thread.id}-c${comment.id}-b${lineNumber++}` });
      }
    }
    return flat;
  }, [thread, composer?.kind, bodyWidth, icons, data]);

  const totalRows = rows.length;
  const threadKey = thread?.id ?? null;
  const [view, setView] = useState<{ top: number; threadId: number | null; endSeq: number }>({
    top: 0,
    threadId: threadKey,
    endSeq: scrollEndSeq,
  });
  const wanted =
    view.endSeq !== scrollEndSeq ? totalRows : view.threadId !== threadKey ? 0 : view.top;
  const top = clampRowTop(wanted, totalRows, viewportHeightRef.current);
  if (view.threadId !== threadKey || view.endSeq !== scrollEndSeq || top !== view.top) {
    setView({ top, threadId: threadKey, endSeq: scrollEndSeq });
  }

  const latest = useLatest({ props, top, totalRows, effectiveWidth });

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

  // From the state, not the last render: wheel events that arrive in one write each add to it.
  const scrollBy = useCallback(
    (delta: number) => {
      scrollTo((top) => top + delta);
    },
    [scrollTo],
  );

  const rowsControl = useMemo<RowsControl>(
    () => ({
      move(to) {
        const { top: shown, totalRows: total } = latest.current;
        const page = Math.max(1, viewportHeightRef.current ?? 4);
        switch (to) {
          case "up":
          case "down": {
            const next = shown + (to === "up" ? -1 : 1);
            if (clampRowTop(next, total, viewportHeightRef.current) === shown) return false;
            scrollTo(next);
            break;
          }
          case "page-up":
            scrollTo(shown - page);
            break;
          case "page-down":
            scrollTo(shown + page);
            break;
          case "first":
            scrollTo(0);
            break;
          case "last":
            scrollTo(total - page);
            break;
        }
        return undefined;
      },
      open: () => false,
      close: () => false,
    }),
    [latest, scrollTo],
  );

  useLayoutEffect(() => {
    const box = target.current;
    return box === null ? undefined : registerRows(box, rowsControl);
  }, [rowsControl]);

  const panelControl = useMemo<ThreadPanelControl>(
    () => ({
      canScroll: () => latest.current.props.composer === null && latest.current.totalRows > 0,
      scrollBy,
    }),
    [latest, scrollBy],
  );
  useControl(THREAD_PANELS, target, panelControl);

  const layerOptions = { target, ...(active === undefined ? {} : { active }) };
  useCommandLayer(ROWS_LAYER, layerOptions);
  useCommandLayer(THREAD_PANEL_LAYER, layerOptions);

  const onWheel = useCallback(
    (event: MouseEvent) => {
      const delta = wheelRows(event);
      if (delta !== 0) scrollBy(delta);
    },
    [scrollBy],
  );

  const onSize = useCallback(
    function (this: BoxRenderable) {
      if (bar.current !== null) {
        sizeScrollBar(bar.current, bar.current.scrollSize, Math.max(1, this.height));
      }
      if (this.height > 0) viewportHeightRef.current = this.height;
      const { top: shown, totalRows: total, effectiveWidth: prevWidth } = latest.current;
      if (this.width > 0 && this.width !== prevWidth) setViewportWidth(this.width);
      if (this.height > 0) {
        const clamped = clampRowTop(shown, total, this.height);
        if (clamped !== shown) setView((current) => ({ ...current, top: clamped }));
      }
    },
    [latest],
  );

  const composing = composer !== null;
  const boxFocused = isTop && focused && !composing;
  const borderLit = isTop && (focused || composing);
  const title =
    composer?.kind === "new"
      ? "New thread"
      : thread !== undefined
        ? `Thread ${threadIndex}/${totalThreads}`
        : "Threads";
  const quote =
    composer?.kind === "new"
      ? threadQuote(composer.anchors)
      : thread !== undefined
        ? threadQuote(thread.anchors)
        : "";
  const detached = thread !== undefined && composer?.kind !== "new" && isThreadDetached(thread);
  const statusLabel = thread?.resolved === true ? "Resolved" : "Open";

  const visibleEnd = Math.min(
    totalRows,
    top + Math.max(1, viewportHeightRef.current ?? screenHeight),
  );
  const visibleRows = rows.slice(top, visibleEnd);

  return (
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
      paddingLeft={1}
      paddingRight={1}
      minHeight={0}
      minWidth={0}
      onMouseDown={() => {
        if (!latest.current.props.composer) latest.current.props.onFocusRequest();
      }}
      onMouseScroll={onWheel}
    >
      {composer?.kind !== "new" && thread !== undefined ? (
        <box flexDirection="column" flexShrink={0}>
          <box flexDirection="row" height={1} flexShrink={0} gap={1}>
            <Line
              width={lineWidth(statusLabel)}
              bold
              fg={thread.resolved ? colours.mutedText : colours.accent}
            >
              {statusLabel}
            </Line>
            {detached ? (
              <>
                <Line width={1} fg={colours.mutedText}>
                  ·
                </Line>
                <Line width={lineWidth(TEXT_REMOVED)} bold fg={colours.warning}>
                  {TEXT_REMOVED}
                </Line>
              </>
            ) : null}
          </box>
          {quote !== "" ? (
            <box flexDirection="row" height={1} flexShrink={0}>
              <Line grow fg={colours.mutedText}>
                {quote}
              </Line>
            </box>
          ) : null}
        </box>
      ) : (
        <box flexDirection="row" height={1} flexShrink={0}>
          <Line grow fg={colours.mutedText}>
            {quote}
          </Line>
        </box>
      )}
      {composer?.kind !== "new" && thread !== undefined ? (
        <box flexDirection="row" flexGrow={1} flexBasis={0} minHeight={0}>
          <box
            flexDirection="column"
            flexGrow={1}
            flexBasis={0}
            minWidth={0}
            marginRight={1}
            overflow="hidden"
            onSizeChange={onSize}
          >
            {visibleRows.map((row) => {
              if (row.kind === "blank") {
                return (
                  <box key={row.key} height={1} flexShrink={0}>
                    <Line>{""}</Line>
                  </box>
                );
              }
              if (row.kind === "header") {
                const author = row.comment.author ?? "Anonymous";
                const timestamp = ` ${localDateTime(row.comment.created)}`;
                const isNew = props.changedCommentIds?.has(row.comment.id) === true;
                return (
                  <box key={row.key} flexDirection="row" height={1} flexShrink={0}>
                    {isNew ? (
                      <>
                        <ChangedMark />
                        <Line width={1}>{""}</Line>
                      </>
                    ) : null}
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
                <box key={row.key} height={1} flexShrink={0}>
                  <MarkdownLine line={row.line} />
                </box>
              );
            })}
          </box>
          <ScrollBar bar={bar} size={totalRows} position={top} onScroll={scrollTo} />
        </box>
      ) : null}
      {composing ? (
        <ThreadComposer
          label={composer.kind === "new" ? "New comment" : "Reply"}
          draft={draft}
          onDraftChange={onDraftChange}
          onSubmit={props.onSubmit}
          onCancel={props.onCancel}
          focused={isTop}
          {...(active === undefined ? {} : { active })}
        />
      ) : null}
    </kit-box>
  );
}

function ThreadComposer(props: {
  readonly label: string;
  readonly draft: string;
  readonly onDraftChange: (value: string) => void;
  readonly onSubmit: () => void;
  readonly onCancel: () => void;
  readonly focused: boolean;
  readonly active?: ReactiveMatcher;
}) {
  const { label, draft, onDraftChange, focused, active } = props;
  const colours = useColours();
  const boxRef = useRef<BoxRenderable | null>(null);
  const latest = useLatest(props);
  const control = useMemo<ThreadComposerControl>(
    () => ({
      submit: () => latest.current.onSubmit(),
      cancel: () => latest.current.onCancel(),
    }),
    [latest],
  );
  useControl(THREAD_COMPOSERS, boxRef, control);
  useCommandLayer(THREAD_COMPOSER_LAYER, {
    target: boxRef,
    within: true,
    ...(active === undefined ? {} : { active }),
  });
  return (
    <box ref={boxRef} flexDirection="column" flexShrink={0}>
      <Line fg={colours.mutedText}>{label}</Line>
      <TextArea
        value={draft}
        onChange={onDraftChange}
        placeholder="Write a comment…"
        height={3}
        focused={focused}
        {...(active === undefined ? {} : { active })}
      />
    </box>
  );
}
