import type { BoxRenderable } from "@opentui/core";
import { useMemo, useRef } from "react";
import { isThreadDetached, type PageThread, threadQuote } from "../../core/comment.ts";
import { useAvailabilityReport } from "../commands/availability.ts";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import type { AppState } from "../state/app-state.ts";
import { pageOf } from "../state/docs.ts";
import { INBOX_FILTERS, inboxCursor, inboxRows, isInboxFilter } from "../state/inbox.ts";
import { shortLocalTime } from "../state/ticket-table.ts";
import { useControl } from "../widgets/controls.ts";
import { lineWidth } from "../widgets/cut.ts";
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

const DETACHED = "Detached";
const UPDATED_WIDTH = 16;
const MOST_PAGE_WIDTH = 24;
const MOST_AUTHOR_WIDTH = 16;

// The table is the page's one part that takes focus, so it holds it whenever the page is on top.
const KEEP_FOCUS = () => {};

function rowsOf(state: AppState): readonly PageThread[] {
  return inboxRows(state.project?.inboxThreads ?? [], state.inboxPage.filter);
}

function authorOf(thread: PageThread): string {
  return thread.comments[0]?.author ?? "Anonymous";
}

function repliesOf(thread: PageThread): number {
  return Math.max(0, thread.comments.length - 1);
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

  const columns = useMemo((): readonly Column<PageThread>[] => {
    const pageName = (thread: PageThread) =>
      project === null ? "" : (pageOf(project, thread.pageId)?.name ?? "");
    let widestPage = lineWidth("Page");
    let widestAuthor = lineWidth("Author");
    for (const thread of threads ?? []) {
      widestPage = Math.max(widestPage, lineWidth(pageName(thread)));
      widestAuthor = Math.max(widestAuthor, lineWidth(authorOf(thread)));
    }
    return [
      {
        id: "page",
        title: "Page",
        width: Math.min(widestPage, MOST_PAGE_WIDTH),
        value: pageName,
        sortable: false,
      },
      {
        id: "quote",
        title: "Quote",
        minWidth: 12,
        value: (thread) =>
          isThreadDetached(thread)
            ? `${DETACHED} ${threadQuote(thread.anchors)}`
            : threadQuote(thread.anchors),
        tone: (thread) => (isThreadDetached(thread) ? "warning" : undefined),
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
      {
        id: "status",
        title: "Status",
        width: lineWidth("Resolved"),
        value: (thread) => (thread.resolved ? "Resolved" : "Open"),
        tone: (thread) => (thread.resolved ? "mutedText" : undefined),
        sortable: false,
      },
      {
        id: "author",
        title: "Author",
        width: Math.min(widestAuthor, MOST_AUTHOR_WIDTH),
        value: authorOf,
        sortable: false,
      },
      {
        id: "updated",
        title: "Updated",
        width: UPDATED_WIDTH,
        value: (thread) => shortLocalTime(thread.updated),
        tone: () => "mutedText",
        sortable: false,
      },
    ];
  }, [project, threads]);

  if (app === undefined || state === undefined || project === null) return null;
  return (
    <box ref={box} flexDirection="column" flexGrow={1} flexBasis={0}>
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
