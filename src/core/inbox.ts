import { HacopaError } from "./errors.ts";

/** The comment an inbox item points at, with what is needed to open it. */
export type InboxAbout =
  | {
      readonly kind: "page-thread";
      readonly threadId: number;
      readonly commentId: number;
      readonly pageId: number;
      readonly pageName: string;
    }
  | { readonly kind: "ticket-comment"; readonly ticketId: number; readonly commentId: number };

/**
 * A comment an agent flagged for the user, with the comment's author and body. `read` is when the
 * user read it, `null` while it is unread. Times are ISO 8601 in UTC.
 */
export interface InboxItem {
  readonly id: number;
  readonly author: string | null;
  readonly body: string;
  readonly about: InboxAbout;
  readonly read: string | null;
  readonly created: string;
}

export const INBOX_STATUSES = ["unread", "read", "all"] as const;
export type InboxStatusFilter = (typeof INBOX_STATUSES)[number];

/** What a read mark applies to: one item, every item of a thread's comments, or of a ticket's. */
export type InboxMarkTarget =
  | { readonly item: number }
  | { readonly thread: number }
  | { readonly ticket: number };

export function checkInboxStatusFilter(status: string): InboxStatusFilter {
  const found = INBOX_STATUSES.find((s) => s === status);
  if (found !== undefined) return found;
  throw new HacopaError("validation", `an inbox status is one of: ${INBOX_STATUSES.join(", ")}`, {
    rule: "unknown-inbox-status",
    status,
    statuses: [...INBOX_STATUSES],
  });
}

/**
 * The comment a stored item points at: exactly one of its page comment and ticket comment. A row
 * with both or neither breaks the rule, so it is refused.
 */
export function checkInboxTarget(
  pageCommentId: number | null,
  ticketCommentId: number | null,
): { readonly pageCommentId: number } | { readonly ticketCommentId: number } {
  if (pageCommentId !== null && ticketCommentId === null) return { pageCommentId };
  if (pageCommentId === null && ticketCommentId !== null) return { ticketCommentId };
  throw new HacopaError(
    "validation",
    "an inbox item points at exactly one page comment or ticket comment",
    { rule: "inbox-target" },
  );
}

export function isInboxItemId(id: number): boolean {
  return Number.isSafeInteger(id) && id > 0;
}

export function inboxItemNotFound(id: number): HacopaError {
  return new HacopaError("not-found", `inbox item ${id} does not exist`, { id });
}
