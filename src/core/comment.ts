import { HacopaError } from "./errors.ts";
import { checkName } from "./names.ts";
import type { PageAddress } from "./page.ts";

/** One anchored quote on a page segment. `start` and `end` are string indices (`end` exclusive). */
export interface PageThreadAnchor {
  readonly segmentKey: string;
  readonly start: number;
  readonly end: number;
  readonly quote: string;
  readonly prefix: string;
  readonly suffix: string;
  readonly detached: boolean;
}

/** One reply (or opening message) in a page comment thread. Times are ISO 8601 in UTC. */
export interface PageComment {
  readonly id: number;
  readonly threadId: number;
  readonly author: string | null;
  readonly body: string;
  readonly created: string;
}

/** A quote-anchored, resolvable comment thread on a page. Times are ISO 8601 in UTC. */
export interface PageThread {
  readonly id: number;
  readonly pageId: number;
  readonly resolved: boolean;
  readonly anchors: readonly PageThreadAnchor[];
  readonly comments: readonly PageComment[];
  readonly created: string;
  readonly updated: string;
}

/** One chronological comment on a ticket. Times are ISO 8601 in UTC. */
export interface TicketComment {
  readonly id: number;
  readonly ticketId: number;
  readonly author: string | null;
  readonly body: string;
  readonly created: string;
}

export const THREAD_STATUSES = ["open", "resolved", "all"] as const;
export type ThreadStatusFilter = (typeof THREAD_STATUSES)[number];

export interface PageThreadFilter {
  readonly page?: PageAddress;
  readonly status?: ThreadStatusFilter;
}

export interface PageThreadDeletion {
  readonly deleted: PageThread;
}

export interface TicketCommentDeletion {
  readonly deleted: TicketComment;
}

export interface PageThreadReanchorResult {
  readonly threads: readonly PageThread[];
  readonly changed: boolean;
}

export type PageThreadReanchor = (threads: readonly PageThread[]) => PageThreadReanchorResult;

/** A comment body must be non-empty once trimmed; the body itself is kept as written. */
export function checkCommentBody(body: string): void {
  if (body.trim() === "") {
    throw new HacopaError("validation", "a comment body cannot be empty", {
      rule: "comment-body",
    });
  }
}

/** An author is optional; when given and non-empty, it follows the single-line name rule. */
export function checkAuthor(author: string | null | undefined): string | null {
  if (author === undefined || author === null || author === "") return null;
  checkName(author, "author", "author");
  return author;
}

/** A thread needs at least one anchor, and each anchor needs a non-empty quote and valid bounds. */
export function checkThreadAnchors(anchors: readonly PageThreadAnchor[]): void {
  if (anchors.length === 0) {
    throw new HacopaError("validation", "a comment thread needs at least one anchor", {
      rule: "thread-anchors",
    });
  }
  for (const anchor of anchors) {
    if (anchor.segmentKey.trim() === "") {
      throw new HacopaError("validation", "an anchor needs a segment key", {
        rule: "thread-anchors",
      });
    }
    if (anchor.quote.trim() === "") {
      throw new HacopaError("validation", "an anchor quote cannot be empty", {
        rule: "thread-anchors",
      });
    }
    if (
      !Number.isSafeInteger(anchor.start) ||
      !Number.isSafeInteger(anchor.end) ||
      anchor.start < 0 ||
      anchor.end <= anchor.start
    ) {
      throw new HacopaError("validation", "an anchor range must have 0 <= start < end", {
        rule: "thread-anchors",
      });
    }
    if (anchor.end - anchor.start !== anchor.quote.length) {
      throw new HacopaError("validation", "an anchor range length must match its quote length", {
        rule: "thread-anchors",
      });
    }
  }
}

export function checkThreadStatusFilter(status: string): ThreadStatusFilter {
  const found = THREAD_STATUSES.find((s) => s === status);
  if (found !== undefined) return found;
  throw new HacopaError("validation", `a thread status is one of: ${THREAD_STATUSES.join(", ")}`, {
    rule: "unknown-thread-status",
    status,
    statuses: [...THREAD_STATUSES],
  });
}

export function isThreadId(id: number): boolean {
  return Number.isSafeInteger(id) && id > 0;
}

export function isCommentId(id: number): boolean {
  return Number.isSafeInteger(id) && id > 0;
}

export function threadNotFound(id: number): HacopaError {
  return new HacopaError("not-found", `thread ${id} does not exist`, { id });
}

export function ticketCommentNotFound(id: number): HacopaError {
  return new HacopaError("not-found", `ticket comment ${id} does not exist`, { id });
}
