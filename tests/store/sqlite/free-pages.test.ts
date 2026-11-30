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

  test("writes keep a few free pages and give the rest back", async () => {
    await withStore(undefined, async (store, path) => {
      await createPages(store, 100);
      const full = inspect(path, (db) => pragma(db, "page_count"));
      await deletePages(store, 100);
      inspect(path, (db) => {
        const freed = full - pragma(db, "page_count");
        expect(freed).toBeGreaterThan(1000);
        expect(pragma(db, "freelist_count")).toBeGreaterThan(0);
        expect(pragma(db, "freelist_count")).toBeLessThan(freed / 2);
        db.run("PRAGMA wal_checkpoint(TRUNCATE)");
        expect(statSync(path).size).toBe(pragma(db, "page_count") * pragma(db, "page_size"));
      });
    });
  });

  test("a write that frees many gives back only part, and the next writes give back the rest", async () => {
    await withStore(undefined, async (store, path) => {
      await store.createFolder("Big");
      for (let n = 0; n < 300; n++) {
        await store.createPage({ name: `Page ${n}`, folder: "Big", body: BODY }, NOW);
      }
      const before = inspect(path, (db) => pragma(db, "page_count"));
      await store.deleteFolder("Big");
      const afterDelete = inspect(path, (db) => ({
        pages: pragma(db, "page_count"),
        free: pragma(db, "freelist_count"),
      }));
      expect(afterDelete.pages).toBeLessThan(before);
      const free: number[] = [];
      for (const title of ["One", "Two", "Three"]) {
        await store.createTicket({ title }, NOW);
        free.push(inspect(path, (db) => pragma(db, "freelist_count")));
      }
      expect(afterDelete.free).toBeGreaterThan(free[0] ?? 0);
      expect(free[1]).toBe(free[0]);
      expect(free[2]).toBe(free[0]);
      expect(inspect(path, (db) => pragma(db, "page_count"))).toBeLessThan(afterDelete.pages);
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
      const full = inspect(path, (db) => pragma(db, "page_count"));
      await deletePages(store, 40);
      await store.createTicket({ title: "After" }, NOW);
      expect(inspect(path, (db) => pragma(db, "page_count"))).toBe(full);
      expect(await store.getTicket(1)).toMatchObject({ title: "After" });
    });
  });
});
