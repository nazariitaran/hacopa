import type { Database } from "bun:sqlite";
import type { PageThreadReanchor } from "../../core/entities/comment.ts";
import type { FolderTarget, FolderTree } from "../../core/entities/folder.ts";
import {
  checkPageName,
  isPageId,
  type NewPage,
  type PageAddress,
  type PageDeletion,
  type PageRecord,
  type PageSummary,
  pageArchived,
  pageConflict,
  pageNameTaken,
  pageNotFound,
  storedBody,
} from "../../core/entities/page.ts";
import { HacopaError } from "../../core/errors.ts";
import { isEtag, newEtag, type RandomBytes } from "../../core/etag.ts";
import { isoTime } from "../../core/time.ts";
import { reanchorPageThreads } from "./comments.ts";
import { writeTransaction } from "./database.ts";
import { readFolderTree } from "./folders.ts";
import { pageNamed } from "./page-names.ts";

interface PageRow {
  id: number;
  folderId: number | null;
  name: string;
  created: number;
  updated: number;
  etag: string;
  archived: number;
}

interface BodyRow extends PageRow {
  body: string | null;
}

const COLUMNS = "id, folder_id AS folderId, name, created, updated, etag, archived";

function summaryOf(tree: FolderTree, row: PageRow): PageSummary {
  return {
    id: row.id,
    name: row.name,
    folder: row.folderId === null ? null : tree.path(row.folderId),
    created: isoTime(row.created),
    updated: isoTime(row.updated),
    etag: row.etag,
    archived: row.archived === 1,
  };
}

function recordOf(tree: FolderTree, row: BodyRow): PageRecord {
  return {
    id: row.id,
    name: row.name,
    folder: row.folderId === null ? null : tree.path(row.folderId),
    body: row.body,
    created: isoTime(row.created),
    updated: isoTime(row.updated),
    etag: row.etag,
    archived: row.archived === 1,
  };
}

/** The page's row; a page that does not exist is `not-found`. Names match in code, with `sameName`. */
function addressedRow(db: Database, page: PageAddress): PageRow {
  const id =
    typeof page === "number" ? (isPageId(page) ? page : undefined) : pageNamed(db, page)?.id;
  const row =
    id === undefined
      ? null
      : db.query<PageRow, [number]>(`SELECT ${COLUMNS} FROM page WHERE id = ?`).get(id);
  if (row === null) throw pageNotFound(page);
  return row;
}

/** The page's row, refused when the page is archived. */
function liveRow(db: Database, page: PageAddress): PageRow {
  const row = addressedRow(db, page);
  if (row.archived === 1) throw pageArchived(row.id);
  return row;
}

function readPage(db: Database, id: number): PageRecord {
  const row = db.query<BodyRow, [number]>(`SELECT ${COLUMNS}, body FROM page WHERE id = ?`).get(id);
  if (row === null) throw pageNotFound(id);
  return recordOf(readFolderTree(db), row);
}

function checkNameFree(db: Database, name: string, except?: number): void {
  const holder = pageNamed(db, name, except);
  if (holder !== undefined) throw pageNameTaken(holder.name, holder.archived === 1);
}

function checkIfEtag(ifEtag: string | undefined): void {
  if (ifEtag !== undefined && !isEtag(ifEtag)) {
    throw new HacopaError("validation", "an etag is 6 letters or digits", { rule: "etag" });
  }
}

function isUniquePageViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    error.code === "SQLITE_CONSTRAINT_UNIQUE" &&
    error.message.includes("page.name")
  );
}

/** Runs a write that sets a page name. The unique index backs up the check in code. */
function writeName<T>(db: Database, name: string, work: () => T): T {
  try {
    return writeTransaction(db, work);
  } catch (error) {
    if (isUniquePageViolation(error)) throw pageNameTaken(name);
    throw error;
  }
}

function archivedClause(includeArchived: boolean): string {
  return includeArchived ? "" : " WHERE archived = 0";
}

/**
 * The pages in tree order, without their bodies; with `folder`, those in it and below it. Without
 * `includeArchived`, only the live ones.
 */
export function listPages(
  db: Database,
  folder?: FolderTarget,
  includeArchived = false,
): PageSummary[] {
  return db.transaction(() => {
    const tree = readFolderTree(db);
    const root = folder === undefined ? null : tree.target(folder);
    const rows = db
      .query<PageRow, []>(`SELECT ${COLUMNS} FROM page${archivedClause(includeArchived)}`)
      .all();
    return tree.orderPages(rows, root).map((row) => summaryOf(tree, row));
  })();
}

/** Every page with its body, in tree order, read at one moment; the archived ones only on request. */
export function readAllPages(db: Database, includeArchived = false): PageRecord[] {
  return db.transaction(() => {
    const tree = readFolderTree(db);
    const rows = db
      .query<BodyRow, []>(`SELECT ${COLUMNS}, body FROM page${archivedClause(includeArchived)}`)
      .all();
    return tree.orderPages(rows).map((row) => recordOf(tree, row));
  })();
}

export function getPage(db: Database, page: PageAddress): PageRecord {
  return db.transaction(() => readPage(db, addressedRow(db, page).id))();
}

export function createPage(
  db: Database,
  page: NewPage,
  now: number,
  random?: RandomBytes,
): PageRecord {
  checkPageName(page.name);
  return writeName(db, page.name, () => {
    const tree = readFolderTree(db);
    const folderId = tree.target(page.folder ?? "");
    tree.checkLive(folderId);
    checkNameFree(db, page.name);
    const row = db
      .query<{ id: number }, [number | null, string, string | null, number, number, string]>(
        `INSERT INTO page (folder_id, name, body, created, updated, etag)
         VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
      )
      .get(folderId, page.name, storedBody(page.body), now, now, newEtag(undefined, random));
    if (row === null) throw new HacopaError("unexpected", "a new page got no id");
    return readPage(db, row.id);
  });
}

/**
 * Replaces the body in one statement that checks the etag: `ifEtag` when given, else the one read
 * in this transaction. The threads are re-anchored before the body is written, so a `reanchor`
 * that throws holds the write lock only for the reads.
 */
export function writePageBody(
  db: Database,
  page: PageAddress,
  body: string | null,
  now: number,
  ifEtag?: string,
  random?: RandomBytes,
  reanchor?: PageThreadReanchor,
): PageRecord {
  checkIfEtag(ifEtag);
  return writeTransaction(db, () => {
    const current = liveRow(db, page);
    const expected = ifEtag ?? current.etag;
    if (current.etag !== expected) throw pageConflict(current.id, expected, current.etag);
    if (reanchor !== undefined) reanchorPageThreads(db, current.id, reanchor);
    const updated = db.run(
      `UPDATE page SET body = ?, etag = ?, updated = max(?, updated + 1)
       WHERE id = ? AND etag = ?`,
      [storedBody(body), newEtag(current.etag, random), now, current.id, expected],
    );
    if (updated.changes === 0) throw pageConflict(current.id, expected, current.etag);
    return readPage(db, current.id);
  });
}

/** A new name equal to the current one writes nothing; one that differs only in case is a rename. */
export function renamePage(
  db: Database,
  page: PageAddress,
  newName: string,
  now: number,
  random?: RandomBytes,
): PageRecord {
  checkPageName(newName);
  return writeName(db, newName, () => {
    const current = liveRow(db, page);
    if (current.name !== newName) {
      checkNameFree(db, newName, current.id);
      db.run("UPDATE page SET name = ?, etag = ?, updated = max(?, updated + 1) WHERE id = ?", [
        newName,
        newEtag(current.etag, random),
        now,
        current.id,
      ]);
    }
    return readPage(db, current.id);
  });
}

/** Writes only the folder, so the etag and `updated` stay, as a ticket's rank move does. */
export function movePage(db: Database, page: PageAddress, folder: FolderTarget): PageRecord {
  return writeTransaction(db, () => {
    const current = liveRow(db, page);
    const tree = readFolderTree(db);
    const folderId = tree.target(folder);
    tree.checkLive(folderId);
    if (current.folderId !== folderId) {
      db.run("UPDATE page SET folder_id = ? WHERE id = ?", [folderId, current.id]);
    }
    return readPage(db, current.id);
  });
}

/**
 * Archives or unarchives the page alone. A page unarchived out of an archived folder moves to the
 * top level, since an archived folder holds only archived rows. Its etag and `updated` stay, as a
 * move leaves them.
 */
export function setPageArchived(db: Database, page: PageAddress, archived: boolean): PageRecord {
  return writeTransaction(db, () => {
    const current = addressedRow(db, page);
    const leaves =
      !archived &&
      current.folderId !== null &&
      readFolderTree(db).get(current.folderId)?.archived === true;
    const flag = archived ? 1 : 0;
    if (leaves) {
      db.run("UPDATE page SET archived = 0, folder_id = NULL WHERE id = ?", [current.id]);
    } else if (current.archived !== flag) {
      db.run("UPDATE page SET archived = ? WHERE id = ?", [flag, current.id]);
    }
    return readPage(db, current.id);
  });
}

export function deletePage(db: Database, page: PageAddress): PageDeletion {
  return writeTransaction(db, () => {
    const current = addressedRow(db, page);
    const deleted = summaryOf(readFolderTree(db), current);
    db.run("DELETE FROM page WHERE id = ?", [current.id]);
    return { deleted };
  });
}
