import { Database } from "bun:sqlite";
import type { ProjectRecord } from "../../core/entities/project.ts";
import { DEFAULT_STATUSES } from "../../core/entities/status.ts";
import { HacopaError } from "../../core/errors.ts";
import { writeFileAtomically } from "../atomic-file.ts";
import { migrationCopyPath } from "../paths.ts";
import { BASELINE_VERSION, latestVersion, MIGRATIONS, type Migration } from "./migrations.ts";
import SCHEMA from "./schema.sql" with { type: "text" };

/** The version this hacopa reads and writes: the baseline's, raised by each migration. */
export const SCHEMA_VERSION = latestVersion(MIGRATIONS);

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

/**
 * Fails with `schema-version` unless `found` is `expected`. An older stamp met after the open, as
 * from a copy put back, is updated by opening the database again.
 */
export function checkSchemaVersion(found: number, expected = SCHEMA_VERSION): void {
  if (found === expected) return;
  const versions = `the project database has schema version ${found} and this hacopa reads version ${expected}`;
  let advice: string;
  if (found > expected) advice = "upgrade hacopa to open it, or restart it if it was upgraded";
  else if (found >= BASELINE_VERSION) advice = "restart hacopa to update it";
  else advice = "recreate the project to open it with this hacopa";
  throw new HacopaError("schema-version", `${versions}; ${advice}`, { found, expected });
}

/**
 * The database's bytes as one file. The header's format bytes change from WAL to the rollback
 * journal, so the copy opens without a `-wal` file beside it, read-only too.
 */
function standaloneImage(db: Database): Uint8Array {
  const image = db.serialize();
  image[18] = 1;
  image[19] = 1;
  return image;
}

/**
 * Whether a foreign key names a table the database does not have. `foreign_key_check` passes such a
 * key while no row uses it, and the first insert that does fails.
 */
function hasMissingParentTable(db: Database): boolean {
  const missing = db
    .query(
      `SELECT 1 FROM sqlite_schema s, pragma_foreign_key_list(s.name) f
       WHERE s.type = 'table'
         AND NOT EXISTS (SELECT 1 FROM sqlite_schema p WHERE p.type = 'table' AND lower(p.name) = lower(f."table"))
       LIMIT 1`,
    )
    .get();
  return missing !== null;
}

function canMigrate(found: number, target: number): boolean {
  return found >= BASELINE_VERSION && found < target;
}

/**
 * Brings an older database up to the last version of `migrations`, under the write lock and in one
 * transaction: a copy of the file as it is, then each step and its version stamp. A failure rolls
 * every step back and keeps the copy. When another process has migrated it first, nothing happens.
 */
export function migrateDatabase(
  db: Database,
  path: string,
  migrations: readonly Migration[] = MIGRATIONS,
  now: number = Date.now(),
): void {
  const target = latestVersion(migrations);
  let found = 0;
  let copy: string | undefined;
  let step = 0;
  const foreignKeys = db.query<{ foreign_keys: number }, []>("PRAGMA foreign_keys").get();
  // A step may rebuild a table, which needs foreign keys off; the check before the commit stands in.
  db.run("PRAGMA foreign_keys = OFF");
  try {
    db.transaction(() => {
      found = userVersion(db);
      if (found === target) return;
      if (!canMigrate(found, target)) checkSchemaVersion(found, target);
      const copyPath = migrationCopyPath(path, found, now);
      writeFileAtomically(copyPath, standaloneImage(db));
      copy = copyPath;
      // Each step's result is a released schema, so each is checked, and a failure names its step.
      for (const migration of migrations) {
        if (migration.version <= found) continue;
        step = migration.version;
        migration.migrate(db);
        db.run(`PRAGMA user_version = ${step}`);
        if (db.query("PRAGMA foreign_key_check").all().length > 0) {
          throw new Error("a migration left a reference to a missing row");
        }
        if (hasMissingParentTable(db)) {
          throw new Error("a migration left a foreign key naming a missing table");
        }
      }
    }).immediate();
  } catch (error) {
    if (copy === undefined) throw error;
    throw new HacopaError(
      "unexpected",
      `the project database could not be updated from schema version ${found} to ${target}, as the step to version ${step} failed; it is unchanged, and ${copy} is a copy of it`,
      { found, expected: target, step },
      { cause: error },
    );
  } finally {
    if (foreignKeys?.foreign_keys === 1) db.run("PRAGMA foreign_keys = ON");
  }
}

/**
 * Opens the file, turns on WAL, migrates an older database and turns on foreign keys. The version
 * is checked before anything is written, so a refused database is left as it was.
 */
async function connect(
  path: string,
  create: boolean,
  migrations: readonly Migration[] = MIGRATIONS,
): Promise<Database> {
  const target = latestVersion(migrations);
  const deadline = Date.now() + OPEN_DEADLINE_MS;
  for (;;) {
    let db: Database | undefined;
    try {
      db = new Database(path, { create, readwrite: true, strict: true });
      db.run(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
      const found = userVersion(db);
      const older = canMigrate(found, target);
      if (!(create && found === 0) && !older) checkSchemaVersion(found, target);
      // Only a file with no page written yet takes it, and the switch to WAL writes the first page.
      if (create) db.run("PRAGMA auto_vacuum = INCREMENTAL");
      // Several processes switching a brand-new file to WAL at once get SQLITE_BUSY, and the busy
      // timeout does not cover it, so the whole open is retried.
      const mode = db.query<{ journal_mode: string }, []>("PRAGMA journal_mode = WAL").get();
      if (mode?.journal_mode !== "wal") {
        throw new HacopaError("unexpected", "the project database could not switch to WAL mode");
      }
      if (older) migrateDatabase(db, path, migrations);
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

/** Opens an existing project database, migrating it when it is older. */
export function openDatabaseFile(
  path: string,
  migrations: readonly Migration[] = MIGRATIONS,
): Promise<Database> {
  return connect(path, false, migrations);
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
