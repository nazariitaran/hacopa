import type { Database } from "bun:sqlite";
import type { PageThreadReanchor } from "../../core/comment.ts";
import { HacopaError } from "../../core/errors.ts";
import type { FolderTarget, FolderTree } from "../../core/folder.ts";
import { sameName } from "../../core/names.ts";
import {
  checkPageName,
  isPageId,
  type NewPage,
  type PageAddress,
  type PageDeletion,
  type PageRecord,
  type PageSummary,
  pageConflict,
  pageNameTaken,
  pageNotFound,
  storedBody,
} from "../../core/page.ts";
import { isEtag, isoTime, newEtag, type RandomBytes } from "../../core/ticket.ts";
import { reanchorPageThreads } from "./comments.ts";
import { writeTransaction } from "./database.ts";
import { readFolderTree } from "./folders.ts";

interface PageRow {
  id: number;
  folderId: number | null;
  name: string;
  created: number;
  updated: number;
  etag: string;
}

interface BodyRow extends PageRow {
  body: string | null;
}

const COLUMNS = "id, folder_id AS folderId, name, created, updated, etag";

function summaryOf(tree: FolderTree, row: PageRow): PageSummary {
  return {
    id: row.id,
    name: row.name,
    folder: row.folderId === null ? null : tree.path(row.folderId),
    created: isoTime(row.created),
    updated: isoTime(row.updated),
    etag: row.etag,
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
  };
}

function pageNames(db: Database): { id: number; name: string }[] {
  return db.query<{ id: number; name: string }, []>("SELECT id, name FROM page").all();
}

/** The page's row; a page that does not exist is `not-found`. Names match in code, with `sameName`. */
function addressedRow(db: Database, page: PageAddress): PageRow {
  const id =
    typeof page === "number"
      ? isPageId(page)
        ? page
        : undefined
      : pageNames(db).find((row) => sameName(row.name, page))?.id;
  const row =
    id === undefined
      ? null
      : db.query<PageRow, [number]>(`SELECT ${COLUMNS} FROM page WHERE id = ?`).get(id);
  if (row === null) throw pageNotFound(page);
  return row;
}

function readPage(db: Database, id: number): PageRecord {
  const row = db.query<BodyRow, [number]>(`SELECT ${COLUMNS}, body FROM page WHERE id = ?`).get(id);
  if (row === null) throw pageNotFound(id);
  return recordOf(readFolderTree(db), row);
}

function checkNameFree(db: Database, name: string, except?: number): void {
  const holder = pageNames(db).find((row) => row.id !== except && sameName(row.name, name));
  if (holder !== undefined) throw pageNameTaken(holder.name);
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

/** The pages in tree order, without their bodies; with `folder`, those in it and below it. */
export function listPages(db: Database, folder?: FolderTarget): PageSummary[] {
  return db.transaction(() => {
    const tree = readFolderTree(db);
    const root = folder === undefined ? null : tree.target(folder);
    const rows = db.query<PageRow, []>(`SELECT ${COLUMNS} FROM page`).all();
    return tree.orderPages(rows, root).map((row) => summaryOf(tree, row));
  })();
}

/** Every page with its body, in tree order, read at one moment. */
export function readAllPages(db: Database): PageRecord[] {
  return db.transaction(() => {
    const tree = readFolderTree(db);
    const rows = db.query<BodyRow, []>(`SELECT ${COLUMNS}, body FROM page`).all();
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
    const folderId = readFolderTree(db).target(page.folder ?? "");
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
 * in this transaction.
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
    const current = addressedRow(db, page);
    const expected = ifEtag ?? current.etag;
    const updated = db.run(
      `UPDATE page SET body = ?, etag = ?, updated = max(?, updated + 1)
       WHERE id = ? AND etag = ?`,
      [storedBody(body), newEtag(current.etag, random), now, current.id, expected],
    );
    if (updated.changes === 0) throw pageConflict(current.id, expected, current.etag);
    if (reanchor !== undefined) reanchorPageThreads(db, current.id, reanchor);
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
    const current = addressedRow(db, page);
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
    const current = addressedRow(db, page);
    const folderId = readFolderTree(db).target(folder);
    if (current.folderId !== folderId) {
      db.run("UPDATE page SET folder_id = ? WHERE id = ?", [folderId, current.id]);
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
