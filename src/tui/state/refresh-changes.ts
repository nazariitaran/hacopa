import type { PageThread, TicketComment } from "../../core/entities/comment.ts";
import type { PageSummary } from "../../core/entities/page.ts";
import type { TicketRecord } from "../../core/entities/ticket.ts";

/** Ticket comments with an id above `above` and up to `upTo`: ids only grow. */
export interface CommentIdRange {
  readonly above: number;
  readonly upTo: number;
}

/** What changed on the last manual refresh, kept in memory until the next refresh or exit. */
export interface RefreshChanges {
  /** Ticket ids that are new, have a new etag, or have a new comment. */
  readonly tickets: ReadonlySet<number>;
  /** Page ids that are new or have a new etag. */
  readonly pages: ReadonlySet<number>;
  /** Page thread ids that are new or gained a new comment. */
  readonly threads: ReadonlySet<number>;
  /** Page thread comment ids that were added since before the last refresh. */
  readonly threadComments: ReadonlySet<number>;
  /** Ticket comment ids that were added since before the last refresh. */
  readonly ticketComments: ReadonlySet<number>;
  /** Inbox item ids that are new. */
  readonly inboxItems: ReadonlySet<number>;
  /**
   * The new comments of tickets whose comments were not held at the refresh, by ticket id;
   * turned into `ticketComments` ids when those comments are read.
   */
  readonly pendingTicketComments: ReadonlyMap<number, CommentIdRange>;
}

/** Snapshot compared before and after a manual refresh. */
export interface RefreshSnapshot {
  readonly tickets: readonly TicketRecord[];
  readonly pages: readonly PageSummary[];
  /** The highest known comment id per ticket id; absent when it has none. */
  readonly lastTicketCommentIds: Readonly<Record<number, number>>;
  readonly ticketComments: ReadonlyMap<number, readonly TicketComment[]>;
  /** Known comment ids per page thread id across the project. */
  readonly threadComments: ReadonlyMap<number, ReadonlySet<number>>;
  readonly inboxItems: readonly { readonly id: number }[];
}

export const EMPTY_REFRESH_CHANGES: RefreshChanges = {
  tickets: new Set(),
  pages: new Set(),
  threads: new Set(),
  threadComments: new Set(),
  ticketComments: new Set(),
  inboxItems: new Set(),
  pendingTicketComments: new Map(),
};

/** `last` with each held comment list's highest id where it is above the one `last` has. */
export function withHeldComments(
  last: Readonly<Record<number, number>>,
  held: ReadonlyMap<number, readonly TicketComment[]>,
): Readonly<Record<number, number>> {
  let out: Record<number, number> | undefined;
  for (const [ticketId, comments] of held) {
    for (const comment of comments) {
      if (comment.id > ((out ?? last)[ticketId] ?? 0)) {
        out ??= { ...last };
        out[ticketId] = comment.id;
      }
    }
  }
  return out ?? last;
}

/** Indexes every page thread's comment ids by thread id. */
export function threadCommentMap(
  threads: readonly PageThread[],
): ReadonlyMap<number, ReadonlySet<number>> {
  const map = new Map<number, ReadonlySet<number>>();
  for (const thread of threads) {
    map.set(thread.id, new Set(thread.comments.map((comment) => comment.id)));
  }
  return map;
}

/** Compares project state before and after a manual refresh and returns what changed. */
export function diffRefresh(before: RefreshSnapshot, after: RefreshSnapshot): RefreshChanges {
  const tickets = new Set<number>();
  const pages = new Set<number>();
  const threads = new Set<number>();
  const threadComments = new Set<number>();
  const ticketComments = new Set<number>();
  const pendingTicketComments = new Map<number, CommentIdRange>();

  const beforeTickets = new Map(before.tickets.map((ticket) => [ticket.id, ticket]));
  for (const ticket of after.tickets) {
    const prev = beforeTickets.get(ticket.id);
    const above = prev === undefined ? 0 : (before.lastTicketCommentIds[ticket.id] ?? 0);
    const upTo = after.lastTicketCommentIds[ticket.id] ?? 0;
    const beforeList = prev === undefined ? undefined : before.ticketComments.get(ticket.id);
    const afterList = after.ticketComments.get(ticket.id);
    let added = upTo > above;
    if (beforeList !== undefined && afterList !== undefined) {
      // The ids alone would miss a comment that came in unseen below one the TUI added.
      const seen = new Set(beforeList.map((comment) => comment.id));
      added = false;
      for (const comment of afterList) {
        if (!seen.has(comment.id)) {
          ticketComments.add(comment.id);
          added = true;
        }
      }
    } else if (added) {
      if (afterList === undefined) pendingTicketComments.set(ticket.id, { above, upTo });
      else for (const id of idsIn(afterList, { above, upTo })) ticketComments.add(id);
    }
    if (prev === undefined || prev.etag !== ticket.etag || added) tickets.add(ticket.id);
  }

  const beforePages = new Map(before.pages.map((page) => [page.id, page]));
  for (const page of after.pages) {
    const prev = beforePages.get(page.id);
    if (prev === undefined || prev.etag !== page.etag) pages.add(page.id);
  }

  for (const [threadId, afterIds] of after.threadComments) {
    const beforeIds = before.threadComments.get(threadId);
    if (beforeIds === undefined) {
      if (afterIds.size > 0) {
        threads.add(threadId);
        for (const commentId of afterIds) threadComments.add(commentId);
      }
      continue;
    }
    for (const commentId of afterIds) {
      if (!beforeIds.has(commentId)) {
        threads.add(threadId);
        threadComments.add(commentId);
      }
    }
  }

  const knownItems = new Set(before.inboxItems.map((item) => item.id));
  const inboxItems = new Set(
    after.inboxItems.filter((item) => !knownItems.has(item.id)).map((item) => item.id),
  );

  if (
    inboxItems.size === 0 &&
    tickets.size === 0 &&
    pages.size === 0 &&
    threads.size === 0 &&
    threadComments.size === 0 &&
    ticketComments.size === 0 &&
    pendingTicketComments.size === 0
  ) {
    return EMPTY_REFRESH_CHANGES;
  }
  return {
    tickets,
    pages,
    threads,
    threadComments,
    ticketComments,
    inboxItems,
    pendingTicketComments,
  };
}

function idsIn(comments: readonly TicketComment[], range: CommentIdRange): number[] {
  return comments
    .filter((comment) => comment.id > range.above && comment.id <= range.upTo)
    .map((comment) => comment.id);
}

/**
 * Marks the comments a refresh found new on `ticketId` once they are read, returning the same
 * object when nothing was pending for it.
 */
export function resolvePendingTicketComments(
  changes: RefreshChanges,
  ticketId: number,
  comments: readonly TicketComment[],
): RefreshChanges {
  const range = changes.pendingTicketComments.get(ticketId);
  if (range === undefined) return changes;
  const pending = new Map(changes.pendingTicketComments);
  pending.delete(ticketId);
  const ticketComments = new Set(changes.ticketComments);
  for (const id of idsIn(comments, range)) ticketComments.add(id);
  return { ...changes, ticketComments, pendingTicketComments: pending };
}
