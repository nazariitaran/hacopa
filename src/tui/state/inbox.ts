import {
  type PageThread,
  THREAD_STATUSES,
  type ThreadStatusFilter,
  threadQuote,
} from "../../core/comment.ts";
import { queryTerms } from "../../core/match.ts";
import { foldName } from "../../core/names.ts";

// Pure selectors over every page's threads, which the state holds while the Inbox is on the stack.

/** The Inbox's columns, in the order it draws them and the sort key steps through them. */
export const INBOX_COLUMNS = [
  "page",
  "comment",
  "quote",
  "author",
  "replies",
  "status",
  "updated",
] as const;
export type InboxColumn = (typeof INBOX_COLUMNS)[number];

export function isInboxColumn(value: string): value is InboxColumn {
  return (INBOX_COLUMNS as readonly string[]).includes(value);
}

export interface InboxSort {
  readonly column: InboxColumn;
  readonly direction: "ascending" | "descending";
}

/**
 * The Inbox's status filter, text filter, sort and the thread under its cursor; they last while the
 * project stays open.
 */
export interface InboxPageState {
  readonly filter: ThreadStatusFilter;
  /** The words every row must hold; empty keeps every row. */
  readonly query: string;
  /** `null` is the latest change first. */
  readonly sort: InboxSort | null;
  readonly selected: number | null;
  /** The selected thread's row when it was selected, where the cursor stays once it is gone. */
  readonly index: number;
}

export const INBOX_PAGE_START: InboxPageState = {
  filter: "open",
  query: "",
  sort: null,
  selected: null,
  index: 0,
};

/** The direction a column sorts in first: the latest change and the most replies first. */
function firstDirection(column: InboxColumn): InboxSort["direction"] {
  return column === "updated" || column === "replies" ? "descending" : "ascending";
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

/** "12 of 40 threads" while the text filter hides some, else "40 threads". */
export function inboxCount(shown: number, total: number): string {
  const noun = total === 1 ? "thread" : "threads";
  return shown === total ? `${total} ${noun}` : `${shown} of ${total} ${noun}`;
}

export const INBOX_FILTERS: readonly ThreadStatusFilter[] = THREAD_STATUSES;

export function isInboxFilter(value: string): value is ThreadStatusFilter {
  return INBOX_FILTERS.some((filter) => filter === value);
}

/** The filter `step` places from `now`, wrapping at either end. */
export function stepFilter(now: ThreadStatusFilter, step: 1 | -1): ThreadStatusFilter {
  const at = INBOX_FILTERS.indexOf(now);
  const next = INBOX_FILTERS[(at + step + INBOX_FILTERS.length) % INBOX_FILTERS.length];
  return next ?? now;
}

/** The cursor's row: the selected thread's, else the row it was on; -1 with no rows. */
export function inboxCursor(rows: readonly PageThread[], page: InboxPageState): number {
  const at = page.selected === null ? -1 : rows.findIndex((thread) => thread.id === page.selected);
  return at >= 0 ? at : Math.min(page.index, rows.length - 1);
}

const rowsOf = new WeakMap<readonly PageThread[], Map<ThreadStatusFilter, readonly PageThread[]>>();

/** The threads the status filter keeps, the latest reply first, then the newest thread. */
export function inboxRows(
  threads: readonly PageThread[],
  filter: ThreadStatusFilter,
): readonly PageThread[] {
  let byFilter = rowsOf.get(threads);
  if (byFilter === undefined) {
    byFilter = new Map();
    rowsOf.set(threads, byFilter);
  }
  const kept = byFilter.get(filter);
  if (kept !== undefined) return kept;
  const rows = threads
    .filter((thread) => filter === "all" || thread.resolved === (filter === "resolved"))
    .sort((a, b) => (a.updated === b.updated ? b.id - a.id : a.updated < b.updated ? 1 : -1));
  byFilter.set(filter, rows);
  return rows;
}

/** What the rows show of a page: its name, by id. */
export type InboxPages = readonly { readonly id: number; readonly name: string }[];

type SortKey = string | number | null;

/** The quoted text without the quote marks `threadQuote()` draws around it. */
function quoteOf(thread: PageThread): string {
  return threadQuote(thread.anchors).slice(1, -1);
}

function latestOf(thread: PageThread) {
  return thread.comments.at(-1);
}

function sortKey(thread: PageThread, column: InboxColumn, names: ReadonlyMap<number, string>) {
  switch (column) {
    case "page":
      return foldName(names.get(thread.pageId) ?? "");
    case "comment":
      return foldName((latestOf(thread)?.body ?? "").trim());
    case "quote":
      return foldName(quoteOf(thread));
    case "author": {
      const author = latestOf(thread)?.author ?? null;
      return author === null ? null : foldName(author);
    }
    case "replies":
      return Math.max(0, thread.comments.length - 1);
    case "status":
      return thread.resolved ? 1 : 0;
    case "updated":
      return thread.updated;
  }
}

function compareKeys(a: string | number, b: string | number): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The threads in the sort's order, text ignoring case. A thread with no author comes last either way
 * round, and ties keep the order given.
 */
function sortThreads(
  threads: readonly PageThread[],
  sort: InboxSort | null,
  names: ReadonlyMap<number, string>,
): readonly PageThread[] {
  if (sort === null) return threads;
  const sign = sort.direction === "ascending" ? 1 : -1;
  const keyed = threads.map((thread) => ({
    thread,
    key: sortKey(thread, sort.column, names) as SortKey,
  }));
  keyed.sort((a, b) => {
    if (a.key === null || b.key === null) return a.key === b.key ? 0 : a.key === null ? 1 : -1;
    return sign * compareKeys(a.key, b.key);
  });
  return keyed.map((each) => each.thread);
}

/** Each word of the query, ignoring case, is part of the page's name, the quote, or a comment or its author. */
function matchThreads(
  threads: readonly PageThread[],
  query: string,
  names: ReadonlyMap<number, string>,
): readonly PageThread[] {
  const terms = queryTerms(query);
  if (terms.length === 0) return threads;
  return threads.filter((thread) => {
    // One field per line: a term holds no white space, so it never matches across two of them.
    const text = foldName(
      [
        names.get(thread.pageId) ?? "",
        quoteOf(thread),
        ...thread.comments.flatMap((comment) => [comment.author ?? "", comment.body]),
      ].join("\n"),
    );
    return terms.every((term) => text.includes(term));
  });
}

interface Shown {
  readonly pages: InboxPages;
  readonly filter: ThreadStatusFilter;
  readonly query: string;
  readonly sort: InboxSort | null;
  readonly rows: readonly PageThread[];
}

// The page's count asks for the rows without the text filter beside the rows with it, so two are
// kept.
const KEPT_SHOWN = 2;
const shownOf = new WeakMap<readonly PageThread[], readonly Shown[]>();

/** The rows the Inbox shows: the threads both filters keep, in the sort's order. */
export function inboxShown(
  threads: readonly PageThread[],
  pages: InboxPages,
  page: Pick<InboxPageState, "filter" | "query" | "sort">,
): readonly PageThread[] {
  const recent = shownOf.get(threads) ?? [];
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
  const rows = sortThreads(
    matchThreads(inboxRows(threads, page.filter), page.query, names),
    page.sort,
    names,
  );
  const shown = { pages, filter: page.filter, query: page.query, sort: page.sort, rows };
  shownOf.set(threads, [shown, ...recent].slice(0, KEPT_SHOWN));
  return rows;
}
