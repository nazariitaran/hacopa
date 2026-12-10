import { Database } from "bun:sqlite";
import { HacopaError } from "../../core/errors.ts";
import { DEFAULT_STATUSES } from "../../core/status.ts";
import type { ProjectRecord } from "../store.ts";
import SCHEMA from "./schema.sql" with { type: "text" };

/** Raised by every change to `schema.sql`. */
export const SCHEMA_VERSION = 11;

const BUSY_TIMEOUT_MS = 5000;
const OPEN_DEADLINE_MS = 10_000;
/** `PRAGMA auto_vacuum`'s value for incremental. */
const INCREMENTAL = 2;

function isBusy(error: unknown): boolean {
  if (!(error instanceof Error) || !("code" in error) || typeof error.code !== "string") {
    return false;
  }
  return error.code.startsWith("SQLITE_BUSY") || error.code.startsWith("SQLITE_LOCKED");
}

/** The database's version stamp. */
export function userVersion(db: Database): number {
  const row = db.query<{ user_version: number }, []>("PRAGMA user_version").get();
  return row?.user_version ?? 0;
}

export function checkSchemaVersion(found: number): void {
  if (found === SCHEMA_VERSION) return;
  const versions = `the project database has schema version ${found} and this hacopa reads version ${SCHEMA_VERSION}`;
  const message =
    found > SCHEMA_VERSION
      ? `${versions}; upgrade hacopa to open it`
      : `${versions}; recreate the project to open it with this hacopa`;
  throw new HacopaError("schema-version", message, { found, expected: SCHEMA_VERSION });
}

/**
 * Opens the file and turns on WAL and foreign keys. The version is checked before anything is
 * written, so a refused database is left as it was.
 */
async function connect(path: string, create: boolean): Promise<Database> {
  const deadline = Date.now() + OPEN_DEADLINE_MS;
  for (;;) {
    let db: Database | undefined;
    try {
      db = new Database(path, { create, readwrite: true, strict: true });
      db.run(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
      const found = userVersion(db);
      if (!(create && found === 0)) checkSchemaVersion(found);
      // Only a file with no page written yet takes it, and the switch to WAL writes the first page.
      if (create) db.run("PRAGMA auto_vacuum = INCREMENTAL");
      // Several processes switching a brand-new file to WAL at once get SQLITE_BUSY, and the busy
      // timeout does not cover it, so the whole open is retried.
      const mode = db.query<{ journal_mode: string }, []>("PRAGMA journal_mode = WAL").get();
      if (mode?.journal_mode !== "wal") {
        throw new HacopaError("unexpected", "the project database could not switch to WAL mode");
      }
      db.run("PRAGMA foreign_keys = ON");
      return db;
    } catch (error) {
      db?.close();
      if (!isBusy(error) || Date.now() >= deadline) throw error;
      await Bun.sleep(5 + Math.random() * 20);
    }
  }
}

/**
 * Runs `work` in a transaction that takes the write lock at its start. Every write goes through it.
 * The version stamp is checked under the lock, so a newer hacopa that changed the file after it was
 * opened makes the write fail with `schema-version` before it writes anything.
 */
export function writeTransaction<T>(db: Database, work: () => T): T {
  return db
    .transaction(() => {
      checkSchemaVersion(userVersion(db));
      const result = work();
      reclaimFreePages(db);
      return result;
    })
    .immediate();
}

/** Free pages a write leaves for later writes to reuse, about 1 MiB. */
const FREE_PAGES_KEPT = 256;
/** Bounds the time one write spends moving pages; later writes reclaim the rest. */
const PAGES_RECLAIMED_PER_WRITE = 2048;

/**
 * Gives the free pages beyond `FREE_PAGES_KEPT` back to the file system. Only a database created
 * with `auto_vacuum` incremental can; for another one this only reads the counts.
 */
function reclaimFreePages(db: Database): void {
  const free = db.query<{ freelist_count: number }, []>("PRAGMA freelist_count").get();
  const extra = (free?.freelist_count ?? 0) - FREE_PAGES_KEPT;
  if (extra <= 0) return;
  const mode = db.query<{ auto_vacuum: number }, []>("PRAGMA auto_vacuum").get();
  if (mode?.auto_vacuum === INCREMENTAL) {
    db.run(`PRAGMA incremental_vacuum(${Math.min(extra, PAGES_RECLAIMED_PER_WRITE)})`);
  }
}

/**
 * Deletes every tag that no ticket uses. A write that takes a tag off a ticket, or deletes a ticket,
 * calls it in the same transaction.
 */
export function deleteUnusedTags(db: Database): void {
  db.run("DELETE FROM tag WHERE NOT EXISTS (SELECT 1 FROM ticket_tag WHERE tag_id = tag.id)");
}

/** The keys of the `setting` table. A key with no row has its default. */
export const SETTING = {
  projectId: "project-id",
  projectName: "project-name",
  startupPage: "startup-page",
  theme: "theme",
  hideDoneAfterDays: "hide-done-after-days",
} as const;

/** Opens an existing project database. */
export function openDatabaseFile(path: string): Promise<Database> {
  return connect(path, false);
}

/**
 * Creates the database with its schema, its version stamp, the project's id and name and the
 * default statuses in one transaction. A process that finds the database already made by another one opens it instead.
 */
export async function createDatabaseFile(path: string, project: ProjectRecord): Promise<Database> {
  const db = await connect(path, true);
  try {
    // A new file has the stamp 0 until this transaction writes it, so it skips writeTransaction's check.
    db.transaction(() => {
      const found = userVersion(db);
      if (found !== 0) {
        checkSchemaVersion(found);
        return;
      }
      db.run(SCHEMA);
      db.run(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      db.run("INSERT INTO setting (key, value) VALUES (?, ?), (?, ?)", [
        SETTING.projectId,
        project.id,
        SETTING.projectName,
        project.name,
      ]);
      const insert = db.query(
        "INSERT INTO status (name, category, position, is_fixed, is_starting) VALUES (?, ?, ?, ?, ?)",
      );
      DEFAULT_STATUSES.forEach((status, position) => {
        insert.run(
          status.name,
          status.category,
          position,
          status.isFixed ? 1 : 0,
          status.isStarting ? 1 : 0,
        );
      });
    }).immediate();
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}
