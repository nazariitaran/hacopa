import type { Database, SQLQueryBindings } from "bun:sqlite";
import {
  checkInboxStatusFilter,
  checkInboxTarget,
  type InboxAbout,
  type InboxItem,
  type InboxMarkTarget,
  type InboxStatusFilter,
  inboxItemNotFound,
  isInboxItemId,
} from "../../core/entities/inbox.ts";
import { isoTime } from "../../core/time.ts";
import { writeTransaction } from "./database.ts";

interface ItemRow {
  id: number;
  read: number | null;
  created: number;
  pageCommentId: number | null;
  threadId: number | null;
  pageId: number | null;
  pageName: string | null;
  ticketCommentId: number | null;
  ticketId: number | null;
  author: string | null;
  body: string;
}

// The comment's author and body come from whichever of the two comments the item points at. Items
// on archived pages are left out: the page's threads can be read and nothing else.
const ITEM_QUERY = `
  SELECT i.id, i.read, i.created,
         i.page_comment_id AS pageCommentId, pc.thread_id AS threadId,
         t.page_id AS pageId, p.name AS pageName,
         i.ticket_comment_id AS ticketCommentId, tc.ticket_id AS ticketId,
         coalesce(pc.author, tc.author) AS author, coalesce(pc.body, tc.body) AS body
  FROM inbox_item i
  LEFT JOIN page_comment pc ON pc.id = i.page_comment_id
  LEFT JOIN page_thread t ON t.id = pc.thread_id
  LEFT JOIN page p ON p.id = t.page_id
  LEFT JOIN ticket_comment tc ON tc.id = i.ticket_comment_id
  WHERE (p.archived IS NULL OR p.archived = 0)`;

function aboutOf(row: ItemRow): InboxAbout {
  const target = checkInboxTarget(row.pageCommentId, row.ticketCommentId);
  if ("pageCommentId" in target) {
    return {
      kind: "page-thread",
      threadId: row.threadId ?? 0,
      commentId: target.pageCommentId,
      pageId: row.pageId ?? 0,
      pageName: row.pageName ?? "",
    };
  }
  return { kind: "ticket-comment", ticketId: row.ticketId ?? 0, commentId: target.ticketCommentId };
}

function toItem(row: ItemRow): InboxItem {
  return {
    id: row.id,
    author: row.author,
    body: row.body,
    about: aboutOf(row),
    read: row.read === null ? null : isoTime(row.read),
    created: isoTime(row.created),
  };
}

/** Flags a page comment for the user, inside the caller's write transaction. */
export function flagPageComment(db: Database, commentId: number, now: number): void {
  db.run("INSERT INTO inbox_item (page_comment_id, created) VALUES (?, ?)", [commentId, now]);
}

/** Flags a ticket comment for the user, inside the caller's write transaction. */
export function flagTicketComment(db: Database, commentId: number, now: number): void {
  db.run("INSERT INTO inbox_item (ticket_comment_id, created) VALUES (?, ?)", [commentId, now]);
}

export function listInboxItems(db: Database, status: InboxStatusFilter = "all"): InboxItem[] {
  const checked = checkInboxStatusFilter(status);
  const read =
    checked === "unread"
      ? " AND i.read IS NULL"
      : checked === "read"
        ? " AND i.read IS NOT NULL"
        : "";
  return db
    .query<ItemRow, []>(`${ITEM_QUERY}${read} ORDER BY i.created DESC, i.id DESC`)
    .all()
    .map(toItem);
}

/**
 * Marks the target's items read at `now`, or unread. An item already marked keeps its time, so a
 * mark changes only the items it turns over; returns how many it did.
 */
export function markInboxItems(
  db: Database,
  target: InboxMarkTarget,
  read: boolean,
  now: number,
): number {
  let where: string;
  let id: number;
  if ("item" in target) {
    if (!isInboxItemId(target.item)) throw inboxItemNotFound(target.item);
    where = "id = ?";
    id = target.item;
  } else if ("thread" in target) {
    where = "page_comment_id IN (SELECT id FROM page_comment WHERE thread_id = ?)";
    id = target.thread;
  } else {
    where = "ticket_comment_id IN (SELECT id FROM ticket_comment WHERE ticket_id = ?)";
    id = target.ticket;
  }
  return writeTransaction(db, () => {
    if ("item" in target) {
      const found = db
        .query<{ id: number }, [number]>("SELECT id FROM inbox_item WHERE id = ?")
        .get(id);
      if (found === null) throw inboxItemNotFound(id);
    }
    const params: SQLQueryBindings[] = read ? [now, id] : [id];
    const result = read
      ? db.run(`UPDATE inbox_item SET read = ? WHERE read IS NULL AND ${where}`, params)
      : db.run(`UPDATE inbox_item SET read = NULL WHERE read IS NOT NULL AND ${where}`, params);
    return result.changes;
  });
}
