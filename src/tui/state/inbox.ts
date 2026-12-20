import {
  INBOX_STATUSES,
  type InboxItem,
  type InboxStatusFilter,
} from "../../core/entities/inbox.ts";
import { queryTerms } from "../../core/match.ts";
import { foldName } from "../../core/names.ts";
import { filterCount } from "./filter.ts";

// Pure selectors over the inbox items the state holds.

/** The Inbox's columns, in the order it draws them and the sort key steps through them. */
export const INBOX_COLUMNS = ["from", "message", "about", "status", "when"] as const;
export type InboxColumn = (typeof INBOX_COLUMNS)[number];

export function isInboxColumn(value: string): value is InboxColumn {
  return (INBOX_COLUMNS as readonly string[]).includes(value);
}

export interface InboxSort {
  readonly column: InboxColumn;
  readonly direction: "ascending" | "descending";
}

/**
 * The Inbox's status filter, text filter, sort and the item under its cursor; they last while the
 * project stays open.
 */
export interface InboxPageState {
  readonly filter: InboxStatusFilter;
  /** The words every row must hold; empty keeps every row. */
  readonly query: string;
  /** `null` is the newest first. */
  readonly sort: InboxSort | null;
  readonly selected: number | null;
  /** The selected item's row when it was selected, where the cursor stays once it is gone. */
  readonly index: number;
}

export const INBOX_PAGE_START: InboxPageState = {
  filter: "unread",
  query: "",
  sort: null,
  selected: null,
  index: 0,
};

/** The direction a column sorts in first: the newest first. */
function firstDirection(column: InboxColumn): InboxSort["direction"] {
  return column === "when" ? "descending" : "ascending";
}

/** A click on a column's header: the sorted column turns round, another sorts in its first direction. */
export function sortInboxBy(sort: InboxSort | null, column: InboxColumn): InboxSort {
  if (sort?.column === column) {
    return { column, direction: sort.direction === "ascending" ? "descending" : "ascending" };
  }
  return { column, direction: firstDirection(column) };
}

/** The next of `columns` in turn, each in its first direction; after the last, no sort again. */
export function nextInboxSort(
  sort: InboxSort | null,
  columns: readonly InboxColumn[],
): InboxSort | null {
  const start = sort === null ? 0 : INBOX_COLUMNS.indexOf(sort.column) + 1;
  const column = INBOX_COLUMNS.slice(start).find((each) => columns.includes(each));
  return column === undefined ? null : { column, direction: firstDirection(column) };
}

/** The same column the other way round; the default order has no other way. */
export function reverseInboxSort(sort: InboxSort | null): InboxSort | null {
  return sort === null ? null : sortInboxBy(sort, sort.column);
}

/** "12 of 40 items" while the text filter hides some, else "40 items". */
export function inboxCount(shown: number, total: number): string {
  return filterCount(shown, total, ["item", "items"]);
}

export const INBOX_FILTERS: readonly InboxStatusFilter[] = INBOX_STATUSES;

export function isInboxFilter(value: string): value is InboxStatusFilter {
  return INBOX_FILTERS.some((filter) => filter === value);
}

/** The filter `step` places from `now`, wrapping at either end. */
export function stepFilter(now: InboxStatusFilter, step: 1 | -1): InboxStatusFilter {
  const at = INBOX_FILTERS.indexOf(now);
  const next = INBOX_FILTERS[(at + step + INBOX_FILTERS.length) % INBOX_FILTERS.length];
  return next ?? now;
}

/** How many items are unread: the count the Inbox's tab shows. */
export function unreadCount(items: readonly InboxItem[]): number {
  let count = 0;
  for (const item of items) if (item.read === null) count += 1;
  return count;
}

/** Whether an unread item is on one of the thread's comments, or the ticket's. */
export function hasUnread(
  items: readonly InboxItem[],
  target: { readonly thread: number } | { readonly ticket: number },
): boolean {
  return items.some(
    (item) =>
      item.read === null &&
      ("thread" in target
        ? item.about.kind === "page-thread" && item.about.threadId === target.thread
        : item.about.kind === "ticket-comment" && item.about.ticketId === target.ticket),
  );
}

/** The cursor's row: the selected item's, else the row it was on; -1 with no rows. */
export function inboxCursor(rows: readonly InboxItem[], page: InboxPageState): number {
  const at = page.selected === null ? -1 : rows.findIndex((item) => item.id === page.selected);
  return at >= 0 ? at : Math.min(page.index, rows.length - 1);
}

/** What the rows show of a page: its name now, by id. */
export type InboxPages = readonly { readonly id: number; readonly name: string }[];

/** What an item is about: its page's name as the state holds it, or its ticket as `#12`. */
export function aboutText(item: InboxItem, names: ReadonlyMap<number, string>): string {
  return item.about.kind === "page-thread"
    ? (names.get(item.about.pageId) ?? item.about.pageName)
    : `#${item.about.ticketId}`;
}

type SortKey = string | number | null;

function sortKey(item: InboxItem, column: InboxColumn, names: ReadonlyMap<number, string>) {
  switch (column) {
    case "from":
      return item.author === null ? null : foldName(item.author);
    case "message":
      return foldName(item.body.trim());
    case "about":
      return foldName(aboutText(item, names));
    case "status":
      return item.read === null ? 0 : 1;
    case "when":
      return item.created;
  }
}

function compareKeys(a: string | number, b: string | number): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The items in the sort's order, text ignoring case. An item with no author comes last either way
 * round, and ties keep the order given.
 */
function sortItems(
  items: readonly InboxItem[],
  sort: InboxSort | null,
  names: ReadonlyMap<number, string>,
): readonly InboxItem[] {
  if (sort === null) return items;
  const sign = sort.direction === "ascending" ? 1 : -1;
  const keyed = items.map((item) => ({ item, key: sortKey(item, sort.column, names) as SortKey }));
  keyed.sort((a, b) => {
    if (a.key === null || b.key === null) return a.key === b.key ? 0 : a.key === null ? 1 : -1;
    return sign * compareKeys(a.key, b.key);
  });
  return keyed.map((each) => each.item);
}

/** Each word of the query, ignoring case, is part of the author, the comment or what it is about. */
function matchItems(
  items: readonly InboxItem[],
  query: string,
  names: ReadonlyMap<number, string>,
): readonly InboxItem[] {
  const terms = queryTerms(query);
  if (terms.length === 0) return items;
  return items.filter((item) => {
    // One field per line: a term holds no white space, so it never matches across two of them.
    const text = foldName([item.author ?? "", item.body, aboutText(item, names)].join("\n"));
    return terms.every((term) => text.includes(term));
  });
}

interface Shown {
  readonly pages: InboxPages;
  readonly filter: InboxStatusFilter;
  readonly query: string;
  readonly sort: InboxSort | null;
  readonly rows: readonly InboxItem[];
}

// The page's count asks for the rows without the text filter beside the rows with it, so two are
// kept.
const KEPT_SHOWN = 2;
const shownOf = new WeakMap<readonly InboxItem[], readonly Shown[]>();

/** The rows the Inbox shows: the items both filters keep, newest first or in the sort's order. */
export function inboxShown(
  items: readonly InboxItem[],
  pages: InboxPages,
  page: Pick<InboxPageState, "filter" | "query" | "sort">,
): readonly InboxItem[] {
  const recent = shownOf.get(items) ?? [];
  const kept = recent.find(
    (each) =>
      each.pages === pages &&
      each.filter === page.filter &&
      each.query === page.query &&
      each.sort?.column === page.sort?.column &&
      each.sort?.direction === page.sort?.direction,
  );
  if (kept !== undefined) return kept.rows;
  const names = new Map(pages.map((each) => [each.id, each.name]));
  const byStatus = items.filter(
    (item) => page.filter === "all" || (item.read === null) === (page.filter === "unread"),
  );
  const rows = sortItems(matchItems(byStatus, page.query, names), page.sort, names);
  const shown = { pages, filter: page.filter, query: page.query, sort: page.sort, rows };
  shownOf.set(items, [shown, ...recent].slice(0, KEPT_SHOWN));
  return rows;
}
