import type { Database, SQLQueryBindings } from "bun:sqlite";
import { pagePath } from "../../core/doc-path.ts";
import { namedStatus } from "../../core/entities/status.ts";
import type { SearchRow, SearchRowFilter } from "../../core/search-rows.ts";
import { readFolderTree } from "./folders.ts";
import { readStatuses } from "./status-rows.ts";

interface TicketRow {
  id: number;
  title: string;
  body: string | null;
  status: string;
}

interface PageRow {
  id: number;
  folderId: number | null;
  name: string;
  body: string | null;
  archived: number;
}

interface TicketCommentRow {
  id: number;
  body: string;
  ticketId: number;
  ticketTitle: string;
  status: string;
}

interface PageCommentRow {
  id: number;
  body: string;
  threadId: number;
  resolved: number;
  pageId: number;
  folderId: number | null;
  pageName: string;
  archived: number;
}

/** The SQL condition and its values for one kind of row; null when the filter leaves the kind out. */
type Clause = { readonly where: string; readonly params: SQLQueryBindings[] } | null;

function whereOf(conditions: readonly string[]): string {
  return conditions.length === 0 ? "" : ` WHERE ${conditions.join(" AND ")}`;
}

/**
 * Calls `visit` with each ticket, page, ticket comment and page comment the filter keeps, in that
 * order and each kind by id, inside one read transaction. Rows are read with `iterate()` so only
 * the current one is held; `visit` runs inside the transaction, so it must not wait on anything.
 */
export function visitSearchRows(
  db: Database,
  filter: SearchRowFilter,
  visit: (row: SearchRow) => void,
): void {
  db.transaction(() => {
    const tree = readFolderTree(db);
    const statusId =
      filter.status === undefined ? undefined : namedStatus(readStatuses(db), filter.status).id;
    const root = filter.folder === undefined ? undefined : tree.target(filter.folder);
    const scope = filter.scope;

    const ticketClause: Clause = (() => {
      if (root !== undefined) return null;
      return statusId === undefined
        ? { where: "", params: [] }
        : { where: " WHERE t.status_id = ?", params: [statusId] };
    })();
    const pageClause: Clause = (() => {
      if (statusId !== undefined) return null;
      const conditions: string[] = [];
      const params: SQLQueryBindings[] = [];
      if (filter.includeArchived !== true) conditions.push("p.archived = 0");
      if (root !== undefined && root !== null) {
        const ids = [root, ...tree.below(root).map((node) => node.id)];
        conditions.push("p.folder_id IN (SELECT value FROM json_each(?))");
        params.push(JSON.stringify(ids));
      }
      return { where: whereOf(conditions), params };
    })();
    const folderOf = (folderId: number | null) => (folderId === null ? null : tree.path(folderId));

    if (ticketClause !== null && (scope === undefined || scope === "tickets")) {
      const rows = db
        .query<TicketRow, SQLQueryBindings[]>(
          `SELECT t.id, t.title, t.description AS body, s.name AS status
           FROM ticket t JOIN status s ON s.id = t.status_id${ticketClause.where} ORDER BY t.id`,
        )
        .iterate(...ticketClause.params);
      for (const row of rows) {
        visit({ kind: "ticket", id: row.id, title: row.title, body: row.body, status: row.status });
      }
    }

    if (pageClause !== null && (scope === undefined || scope === "pages")) {
      const rows = db
        .query<PageRow, SQLQueryBindings[]>(
          `SELECT p.id, p.folder_id AS folderId, p.name, p.body, p.archived
           FROM page p${pageClause.where} ORDER BY p.id`,
        )
        .iterate(...pageClause.params);
      for (const row of rows) {
        const folder = folderOf(row.folderId);
        visit({
          kind: "page",
          id: row.id,
          title: pagePath({ name: row.name, folder }),
          body: row.body,
          folder,
          archived: row.archived === 1,
        });
      }
    }

    if (scope !== undefined && scope !== "comments") return;

    if (ticketClause !== null) {
      const rows = db
        .query<TicketCommentRow, SQLQueryBindings[]>(
          `SELECT c.id, c.body, c.ticket_id AS ticketId, t.title AS ticketTitle, s.name AS status
           FROM ticket_comment c JOIN ticket t ON t.id = c.ticket_id
           JOIN status s ON s.id = t.status_id${ticketClause.where} ORDER BY c.id`,
        )
        .iterate(...ticketClause.params);
      for (const row of rows) {
        visit({
          kind: "ticket-comment",
          id: row.id,
          body: row.body,
          ticketId: row.ticketId,
          ticketTitle: row.ticketTitle,
          status: row.status,
        });
      }
    }

    if (pageClause !== null) {
      const rows = db
        .query<PageCommentRow, SQLQueryBindings[]>(
          `SELECT c.id, c.body, c.thread_id AS threadId, th.resolved, p.id AS pageId,
             p.folder_id AS folderId, p.name AS pageName, p.archived
           FROM page_comment c JOIN page_thread th ON th.id = c.thread_id
           JOIN page p ON p.id = th.page_id${pageClause.where} ORDER BY c.id`,
        )
        .iterate(...pageClause.params);
      for (const row of rows) {
        visit({
          kind: "page-comment",
          id: row.id,
          body: row.body,
          threadId: row.threadId,
          resolved: row.resolved === 1,
          pageId: row.pageId,
          pagePath: pagePath({ name: row.pageName, folder: folderOf(row.folderId) }),
          archived: row.archived === 1,
        });
      }
    }
  })();
}
