import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { statSync } from "node:fs";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import { openDatabaseFile } from "../../../src/store/sqlite/database.ts";
import { createProjectDatabase, SqliteStore } from "../../../src/store/sqlite/sqlite-store.ts";
import { newProject } from "../contract/helpers.ts";

const NOW = Date.UTC(2026, 10, 28);
/** About 13 pages of 4 KiB each. */
const BODY = `# Notes\n\n${"lorem ipsum dolor sit amet ".repeat(1900)}\n`;

function pragma(db: Database, name: string): number {
  return Number(Object.values(db.query(`PRAGMA ${name}`).get() as object)[0]);
}

/** Opens the database on its own connection, so the store's statements stay as they are. */
function inspect<T>(path: string, read: (db: Database) => T): T {
  const db = new Database(path);
  try {
    return read(db);
  } finally {
    db.close();
  }
}

async function withStore(
  convert: ((path: string) => void) | undefined,
  use: (store: SqliteStore, path: string) => Promise<void>,
): Promise<void> {
  const project = newProject();
  await (await createProjectDatabase(project)).close();
  const path = projectDatabasePath(project.id);
  convert?.(path);
  const store = new SqliteStore(await openDatabaseFile(path));
  try {
    await use(store, path);
  } finally {
    await store.close();
  }
}

async function createPages(store: SqliteStore, count: number): Promise<void> {
  for (let n = 0; n < count; n++) await store.createPage({ name: `Page ${n}`, body: BODY }, NOW);
}

async function deletePages(store: SqliteStore, count: number): Promise<void> {
  for (let n = 0; n < count; n++) await store.deletePage(`Page ${n}`);
}

describe("free pages", () => {
  test("a new project database has incremental auto_vacuum", async () => {
    await withStore(undefined, async (_, path) => {
      expect(inspect(path, (db) => pragma(db, "auto_vacuum"))).toBe(2);
    });
  });

  test("writes keep 256 free pages and give the rest back", async () => {
    await withStore(undefined, async (store, path) => {
      await createPages(store, 100);
      const full = inspect(path, (db) => pragma(db, "page_count"));
      await deletePages(store, 100);
      inspect(path, (db) => {
        expect(pragma(db, "freelist_count")).toBe(256);
        expect(pragma(db, "page_count")).toBeLessThan(full - 1000);
        db.run("PRAGMA wal_checkpoint(TRUNCATE)");
        expect(statSync(path).size).toBe(pragma(db, "page_count") * pragma(db, "page_size"));
      });
    });
  });

  test("a write that frees many reclaims at most 2,048, and the next writes the rest", async () => {
    await withStore(undefined, async (store, path) => {
      await store.createFolder("Big");
      for (let n = 0; n < 300; n++) {
        await store.createPage({ name: `Page ${n}`, folder: "Big", body: BODY }, NOW);
      }
      const before = inspect(path, (db) => pragma(db, "page_count"));
      await store.deleteFolder("Big");
      inspect(path, (db) => {
        // The pointer-map pages the moves leave empty go too.
        expect(before - pragma(db, "page_count")).toBeWithin(2048, 2048 + 8);
        expect(pragma(db, "freelist_count")).toBeGreaterThan(256);
      });
      await store.createTicket({ title: "One" }, NOW);
      expect(inspect(path, (db) => pragma(db, "freelist_count"))).toBe(256);
    });
  });

  test("a database made without auto_vacuum keeps its free pages and still takes writes", async () => {
    const withoutAutoVacuum = (path: string) =>
      inspect(path, (db) => {
        db.run("PRAGMA auto_vacuum = NONE");
        db.run("VACUUM");
      });
    await withStore(withoutAutoVacuum, async (store, path) => {
      expect(inspect(path, (db) => pragma(db, "auto_vacuum"))).toBe(0);
      await createPages(store, 40);
      await deletePages(store, 40);
      await store.createTicket({ title: "After" }, NOW);
      expect(inspect(path, (db) => pragma(db, "freelist_count"))).toBeGreaterThan(256);
    });
  });
});
