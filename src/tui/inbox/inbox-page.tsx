import type { BoxRenderable } from "@opentui/core";
import { useCallback, useMemo, useRef, useState } from "react";
import { isThreadDetached, type PageThread, threadQuote } from "../../core/comment.ts";
import { useAvailabilityReport } from "../commands/availability.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { TEXT_REMOVED } from "../docs/thread-panel.tsx";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import type { AppState, AppStore } from "../state/app-state.ts";
import { pageOf } from "../state/docs.ts";
import {
  INBOX_FILTERS,
  type InboxColumn,
  inboxCount,
  inboxCursor,
  inboxShown,
  isInboxColumn,
  nextInboxSort,
  reverseInboxSort,
  sortInboxBy,
} from "../state/inbox.ts";
import { shortLocalDate } from "../state/ticket-table.ts";
import { useColours } from "../theme.tsx";
import type { Step } from "../widgets/commands.ts";
import { useControl, useLatest } from "../widgets/controls.ts";
import { lineWidth, oneLine } from "../widgets/cut.ts";
import { useScreenSize } from "../widgets/screen-size.ts";
import { type Column, Table } from "../widgets/table.tsx";
import type { Tab } from "../widgets/tabs.tsx";
import { Line } from "../widgets/text.tsx";
import { TextField } from "../widgets/text-field.tsx";
import { INBOX_FILTER_LAYER, INBOX_TABLE_LAYER, INBOXES, type InboxControl } from "./commands.ts";

/** The Inbox's filters as the header's view tabs. */
export const INBOX_TABS: readonly Tab[] = INBOX_FILTERS.map((filter) => ({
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

const FILTER_LABEL = "Filter";
const NO_PAGES: readonly never[] = [];

type Part = "table" | "filter";

function rowsOf(state: AppState): readonly PageThread[] {
  const project = state.project;
  return inboxShown(project?.inboxThreads ?? [], project?.pages ?? NO_PAGES, state.inboxPage);
}

/** A column's least width: its header with the sort mark beside it, which takes 2 cells. */
function headerWidth(title: string): number {
  return lineWidth(title) + 2;
}

/** The columns the Inbox draws now, which the sort key steps through. */
function shownColumns(app: AppStore, paneWidth: number): readonly InboxColumn[] {
  const { filter, sort } = app.getState().inboxPage;
  return [
    "page",
    "comment",
    ...(paneWidth >= QUOTE_MIN_WIDTH || sort?.column === "quote" ? (["quote"] as const) : []),
    "author",
    "replies",
    ...(filter === "all" || sort?.column === "status" ? (["status"] as const) : []),
    "updated",
  ];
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
 * Every page's comment threads, the latest first or in the sort's order, under a tab per status,
 * with a text filter over them. The filters, the sort and the selected thread are the app state's,
 * so a page opened from here, another page or a refresh in between keeps them.
 */
export function InboxPage() {
  const app = useAppStore();
  const state = useAppState();
  const colours = useColours();
  const { isTop, active } = useScreen();
  const [part, setPart] = useState<Part>("table");
  const box = useRef<BoxRenderable | null>(null);
  const filterBox = useRef<BoxRenderable | null>(null);
  const tableBox = useRef<BoxRenderable | null>(null);
  const { width: screenWidth } = useScreenSize();
  const [measuredWidth, setMeasuredWidth] = useState<number | undefined>(undefined);
  const paneWidth = measuredWidth ?? Math.max(0, screenWidth - SHELL_SIDES);

  const onSize = useCallback(function (this: BoxRenderable) {
    if (this.width > 0) setMeasuredWidth((was) => (was === this.width ? was : this.width));
  }, []);

  const project = state?.project ?? null;
  const threads = project?.inboxThreads;
  const inboxPage = state?.inboxPage;
  const filter = inboxPage?.filter ?? "open";
  const sort = inboxPage?.sort ?? null;
  const rows = state === undefined ? [] : rowsOf(state);
  const index = state === undefined ? -1 : inboxCursor(rows, state.inboxPage);
  const cursor = rows[index]?.id;
  useAvailabilityReport(cursor ?? null);

  const latest = useLatest({ part, paneWidth });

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
      focusFilter() {
        if (latest.current.part === "filter") return false;
        setPart("filter");
        return true;
      },
      leaveFilter() {
        if (latest.current.part !== "filter") return false;
        setPart("table");
        return true;
      },
      hasFilter: () => app !== undefined && app.getState().inboxPage.query !== "",
      clearFilter() {
        if (app === undefined || app.getState().inboxPage.query === "") return false;
        app.actions.queryInbox("");
        return true;
      },
      hasRows: () => app !== undefined && rowsOf(app.getState()).length > 0,
      move(step: Step) {
        if (app === undefined) return false;
        const now = app.getState();
        const shown = rowsOf(now);
        if (shown.length === 0) return false;
        const at = Math.max(
          0,
          Math.min(shown.length - 1, inboxCursor(shown, now.inboxPage) + step),
        );
        const next = shown[at];
        if (next !== undefined) app.actions.selectInboxThread(next.id, at);
        return true;
      },
      hasSort: () => app !== undefined && app.getState().inboxPage.sort !== null,
      nextSort() {
        if (app === undefined) return false;
        const columns = shownColumns(app, latest.current.paneWidth);
        app.actions.sortInbox(nextInboxSort(app.getState().inboxPage.sort, columns));
        return true;
      },
      reverseSort() {
        const sort = app?.getState().inboxPage.sort ?? null;
        if (app === undefined || sort === null) return false;
        app.actions.sortInbox(reverseInboxSort(sort));
        return true;
      },
    }),
    [app, latest],
  );
  useControl(INBOXES, box, control);
  useCommandLayer(INBOX_TABLE_LAYER, { target: tableBox, within: true, active });
  useCommandLayer(INBOX_FILTER_LAYER, { target: filterBox, within: true, active });

  const showQuote = paneWidth >= QUOTE_MIN_WIDTH || sort?.column === "quote";
  const showStatus = filter === "all" || sort?.column === "status";
  const pageCap = paneWidth >= 140 ? 36 : paneWidth >= 100 ? 28 : 16;
  const authorCap = paneWidth >= 100 ? 16 : 12;
  const quoteCap = paneWidth >= 140 ? 32 : 24;

  const columns = useMemo((): readonly Column<PageThread>[] => {
    const pageName = (thread: PageThread) =>
      project === null ? "" : (pageOf(project, thread.pageId)?.name ?? "");
    const source = rows.length > 0 ? rows : (threads ?? []);
    let widestPage = headerWidth("Page");
    let widestAuthor = headerWidth("Author");
    let widestQuote = headerWidth("Quote");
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
      },
      {
        id: "comment",
        title: "Comment",
        minWidth: 18,
        shrinkTo: 12,
        value: latestLineOf,
        tone: (thread) => (!showQuote && isThreadDetached(thread) ? "warning" : undefined),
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
      });
    }
    list.push(
      {
        id: "author",
        title: "Author",
        width: Math.min(widestAuthor, authorCap),
        shrinkTo: headerWidth("Author"),
        value: authorOf,
      },
      {
        id: "replies",
        title: "Replies",
        width: headerWidth("Replies"),
        align: "right",
        value: (thread) => String(repliesOf(thread)),
      },
    );
    if (showStatus) {
      list.push({
        id: "status",
        title: "Status",
        width: lineWidth("Resolved"),
        value: (thread) => (thread.resolved ? "Resolved" : "Open"),
        tone: (thread) => (thread.resolved ? "mutedText" : undefined),
      });
    }
    list.push({
      id: "updated",
      title: "Updated",
      width: UPDATED_WIDTH,
      value: (thread) => shortLocalDate(thread.updated),
      tone: () => "mutedText",
    });
    return list;
  }, [project, threads, rows, showQuote, showStatus, pageCap, authorCap, quoteCap]);

  if (app === undefined || state === undefined || project === null) return null;
  const query = state.inboxPage.query;
  const all = inboxShown(project.inboxThreads ?? [], project.pages, {
    ...state.inboxPage,
    query: "",
  });
  const count = inboxCount(rows.length, all.length);
  return (
    <box ref={box} flexDirection="column" flexGrow={1} flexBasis={0}>
      <box flexDirection="row" height={1} flexShrink={0} columnGap={1}>
        <Line width={lineWidth(FILTER_LABEL)} fg={colours.mutedText}>
          {FILTER_LABEL}
        </Line>
        <box ref={filterBox} flexDirection="column" flexGrow={1} flexBasis={0}>
          <TextField
            value={query}
            onChange={(text) => app.actions.queryInbox(text)}
            placeholder="/ page, comment, quote, author"
            focused={isTop && part === "filter"}
            onFocusRequest={() => setPart("filter")}
            onSubmit={() => setPart("table")}
            active={active}
          />
        </box>
        <Line width={lineWidth(count)} fg={colours.mutedText}>
          {count}
        </Line>
      </box>
      <box ref={tableBox} flexDirection="column" flexGrow={1} flexBasis={0} onSizeChange={onSize}>
        <Table
          title="Inbox"
          rows={rows}
          rowKey={(thread) => thread.id}
          columns={columns}
          {...(sort === null ? {} : { sort })}
          onSortRequest={(column) => {
            if (isInboxColumn(column)) {
              app.actions.sortInbox(sortInboxBy(app.getState().inboxPage.sort, column));
            }
          }}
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
          empty={
            threads === undefined
              ? ""
              : all.length > 0
                ? "No thread matches the filter"
                : EMPTY[filter]
          }
          focused={isTop && part === "table"}
          onFocusRequest={() => setPart("table")}
          active={active}
        />
      </box>
    </box>
  );
}
