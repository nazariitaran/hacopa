import { type PageThread, THREAD_STATUSES, type ThreadStatusFilter } from "../../core/comment.ts";

// Pure selectors over every page's threads, which the state holds while the Inbox is on the stack.

/** The Inbox's filter and the thread under its cursor; they last while the project stays open. */
export interface InboxPageState {
  readonly filter: ThreadStatusFilter;
  readonly selected: number | null;
  /** The selected thread's row when it was selected, where the cursor stays once it is gone. */
  readonly index: number;
}

export const INBOX_PAGE_START: InboxPageState = { filter: "open", selected: null, index: 0 };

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

/** The threads the filter keeps, the latest reply first, then the newest thread. */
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
