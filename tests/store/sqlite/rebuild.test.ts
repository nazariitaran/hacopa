import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import type { HacopaError } from "../../../src/core/errors.ts";
import { migrateDatabase, openDatabaseFile } from "../../../src/store/sqlite/database.ts";
import { BASELINE_VERSION, type Migration } from "../../../src/store/sqlite/migrations.ts";
import { rebuildTable } from "../../../src/store/sqlite/rebuild.ts";

const FIXTURE = join(import.meta.dir, "../../fixtures/databases/project-v1.db");

const FOLDER = `CREATE TABLE folder (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id INTEGER REFERENCES folder (id) ON DELETE CASCADE,
  name      TEXT NOT NULL
) STRICT`;
const FOLDER_WITH_NOTE = FOLDER.replace("name      TEXT NOT NULL", "name TEXT NOT NULL, note TEXT");

/** A database as a migration step sees it: foreign keys off, inside a write transaction. */
function stepDatabase(): Database {
  const db = new Database(":memory:");
  db.run(FOLDER);
  db.run("CREATE INDEX folder_parent ON folder (parent_id)");
  db.run(
    "CREATE TABLE page (id INTEGER PRIMARY KEY AUTOINCREMENT, folder_id INTEGER REFERENCES folder (id))",
  );
  db.run(
    "CREATE TRIGGER folder_gone AFTER DELETE ON folder BEGIN DELETE FROM page WHERE folder_id = old.id; END",
  );
  return db;
}

function inStep(db: Database, run: () => void): void {
  db.run("PRAGMA foreign_keys = OFF");
  db.transaction(run).immediate();
  db.run("PRAGMA foreign_keys = ON");
}

function addFolders(db: Database, count: number): void {
  for (let index = 0; index < count; index += 1) {
    db.run("INSERT INTO folder (name) VALUES (?)", [`f${index}`]);
  }
}

function sequenceRows(db: Database, table: string): unknown[] {
  return db.query("SELECT seq FROM sqlite_sequence WHERE name = ?").all(table);
}

function newFolderId(db: Database): number {
  return Number(db.run("INSERT INTO folder (name) VALUES ('next')").lastInsertRowid);
}

function schemaSql(db: Database): Record<string, string> {
  const rows = db
    .query<{ name: string; sql: string }, []>(
      "SELECT name, sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY name",
    )
    .all();
  return Object.fromEntries(rows.map((row) => [row.name, row.sql]));
}

describe("a table rebuild", () => {
  test("keeps the sequence past deleted trailing ids, in one sqlite_sequence row", () => {
    const db = stepDatabase();
    addFolders(db, 5);
    db.run("DELETE FROM folder WHERE id > 3");
    inStep(db, () => rebuildTable(db, { table: "folder", create: FOLDER_WITH_NOTE }));
    expect(sequenceRows(db, "folder")).toEqual([{ seq: 5 }]);
    expect(newFolderId(db)).toBe(6);
    expect(sequenceRows(db, "folder")).toEqual([{ seq: 6 }]);
  });

  test("keeps the sequence when every row was deleted", () => {
    const db = stepDatabase();
    addFolders(db, 3);
    db.run("DELETE FROM folder");
    inStep(db, () => rebuildTable(db, { table: "folder", create: FOLDER_WITH_NOTE }));
    expect(sequenceRows(db, "folder")).toEqual([{ seq: 3 }]);
    expect(newFolderId(db)).toBe(4);
  });

  test("a table that references itself keeps the reference by its own name", () => {
    const db = stepDatabase();
    addFolders(db, 2);
    inStep(db, () => rebuildTable(db, { table: "folder", create: FOLDER_WITH_NOTE }));
    expect(db.query("SELECT \"table\" FROM pragma_foreign_key_list('folder')").all()).toEqual([
      { table: "folder" },
    ]);
    db.run("INSERT INTO folder (parent_id, name) VALUES (1, 'child')");
    expect(() => db.run("INSERT INTO folder (parent_id, name) VALUES (99, 'orphan')")).toThrow(
      "FOREIGN KEY constraint failed",
    );
    db.run("DELETE FROM folder WHERE id = 1");
    expect(db.query("SELECT name FROM folder").all()).toEqual([{ name: "f1" }]);
  });

  test("refuses a value for a column the new table lacks and leaves the table as it was", () => {
    const db = stepDatabase();
    addFolders(db, 1);
    const before = schemaSql(db);
    expect(() =>
      inStep(db, () =>
        rebuildTable(db, { table: "folder", create: FOLDER_WITH_NOTE, values: { nott: "'x'" } }),
      ),
    ).toThrow("a column the new table lacks");
    expect(schemaSql(db)).toEqual(before);
  });

  test("a column named as an Object method is copied like any other", () => {
    const db = new Database(":memory:");
    db.run('CREATE TABLE label (id INTEGER PRIMARY KEY, "toString" TEXT)');
    db.run("INSERT INTO label (\"toString\") VALUES ('kept')");
    db.transaction(() =>
      rebuildTable(db, {
        table: "label",
        create: 'CREATE TABLE label (id INTEGER PRIMARY KEY, "toString" TEXT, note TEXT)',
      }),
    )();
    expect(db.query("SELECT * FROM label").all()).toEqual([
      { id: 1, toString: "kept", note: null },
    ]);
  });

  test("copies shared columns, fills new ones from `values` and leaves other tables as they were", () => {
    const db = stepDatabase();
    addFolders(db, 2);
    db.run("INSERT INTO page (folder_id) VALUES (2)");
    const before = schemaSql(db);
    inStep(db, () =>
      rebuildTable(db, {
        table: "folder",
        create: FOLDER_WITH_NOTE,
        values: { note: "'was ' || name" },
      }),
    );
    expect(db.query("SELECT id, parent_id, name, note FROM folder ORDER BY id").all()).toEqual([
      { id: 1, parent_id: null, name: "f0", note: "was f0" },
      { id: 2, parent_id: null, name: "f1", note: "was f1" },
    ]);
    const after = schemaSql(db);
    expect(after.page).toBe(before.page as string);
    expect(after.folder).toBe(FOLDER_WITH_NOTE);
    expect(Object.keys(after).some((name) => name.includes("rebuilt"))).toBe(false);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  test("creates the table's indexes and triggers again, or the ones `after` gives instead", () => {
    const kept = stepDatabase();
    const before = schemaSql(kept);
    inStep(kept, () => rebuildTable(kept, { table: "folder", create: FOLDER_WITH_NOTE }));
    expect(schemaSql(kept).folder_parent).toBe(before.folder_parent as string);
    expect(schemaSql(kept).folder_gone).toBe(before.folder_gone as string);

    const replaced = stepDatabase();
    inStep(replaced, () =>
      rebuildTable(replaced, {
        table: "folder",
        create: FOLDER_WITH_NOTE,
        after: ["CREATE INDEX folder_note ON folder (note)"],
      }),
    );
    const names = Object.keys(schemaSql(replaced));
    expect(names).toContain("folder_note");
    expect(names).not.toContain("folder_parent");
    expect(names).not.toContain("folder_gone");
  });

  test("leaves legacy_alter_table as it found it", () => {
    for (const state of [0, 1]) {
      const db = stepDatabase();
      db.run(`PRAGMA legacy_alter_table = ${state}`);
      inStep(db, () => rebuildTable(db, { table: "folder", create: FOLDER_WITH_NOTE }));
      expect(db.query("PRAGMA legacy_alter_table").get()).toEqual({ legacy_alter_table: state });
    }
  });

  test("a statement that creates another table fails", () => {
    const db = stepDatabase();
    expect(() =>
      inStep(db, () =>
        rebuildTable(db, { table: "folder", create: FOLDER.replace("folder (", "dossier (") }),
      ),
    ).toThrow("did not create the table it names");
    expect(Object.keys(schemaSql(db))).toContain("folder");
  });
});

describe("a table rebuild in a migration", () => {
  function released(): string {
    const base = process.env.HACOPA_HOME;
    if (base === undefined) throw new Error("tests/preload.ts sets HACOPA_HOME");
    const path = join(mkdtempSync(join(base, "rebuild-")), "project.db");
    copyFileSync(FIXTURE, path);
    return path;
  }

  const ticketRebuild: Migration = {
    version: BASELINE_VERSION + 1,
    migrate(db) {
      const row = db
        .query<{ sql: string }, []>("SELECT sql FROM sqlite_schema WHERE name = 'ticket'")
        .get();
      const create = (row?.sql ?? "").replace(
        "etag         TEXT NOT NULL",
        "etag TEXT NOT NULL, estimate INTEGER",
      );
      rebuildTable(db, { table: "ticket", create });
    },
  };

  test("keeps every row, reference, index and the sequence of the rebuilt table", async () => {
    const path = released();
    const db = await openDatabaseFile(path, []);
    const counts = () =>
      db
        .query(
          "SELECT (SELECT count(*) FROM ticket) AS tickets, (SELECT count(*) FROM ticket_tag) AS tags, (SELECT count(*) FROM ticket_comment) AS comments",
        )
        .get();
    try {
      const top = db.query<{ id: number }, []>("SELECT max(id) AS id FROM ticket").get()
        ?.id as number;
      db.run("DELETE FROM ticket WHERE id = ?", [top]);
      const before = counts();
      migrateDatabase(db, path, [ticketRebuild]);
      expect(counts()).toEqual(before);
      expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
      expect(
        db
          .query(
            "SELECT name FROM sqlite_schema WHERE tbl_name = 'ticket' AND type = 'index' AND sql IS NOT NULL ORDER BY name",
          )
          .all(),
      ).toEqual([{ name: "ticket_milestone" }, { name: "ticket_status" }]);
      expect(sequenceRows(db, "ticket")).toEqual([{ seq: top }]);
      const status = db.query<{ id: number }, []>("SELECT id FROM status LIMIT 1").get()?.id;
      const inserted = db.run(
        "INSERT INTO ticket (title, status_id, rank, created, updated, etag, estimate) VALUES ('new', ?, 'zzzz', 0, 0, 'e', 3)",
        [status as number],
      );
      expect(Number(inserted.lastInsertRowid)).toBe(top + 1);
    } finally {
      db.close();
    }
  });

  test("a step that leaves a foreign key naming a missing table fails, though no row uses it", async () => {
    const path = released();
    const step: Migration = {
      version: BASELINE_VERSION + 1,
      migrate(db) {
        db.run(
          "CREATE TABLE label (id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES label_new (id))",
        );
      },
    };
    let error: unknown;
    try {
      (await openDatabaseFile(path, [step])).close();
    } catch (caught) {
      error = caught;
    }
    expect((error as HacopaError).code).toBe("unexpected");
    const db = new Database(path, { readonly: true });
    try {
      expect(db.query("PRAGMA user_version").get()).toEqual({ user_version: BASELINE_VERSION });
      expect(db.query("SELECT name FROM sqlite_schema WHERE name = 'label'").get()).toBeNull();
    } finally {
      db.close();
    }
  });
});
