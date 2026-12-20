import type { BoxRenderable } from "@opentui/core";
import { useCallback, useMemo, useRef, useState } from "react";
import type { InboxItem } from "../../core/entities/inbox.ts";
import { useAvailabilityReport } from "../commands/availability.ts";
import { filterControl } from "../commands/filter-commands.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import type { AppState, AppStore } from "../state/app-state.ts";
import {
  aboutText,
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
import { useControl, useLatest } from "../widgets/controls.ts";
import { lineWidth, oneLine } from "../widgets/cut.ts";
import { FilterBar } from "../widgets/filter-bar.tsx";
import { useScreenSize } from "../widgets/screen-size.ts";
import { type Column, Table } from "../widgets/table.tsx";
import type { Tab } from "../widgets/tabs.tsx";
import { INBOX_FILTER_LAYER, INBOX_TABLE_LAYER, INBOXES, type InboxControl } from "./commands.ts";

/** The Inbox's filters as the header's view tabs. */
export const INBOX_TABS: readonly Tab[] = INBOX_FILTERS.map((filter) => ({
  key: filter,
  label: filter === "unread" ? "Unread" : filter === "read" ? "Read" : "All",
}));

const EMPTY = {
  unread: "No unread items",
  read: "No read items",
  all: "No items",
} as const;

const WHEN_WIDTH = 10;
const SHELL_SIDES = 3;

const NO_PAGES: readonly never[] = [];

type Part = "table" | "filter";

function rowsOf(state: AppState): readonly InboxItem[] {
  const project = state.project;
  return inboxShown(project?.inboxItems ?? [], project?.pages ?? NO_PAGES, state.inboxPage);
}

/** A column's least width: its header with the sort mark beside it, which takes 2 cells. */
function headerWidth(title: string): number {
  return lineWidth(title) + 2;
}

/** The columns the Inbox draws now, which the sort key steps through. */
function shownColumns(app: AppStore): readonly InboxColumn[] {
  const { filter, sort } = app.getState().inboxPage;
  return [
    "from",
    "message",
    "about",
    ...(filter === "all" || sort?.column === "status" ? (["status"] as const) : []),
    "when",
  ];
}

/** The first non-blank line of the comment, sanitized to one line. */
function firstLineOf(item: InboxItem): string {
  for (const line of item.body.split(/\r?\n/)) {
    const clean = oneLine(line).trim();
    if (clean !== "") return clean;
  }
  return oneLine(item.body).trim();
}

function authorOf(item: InboxItem): string {
  return item.author ?? "Anonymous";
}

/**
 * The comments agents flagged for the user, newest first or in the sort's order, under a tab per
 * read state, with a text filter over them. The filters, the sort and the selected item are the app
 * state's, so a comment opened from here, another page or a refresh in between keeps them.
 */
export function InboxPage() {
  const app = useAppStore();
  const state = useAppState();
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
  const items = project?.inboxItems;
  const inboxPage = state?.inboxPage;
  const filter = inboxPage?.filter ?? "unread";
  const sort = inboxPage?.sort ?? null;
  const rows = state === undefined ? [] : rowsOf(state);
  const index = state === undefined ? -1 : inboxCursor(rows, state.inboxPage);
  const cursor = rows[index];
  useAvailabilityReport(cursor === undefined ? null : `${cursor.id} ${cursor.read !== null}`);

  const latest = useLatest({ part });

  const control = useMemo(
    (): InboxControl => ({
      cursorItem() {
        if (app === undefined) return undefined;
        const now = app.getState();
        const shown = rowsOf(now);
        const index = inboxCursor(shown, now.inboxPage);
        const item = shown[index];
        return item === undefined
          ? undefined
          : { id: item.id, about: item.about, read: item.read !== null, index };
      },
      ...filterControl({
        inFilter: () => latest.current.part === "filter",
        focus: (inFilter) => setPart(inFilter ? "filter" : "table"),
        query: () => app?.getState().inboxPage.query ?? "",
        setQuery: (query) => app?.actions.queryInbox(query),
        rows: () => (app === undefined ? 0 : rowsOf(app.getState()).length),
        move(step) {
          if (app === undefined) return false;
          const now = app.getState();
          const shown = rowsOf(now);
          if (shown.length === 0) return false;
          const at = Math.max(
            0,
            Math.min(shown.length - 1, inboxCursor(shown, now.inboxPage) + step),
          );
          const next = shown[at];
          if (next !== undefined) app.actions.selectInboxItem(next.id, at);
          return true;
        },
      }),
      hasSort: () => app !== undefined && app.getState().inboxPage.sort !== null,
      nextSort() {
        if (app === undefined) return false;
        app.actions.sortInbox(nextInboxSort(app.getState().inboxPage.sort, shownColumns(app)));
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

  const showStatus = filter === "all" || sort?.column === "status";
  const fromCap = paneWidth >= 100 ? 20 : 12;
  const aboutCap = paneWidth >= 140 ? 36 : paneWidth >= 100 ? 28 : 16;
  const pages = project?.pages ?? NO_PAGES;

  const columns = useMemo((): readonly Column<InboxItem>[] => {
    const names = new Map(pages.map((page) => [page.id, page.name]));
    const about = (item: InboxItem) => aboutText(item, names);
    const source = rows.length > 0 ? rows : (items ?? []);
    let widestFrom = headerWidth("From");
    let widestAbout = headerWidth("About");
    for (const item of source) {
      widestFrom = Math.max(widestFrom, lineWidth(authorOf(item)));
      widestAbout = Math.max(widestAbout, lineWidth(about(item)));
    }
    const unreadTone = (item: InboxItem) => (item.read === null ? undefined : "mutedText");
    const list: Column<InboxItem>[] = [
      {
        id: "from",
        title: "From",
        width: Math.min(widestFrom, fromCap),
        shrinkTo: headerWidth("From"),
        value: authorOf,
        tone: unreadTone,
      },
      {
        id: "message",
        title: "Message",
        minWidth: 18,
        shrinkTo: 12,
        value: firstLineOf,
        tone: unreadTone,
      },
      {
        id: "about",
        title: "About",
        width: Math.min(widestAbout, aboutCap),
        shrinkTo: Math.min(widestAbout, 10),
        value: about,
        tone: () => "mutedText",
      },
    ];
    if (showStatus) {
      list.push({
        id: "status",
        title: "Status",
        width: headerWidth("Status"),
        value: (item) => (item.read === null ? "Unread" : "Read"),
        tone: unreadTone,
      });
    }
    list.push({
      id: "when",
      title: "When",
      width: WHEN_WIDTH,
      value: (item) => shortLocalDate(item.created),
      tone: () => "mutedText",
    });
    return list;
  }, [pages, items, rows, showStatus, fromCap, aboutCap]);

  if (app === undefined || state === undefined || project === null) return null;
  const query = state.inboxPage.query;
  const all = inboxShown(project.inboxItems, project.pages, { ...state.inboxPage, query: "" });
  const count = inboxCount(rows.length, all.length);
  return (
    <box ref={box} flexDirection="column" flexGrow={1} flexBasis={0}>
      <FilterBar
        fieldBox={filterBox}
        value={query}
        onChange={(text) => app.actions.queryInbox(text)}
        placeholder="/ from, message, about"
        count={count}
        focused={isTop && part === "filter"}
        onFocusRequest={() => setPart("filter")}
        onSubmit={() => setPart("table")}
        active={active}
      />
      <box ref={tableBox} flexDirection="column" flexGrow={1} flexBasis={0} onSizeChange={onSize}>
        <Table
          title="Inbox"
          rows={rows}
          rowKey={(item) => item.id}
          columns={columns}
          {...(sort === null ? {} : { sort })}
          onSortRequest={(column) => {
            if (isInboxColumn(column)) {
              app.actions.sortInbox(sortInboxBy(app.getState().inboxPage.sort, column));
            }
          }}
          isChanged={(item) => state.refreshChanges.inboxItems.has(item.id)}
          cursor={cursor?.id}
          onCursorChange={(key) => {
            const id = Number(key);
            app.actions.selectInboxItem(
              id,
              rows.findIndex((item) => item.id === id),
            );
          }}
          empty={all.length > 0 ? "No item matches the filter" : EMPTY[filter]}
          focused={isTop && part === "table"}
          onFocusRequest={() => setPart("table")}
          active={active}
        />
      </box>
    </box>
  );
}
