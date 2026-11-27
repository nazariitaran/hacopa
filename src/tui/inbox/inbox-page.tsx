import type { BoxRenderable } from "@opentui/core";
import { useTerminalDimensions } from "@opentui/react";
import { useCallback, useMemo, useRef, useState } from "react";
import { isThreadDetached, type PageThread, threadQuote } from "../../core/comment.ts";
import { useAvailabilityReport } from "../commands/availability.ts";
import { TEXT_REMOVED } from "../docs/thread-panel.tsx";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import type { AppState } from "../state/app-state.ts";
import { pageOf } from "../state/docs.ts";
import { INBOX_FILTERS, inboxCursor, inboxRows, isInboxFilter } from "../state/inbox.ts";
import { shortLocalDate } from "../state/ticket-table.ts";
import { useControl } from "../widgets/controls.ts";
import { lineWidth, oneLine } from "../widgets/cut.ts";
import { type Column, Table } from "../widgets/table.tsx";
import { type Tab, Tabs } from "../widgets/tabs.tsx";
import { INBOXES, type InboxControl } from "./commands.ts";

const TABS: readonly Tab[] = INBOX_FILTERS.map((filter) => ({
  key: filter,
  label: filter === "open" ? "Open" : filter === "resolved" ? "Resolved" : "All",
}));

const EMPTY = {
  open: "No open threads",
  resolved: "No resolved threads",
  all: "No threads",
} as const;

const UPDATED_WIDTH = 10;
/** Minimum inbox width to include the anchor quote alongside the latest comment. */
const QUOTE_MIN_WIDTH = 100;
const SHELL_SIDES = 3;

// The table is the page's one part that takes focus, so it holds it whenever the page is on top.
const KEEP_FOCUS = () => {};

function rowsOf(state: AppState): readonly PageThread[] {
  return inboxRows(state.project?.inboxThreads ?? [], state.inboxPage.filter);
}

function latestCommentOf(thread: PageThread) {
  return thread.comments.at(-1);
}

/** The first non-blank line of the thread's latest comment, sanitized to one line. */
function latestLineOf(thread: PageThread): string {
  const body = latestCommentOf(thread)?.body ?? "";
  for (const line of body.split(/\r?\n/)) {
    const clean = oneLine(line).trim();
    if (clean !== "") return clean;
  }
  return oneLine(body).trim();
}

function authorOf(thread: PageThread): string {
  return latestCommentOf(thread)?.author ?? "Anonymous";
}

function repliesOf(thread: PageThread): number {
  return Math.max(0, thread.comments.length - 1);
}

function quoteTextOf(thread: PageThread): string {
  const quote = threadQuote(thread.anchors);
  return isThreadDetached(thread) ? `${TEXT_REMOVED} ${quote}` : quote;
}

/**
 * Every page's comment threads, the latest first, under a tab per status. The filter and the
 * selected thread are the app state's, so a page opened from here, another page or a refresh in
 * between keeps them.
 */
export function InboxPage() {
  const app = useAppStore();
  const state = useAppState();
  const { isTop, active } = useScreen();
  const box = useRef<BoxRenderable | null>(null);
  const { width: screenWidth } = useTerminalDimensions();
  const [measuredWidth, setMeasuredWidth] = useState<number | undefined>(undefined);
  const paneWidth = measuredWidth ?? Math.max(0, screenWidth - SHELL_SIDES);

  const onSize = useCallback(function (this: BoxRenderable) {
    if (this.width > 0) setMeasuredWidth((was) => (was === this.width ? was : this.width));
  }, []);

  const project = state?.project ?? null;
  const threads = project?.inboxThreads;
  const filter = state?.inboxPage.filter ?? "open";
  const rows = state === undefined ? [] : rowsOf(state);
  const index = state === undefined ? -1 : inboxCursor(rows, state.inboxPage);
  const cursor = rows[index]?.id;
  useAvailabilityReport(cursor ?? null);

  const control = useMemo(
    (): InboxControl => ({
      cursorThread() {
        if (app === undefined) return undefined;
        const now = app.getState();
        const shown = rowsOf(now);
        const index = inboxCursor(shown, now.inboxPage);
        const thread = shown[index];
        return thread === undefined ? undefined : { id: thread.id, pageId: thread.pageId, index };
      },
    }),
    [app],
  );
  useControl(INBOXES, box, control);

  const showQuote = paneWidth >= QUOTE_MIN_WIDTH;
  const showStatus = filter === "all";
  const pageCap = paneWidth >= 140 ? 36 : paneWidth >= 100 ? 28 : 16;
  const authorCap = paneWidth >= 100 ? 16 : 12;
  const quoteCap = paneWidth >= 140 ? 32 : 24;

  const columns = useMemo((): readonly Column<PageThread>[] => {
    const pageName = (thread: PageThread) =>
      project === null ? "" : (pageOf(project, thread.pageId)?.name ?? "");
    const source = rows.length > 0 ? rows : (threads ?? []);
    let widestPage = lineWidth("Page");
    let widestAuthor = lineWidth("Author");
    let widestQuote = lineWidth("Quote");
    for (const thread of source) {
      widestPage = Math.max(widestPage, lineWidth(pageName(thread)));
      widestAuthor = Math.max(widestAuthor, lineWidth(authorOf(thread)));
      if (showQuote) widestQuote = Math.max(widestQuote, lineWidth(quoteTextOf(thread)));
    }
    const list: Column<PageThread>[] = [
      {
        id: "page",
        title: "Page",
        width: Math.min(widestPage, pageCap),
        shrinkTo: Math.min(widestPage, 10),
        value: pageName,
        sortable: false,
      },
      {
        id: "comment",
        title: "Comment",
        minWidth: 18,
        shrinkTo: 12,
        value: latestLineOf,
        tone: (thread) => (!showQuote && isThreadDetached(thread) ? "warning" : undefined),
        sortable: false,
      },
    ];
    if (showQuote) {
      list.push({
        id: "quote",
        title: "Quote",
        width: Math.min(widestQuote, quoteCap),
        shrinkTo: Math.min(widestQuote, 12),
        value: quoteTextOf,
        tone: (thread) => (isThreadDetached(thread) ? "warning" : "mutedText"),
        sortable: false,
      });
    }
    list.push(
      {
        id: "author",
        title: "Author",
        width: Math.min(widestAuthor, authorCap),
        shrinkTo: lineWidth("Author"),
        value: authorOf,
        sortable: false,
      },
      {
        id: "replies",
        title: "Replies",
        width: lineWidth("Replies"),
        align: "right",
        value: (thread) => String(repliesOf(thread)),
        sortable: false,
      },
    );
    if (showStatus) {
      list.push({
        id: "status",
        title: "Status",
        width: lineWidth("Resolved"),
        value: (thread) => (thread.resolved ? "Resolved" : "Open"),
        tone: (thread) => (thread.resolved ? "mutedText" : undefined),
        sortable: false,
      });
    }
    list.push({
      id: "updated",
      title: "Updated",
      width: UPDATED_WIDTH,
      value: (thread) => shortLocalDate(thread.updated),
      tone: () => "mutedText",
      sortable: false,
    });
    return list;
  }, [project, threads, rows, showQuote, showStatus, pageCap, authorCap, quoteCap]);

  if (app === undefined || state === undefined || project === null) return null;
  return (
    <box ref={box} flexDirection="column" flexGrow={1} flexBasis={0} onSizeChange={onSize}>
      <Tabs
        tabs={TABS}
        selected={filter}
        onSelect={(key) => {
          if (isInboxFilter(key)) app.actions.filterInbox(key);
        }}
        body={() => (
          <Table
            title="Inbox"
            rows={rows}
            rowKey={(thread) => thread.id}
            columns={columns}
            isChanged={(thread) => state.refreshChanges.threads.has(thread.id)}
            cursor={cursor}
            onCursorChange={(key) => {
              const id = Number(key);
              app.actions.selectInboxThread(
                id,
                rows.findIndex((thread) => thread.id === id),
              );
            }}
            // Blank until the list is read, so no empty message shows before it.
            empty={threads === undefined ? "" : EMPTY[filter]}
            focused={isTop}
            onFocusRequest={KEEP_FOCUS}
            active={active}
          />
        )}
      />
    </box>
  );
}
