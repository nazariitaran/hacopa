import type { Database, SQLQueryBindings } from "bun:sqlite";
import {
  checkAuthor,
  checkCommentBody,
  checkThreadAnchors,
  checkThreadStatusFilter,
  isCommentId,
  isThreadId,
  type PageComment,
  type PageThread,
  type PageThreadAnchor,
  type PageThreadDeletion,
  type PageThreadFilter,
  type PageThreadReanchor,
  type TicketComment,
  type TicketCommentDeletion,
  threadNotFound,
  ticketCommentNotFound,
} from "../../core/entities/comment.ts";
import {
  isPageId,
  type PageAddress,
  pageArchived,
  pageNotFound,
} from "../../core/entities/page.ts";
import { isTicketId, ticketNotFound } from "../../core/entities/ticket.ts";
import { HacopaError } from "../../core/errors.ts";
import { isoTime } from "../../core/time.ts";
import { writeTransaction } from "./database.ts";
import { flagPageComment, flagTicketComment } from "./inbox.ts";
import { pageNamed } from "./page-names.ts";

interface ThreadRow {
  id: number;
  pageId: number;
  resolved: number;
  created: number;
  updated: number;
}

interface AnchorRow {
  threadId: number;
  segmentKey: string;
  start: number;
  end: number;
  quote: string;
  prefix: string;
  suffix: string;
  detached: number;
}

interface PageCommentRow {
  id: number;
  threadId: number;
  author: string | null;
  body: string;
  created: number;
}

interface TicketCommentRow {
  id: number;
  ticketId: number;
  author: string | null;
  body: string;
  created: number;
}

const THREAD_COLUMNS = "id, page_id AS pageId, resolved, created, updated";
const ANCHOR_COLUMNS =
  "thread_id AS threadId, segment_key AS segmentKey, start, end, quote, prefix, suffix, detached";
const PAGE_COMMENT_COLUMNS = "id, thread_id AS threadId, author, body, created";
const TICKET_COMMENT_COLUMNS = "id, ticket_id AS ticketId, author, body, created";

function toAnchor(row: AnchorRow): PageThreadAnchor {
  return {
    segmentKey: row.segmentKey,
    start: row.start,
    end: row.end,
    quote: row.quote,
    prefix: row.prefix,
    suffix: row.suffix,
    detached: row.detached !== 0,
  };
}

function toPageComment(row: PageCommentRow): PageComment {
  return {
    id: row.id,
    threadId: row.threadId,
    author: row.author,
    body: row.body,
    created: isoTime(row.created),
  };
}

function toTicketComment(row: TicketCommentRow): TicketComment {
  return {
    id: row.id,
    ticketId: row.ticketId,
    author: row.author,
    body: row.body,
    created: isoTime(row.created),
  };
}

function findPageId(db: Database, page: PageAddress): number | undefined {
  if (typeof page === "number") {
    if (!isPageId(page)) return undefined;
    const row = db.query<{ id: number }, [number]>("SELECT id FROM page WHERE id = ?").get(page);
    return row?.id;
  }
  return pageNamed(db, page)?.id;
}

function addressedPageId(db: Database, page: PageAddress): number {
  const id = findPageId(db, page);
  if (id === undefined) throw pageNotFound(page);
  return id;
}

/** The page's id, refused when the page is archived: its threads can be read and nothing else. */
function livePageId(db: Database, page: PageAddress): number {
  const id = addressedPageId(db, page);
  checkPageLive(db, id);
  return id;
}

function checkPageLive(db: Database, pageId: number): void {
  const row = db
    .query<{ archived: number }, [number]>("SELECT archived FROM page WHERE id = ?")
    .get(pageId);
  if (row?.archived === 1) throw pageArchived(pageId);
}

/** The thread's page id; a thread that does not exist is `not-found`. */
function threadPageId(db: Database, id: number): number {
  const row = db
    .query<{ pageId: number }, [number]>("SELECT page_id AS pageId FROM page_thread WHERE id = ?")
    .get(id);
  if (row === null) throw threadNotFound(id);
  return row.pageId;
}

function requireTicket(db: Database, ticketId: number): void {
  if (!isTicketId(ticketId)) throw ticketNotFound(ticketId);
  const row = db
    .query<{ id: number }, [number]>("SELECT id FROM ticket WHERE id = ?")
    .get(ticketId);
  if (row === null) throw ticketNotFound(ticketId);
}

const ID_CHUNK_SIZE = 500;

function assembleThreads(db: Database, rows: readonly ThreadRow[]): PageThread[] {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const anchorsByThread = new Map<number, PageThreadAnchor[]>();
  const commentsByThread = new Map<number, PageComment[]>();

  for (let offset = 0; offset < ids.length; offset += ID_CHUNK_SIZE) {
    const chunk = ids.slice(offset, offset + ID_CHUNK_SIZE);
    const placeholders = chunk.map(() => "?").join(", ");

    const anchorRows = db
      .query<AnchorRow, number[]>(
        `SELECT ${ANCHOR_COLUMNS} FROM page_thread_anchor
         WHERE thread_id IN (${placeholders}) ORDER BY thread_id ASC, position ASC`,
      )
      .all(...chunk);
    for (const row of anchorRows) {
      const list = anchorsByThread.get(row.threadId);
      const anchor = toAnchor(row);
      if (list === undefined) anchorsByThread.set(row.threadId, [anchor]);
      else list.push(anchor);
    }

    const commentRows = db
      .query<PageCommentRow, number[]>(
        `SELECT ${PAGE_COMMENT_COLUMNS} FROM page_comment
         WHERE thread_id IN (${placeholders}) ORDER BY thread_id ASC, id ASC`,
      )
      .all(...chunk);
    for (const row of commentRows) {
      const list = commentsByThread.get(row.threadId);
      const comment = toPageComment(row);
      if (list === undefined) commentsByThread.set(row.threadId, [comment]);
      else list.push(comment);
    }
  }

  return rows.map((row) => ({
    id: row.id,
    pageId: row.pageId,
    resolved: row.resolved !== 0,
    anchors: anchorsByThread.get(row.id) ?? [],
    comments: commentsByThread.get(row.id) ?? [],
    created: isoTime(row.created),
    updated: isoTime(row.updated),
  }));
}

function readThread(db: Database, id: number): PageThread {
  const row = db
    .query<ThreadRow, [number]>(`SELECT ${THREAD_COLUMNS} FROM page_thread WHERE id = ?`)
    .get(id);
  if (row === null) throw threadNotFound(id);
  const [thread] = assembleThreads(db, [row]);
  if (thread === undefined) throw threadNotFound(id);
  return thread;
}

function insertAnchors(db: Database, threadId: number, anchors: readonly PageThreadAnchor[]): void {
  const insert = db.query(
    `INSERT INTO page_thread_anchor
       (thread_id, position, segment_key, start, end, quote, prefix, suffix, detached)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  anchors.forEach((anchor, position) => {
    insert.run(
      threadId,
      position,
      anchor.segmentKey,
      anchor.start,
      anchor.end,
      anchor.quote,
      anchor.prefix,
      anchor.suffix,
      anchor.detached ? 1 : 0,
    );
  });
}

function insertPageComment(
  db: Database,
  threadId: number,
  body: string,
  author: string | null,
  now: number,
  inbox: boolean,
): void {
  const row = db
    .query<{ id: number }, [number, string | null, string, number]>(
      "INSERT INTO page_comment (thread_id, author, body, created) VALUES (?, ?, ?, ?) RETURNING id",
    )
    .get(threadId, author, body, now);
  if (row === null) throw new HacopaError("unexpected", "a new page comment got no id");
  if (inbox) flagPageComment(db, row.id, now);
}

/**
 * Re-anchors all threads on `pageId` inside the caller's write transaction. Only threads whose
 * object reference changed in `reanchor`'s output have their anchor rows rewritten; `page_thread`
 * rows (including `updated`) are never touched.
 */
export function reanchorPageThreads(
  db: Database,
  pageId: number,
  reanchor: PageThreadReanchor,
): void {
  const rows = db
    .query<ThreadRow, [number]>(
      `SELECT ${THREAD_COLUMNS} FROM page_thread WHERE page_id = ? ORDER BY created ASC, id ASC`,
    )
    .all(pageId);
  if (rows.length === 0) return;
  const threads = assembleThreads(db, rows);
  const result = reanchor(threads);
  if (!result.changed) return;
  const remove = db.query("DELETE FROM page_thread_anchor WHERE thread_id = ?");
  for (let i = 0; i < threads.length; i++) {
    const prev = threads[i];
    const next = result.threads[i];
    if (prev === undefined || next === undefined || next === prev) continue;
    remove.run(prev.id);
    insertAnchors(db, prev.id, next.anchors);
  }
}

export function listPageThreads(db: Database, filter?: PageThreadFilter): PageThread[] {
  const status = filter?.status === undefined ? "all" : checkThreadStatusFilter(filter.status);
  return db.transaction(() => {
    const clauses: string[] = [];
    const params: SQLQueryBindings[] = [];
    if (filter?.page !== undefined) {
      clauses.push("page_id = ?");
      params.push(addressedPageId(db, filter.page));
    } else if (filter?.includeArchived !== true) {
      clauses.push("page_id IN (SELECT id FROM page WHERE archived = 0)");
    }
    if (status === "open") clauses.push("resolved = 0");
    else if (status === "resolved") clauses.push("resolved = 1");
    const where = clauses.length === 0 ? "" : ` WHERE ${clauses.join(" AND ")}`;
    const rows = db
      .query<ThreadRow, SQLQueryBindings[]>(
        `SELECT ${THREAD_COLUMNS} FROM page_thread${where} ORDER BY created ASC, id ASC`,
      )
      .all(...params);
    return assembleThreads(db, rows);
  })();
}

export function getPageThread(db: Database, id: number): PageThread {
  if (!isThreadId(id)) throw threadNotFound(id);
  return db.transaction(() => readThread(db, id))();
}

export function createPageThread(
  db: Database,
  page: PageAddress,
  anchors: readonly PageThreadAnchor[],
  body: string,
  author: string | null,
  now: number,
  inbox = false,
): PageThread {
  checkThreadAnchors(anchors);
  checkCommentBody(body);
  const checkedAuthor = checkAuthor(author);
  return writeTransaction(db, () => {
    const pageId = livePageId(db, page);
    const row = db
      .query<{ id: number }, [number, number, number]>(
        `INSERT INTO page_thread (page_id, resolved, created, updated)
         VALUES (?, 0, ?, ?) RETURNING id`,
      )
      .get(pageId, now, now);
    if (row === null) throw new HacopaError("unexpected", "a new page thread got no id");
    insertAnchors(db, row.id, anchors);
    insertPageComment(db, row.id, body, checkedAuthor, now, inbox);
    return readThread(db, row.id);
  });
}

export function replyToPageThread(
  db: Database,
  id: number,
  body: string,
  author: string | null,
  now: number,
  inbox = false,
): PageThread {
  checkCommentBody(body);
  const checkedAuthor = checkAuthor(author);
  if (!isThreadId(id)) throw threadNotFound(id);
  return writeTransaction(db, () => {
    checkPageLive(db, threadPageId(db, id));
    insertPageComment(db, id, body, checkedAuthor, now, inbox);
    db.run("UPDATE page_thread SET updated = max(?, updated + 1) WHERE id = ?", [now, id]);
    return readThread(db, id);
  });
}

export function setPageThreadResolved(
  db: Database,
  id: number,
  resolved: boolean,
  now: number,
): PageThread {
  if (!isThreadId(id)) throw threadNotFound(id);
  return writeTransaction(db, () => {
    const existing = db
      .query<{ id: number; resolved: number; pageId: number }, [number]>(
        "SELECT id, resolved, page_id AS pageId FROM page_thread WHERE id = ?",
      )
      .get(id);
    if (existing === null) throw threadNotFound(id);
    checkPageLive(db, existing.pageId);
    const next = resolved ? 1 : 0;
    if (existing.resolved !== next) {
      db.run("UPDATE page_thread SET resolved = ?, updated = max(?, updated + 1) WHERE id = ?", [
        next,
        now,
        id,
      ]);
    }
    return readThread(db, id);
  });
}

export function deletePageThread(db: Database, id: number): PageThreadDeletion {
  if (!isThreadId(id)) throw threadNotFound(id);
  return writeTransaction(db, () => {
    const deleted = readThread(db, id);
    checkPageLive(db, deleted.pageId);
    db.run("DELETE FROM page_thread WHERE id = ?", [id]);
    return { deleted };
  });
}

export function countOpenPageThreads(db: Database): Record<number, number> {
  const rows = db
    .query<{ pageId: number; count: number }, []>(
      "SELECT page_id AS pageId, count(*) AS count FROM page_thread WHERE resolved = 0 GROUP BY page_id",
    )
    .all();
  const counts: Record<number, number> = {};
  for (const row of rows) counts[row.pageId] = row.count;
  return counts;
}

export function countOpenThreadsOnPage(db: Database, pageId: number): number {
  const row = db
    .query<{ count: number }, [number]>(
      "SELECT count(*) AS count FROM page_thread WHERE page_id = ? AND resolved = 0",
    )
    .get(pageId);
  return row?.count ?? 0;
}

export function listTicketComments(db: Database, ticketId: number): TicketComment[] {
  return db.transaction(() => {
    requireTicket(db, ticketId);
    const rows = db
      .query<TicketCommentRow, [number]>(
        `SELECT ${TICKET_COMMENT_COLUMNS} FROM ticket_comment WHERE ticket_id = ? ORDER BY id ASC`,
      )
      .all(ticketId);
    return rows.map(toTicketComment);
  })();
}

export function addTicketComment(
  db: Database,
  ticketId: number,
  body: string,
  author: string | null,
  now: number,
  inbox = false,
): TicketComment {
  checkCommentBody(body);
  const checkedAuthor = checkAuthor(author);
  if (!isTicketId(ticketId)) throw ticketNotFound(ticketId);
  return writeTransaction(db, () => {
    requireTicket(db, ticketId);
    const row = db
      .query<TicketCommentRow, [number, string | null, string, number]>(
        `INSERT INTO ticket_comment (ticket_id, author, body, created)
         VALUES (?, ?, ?, ?) RETURNING ${TICKET_COMMENT_COLUMNS}`,
      )
      .get(ticketId, checkedAuthor, body, now);
    if (row === null) throw new HacopaError("unexpected", "a new ticket comment got no id");
    if (inbox) flagTicketComment(db, row.id, now);
    return toTicketComment(row);
  });
}

export function deleteTicketComment(db: Database, id: number): TicketCommentDeletion {
  if (!isCommentId(id)) throw ticketCommentNotFound(id);
  return writeTransaction(db, () => {
    const row = db
      .query<TicketCommentRow, [number]>(
        `SELECT ${TICKET_COMMENT_COLUMNS} FROM ticket_comment WHERE id = ?`,
      )
      .get(id);
    if (row === null) throw ticketCommentNotFound(id);
    db.run("DELETE FROM ticket_comment WHERE id = ?", [id]);
    return { deleted: toTicketComment(row) };
  });
}

export function countTicketComments(db: Database, ticketId: number): number {
  return db.transaction(() => {
    requireTicket(db, ticketId);
    const row = db
      .query<{ count: number }, [number]>(
        "SELECT count(*) AS count FROM ticket_comment WHERE ticket_id = ?",
      )
      .get(ticketId);
    return row?.count ?? 0;
  })();
}

export function lastTicketCommentIds(db: Database): Record<number, number> {
  const rows = db
    .query<{ ticketId: number; last: number }, []>(
      "SELECT ticket_id AS ticketId, max(id) AS last FROM ticket_comment GROUP BY ticket_id",
    )
    .all();
  const last: Record<number, number> = {};
  for (const row of rows) last[row.ticketId] = row.last;
  return last;
}
