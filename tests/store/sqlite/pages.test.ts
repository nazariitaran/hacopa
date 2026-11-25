import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import { openDatabaseFile, SCHEMA_VERSION } from "../../../src/store/sqlite/database.ts";
import {
  createProjectDatabase,
  openProjectDatabase,
} from "../../../src/store/sqlite/sqlite-store.ts";
import type { Store } from "../../../src/store/store.ts";
import { newProject, rejectionOf } from "../contract/helpers.ts";

const NOW = Date.UTC(2026, 10, 24, 9, 30);

async function withStoreAndDatabase(use: (store: Store, db: Database) => Promise<void>) {
  const project = newProject();
  const store = await createProjectDatabase(project);
  const db = await openDatabaseFile(projectDatabasePath(project.id));
  try {
    await use(store, db);
  } finally {
    db.close();
    await store.close();
  }
}

function count(db: Database, table: string): number {
  return db.query<{ n: number }, []>(`SELECT count(*) AS n FROM ${table}`).get()?.n ?? -1;
}

function addFolder(db: Database, name: string, parentId: number | null = null): number {
  const row = db
    .query<{ id: number }, [number | null, string]>(
      "INSERT INTO folder (parent_id, name) VALUES (?, ?) RETURNING id",
    )
    .get(parentId, name);
  if (row === null) throw new Error("no folder id");
  return row.id;
}

function addPage(db: Database, name: string, folderId: number | null = null): void {
  db.run(
    `INSERT INTO page (folder_id, name, created, updated, etag) VALUES (?, ?, 0, 0, 'aB3dE9')`,
    [folderId, name],
  );
}

describe("the page and folder schema", () => {
  test("a database stamped 1, before pages, is refused and left unchanged", async () => {
    const project = newProject();
    await (await createProjectDatabase(project)).close();
    const path = projectDatabasePath(project.id);
    const db = new Database(path);
    db.run("PRAGMA journal_mode = DELETE");
    db.run("PRAGMA user_version = 1");
    db.close();
    const hash = () => new Bun.CryptoHasher("sha256").update(readFileSync(path)).digest("hex");
    const before = hash();
    const error = await rejectionOf(openProjectDatabase(project.id));
    expect([error.code, error.details]).toEqual([
      "schema-version",
      { found: 1, expected: SCHEMA_VERSION },
    ]);
    expect(hash()).toBe(before);
  });

  test("a new project has no folders and no pages", async () => {
    await withStoreAndDatabase(async (_, db) => {
      expect([count(db, "folder"), count(db, "page")]).toEqual([0, 0]);
    });
  });

  test("folder names are unique among siblings ignoring ASCII case, the top level included", async () => {
    await withStoreAndDatabase(async (_, db) => {
      const notes = addFolder(db, "Notes");
      expect(() => addFolder(db, "notes")).toThrow("UNIQUE");
      const work = addFolder(db, "Work");
      addFolder(db, "Notes", work);
      expect(() => addFolder(db, "NOTES", work)).toThrow("UNIQUE");
      addFolder(db, "Notes", notes);
      expect(count(db, "folder")).toBe(4);
    });
  });

  test("page names are unique in the project ignoring ASCII case, whatever the folder", async () => {
    await withStoreAndDatabase(async (_, db) => {
      const notes = addFolder(db, "Notes");
      addPage(db, "Guide");
      expect(() => addPage(db, "guide", notes)).toThrow("UNIQUE");
      addPage(db, "Notes");
    });
  });

  test("a page's folder and a folder's parent exist", async () => {
    await withStoreAndDatabase(async (_, db) => {
      expect(() => addFolder(db, "Orphan", 99)).toThrow("FOREIGN KEY");
      expect(() => addPage(db, "Orphan", 99)).toThrow("FOREIGN KEY");
    });
  });

  test("deleting a folder that holds 2 folders and 5 pages removes all 8 rows and returns them", async () => {
    await withStoreAndDatabase(async (store, db) => {
      await store.createFolder("Guide/Setup");
      await store.createFolder("Guide/Usage");
      await store.createFolder("Notes");
      const pages: [string, string][] = [
        ["Overview", "Guide"],
        ["Install", "Guide/Setup"],
        ["Linux", "Guide/Setup"],
        ["Basics", "Guide/Usage"],
        ["Advanced", "Guide/Usage"],
        ["Ideas", "Notes"],
      ];
      for (const [name, folder] of pages) await store.createPage({ name, folder }, NOW);
      const before = count(db, "folder") + count(db, "page");
      const deletion = await store.deleteFolder("Guide");
      expect(before - count(db, "folder") - count(db, "page")).toBe(8);
      expect(1 + deletion.folders.length + deletion.pages.length).toBe(8);
      expect(db.query("SELECT name FROM folder").all()).toEqual([{ name: "Notes" }]);
      expect(db.query("SELECT name FROM page").all()).toEqual([{ name: "Ideas" }]);
    });
  });

  test("an empty body is stored as NULL", async () => {
    await withStoreAndDatabase(async (store, db) => {
      await store.createPage({ name: "Empty", body: "" }, NOW);
      await store.createPage({ name: "Cleared", body: "text" }, NOW);
      await store.writePageBody("Cleared", "", NOW);
      expect(db.query("SELECT name, body FROM page ORDER BY id").all()).toEqual([
        { name: "Empty", body: null },
        { name: "Cleared", body: null },
      ]);
    });
  });

  test("a move writes the folder alone; a body write and a rename write the etag and updated", async () => {
    await withStoreAndDatabase(async (store, db) => {
      await store.createFolder("Notes");
      await store.createPage({ name: "Guide" }, NOW);
      const row = () =>
        db.query("SELECT folder_id AS folderId, name, body, updated, etag FROM page").get();
      const created = row();
      await store.movePage("Guide", "Notes");
      expect(row()).toEqual({ ...(created as object), folderId: 1 });
      const etag = () => (row() as { etag: string }).etag;
      const moved = etag();
      await store.writePageBody("Guide", "text", NOW + 5);
      expect(row()).toMatchObject({ body: "text", updated: NOW + 5 });
      const written = etag();
      expect(written).not.toBe(moved);
      await store.renamePage("Guide", "Manual", NOW + 9);
      expect(row()).toMatchObject({ name: "Manual", updated: NOW + 9 });
      expect(etag()).not.toBe(written);
    });
  });
});
