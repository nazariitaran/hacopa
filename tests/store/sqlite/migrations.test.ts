import { Database, SQLiteError } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { HacopaError } from "../../../src/core/errors.ts";
import { createLogger } from "../../../src/log/logger.ts";
import { migrationCopyPath, projectDatabasePath, projectFolder } from "../../../src/store/paths.ts";
import {
  checkSchemaVersion,
  migrateDatabase,
  openDatabaseFile,
  SCHEMA_VERSION,
} from "../../../src/store/sqlite/database.ts";
import {
  BASELINE_VERSION,
  latestVersion,
  MIGRATIONS,
  type Migration,
} from "../../../src/store/sqlite/migrations.ts";
import {
  createProjectDatabase,
  openProjectDatabase,
} from "../../../src/store/sqlite/sqlite-store.ts";
import { newProject } from "../contract/helpers.ts";

const FIXTURES = join(import.meta.dir, "../../fixtures/databases");

/** One database file per released schema version, as that release made it, with every table used. */
const RELEASED = [{ version: 1, file: "project-v1.db" }];

function tempFolder(): string {
  const base = process.env.HACOPA_HOME;
  if (base === undefined) throw new Error("tests/preload.ts sets HACOPA_HOME");
  return mkdtempSync(join(base, "migrations-"));
}

/** A fresh database of this build's schema, as `hacopa init` makes it. */
async function freshDatabase(): Promise<string> {
  const project = newProject();
  await (await createProjectDatabase(project)).close();
  return projectDatabasePath(project.id);
}

/** A copy of a released database, the baseline's by default, closed, in its own folder. */
function releasedDatabase(file = "project-v1.db"): { folder: string; path: string } {
  const folder = tempFolder();
  const path = join(folder, "project.db");
  copyFileSync(join(FIXTURES, file), path);
  return { folder, path };
}

function withDb<T>(path: string, read: (db: Database) => T): T {
  const db = new Database(path, { readonly: true });
  try {
    return read(db);
  } finally {
    db.close();
  }
}

function versionOf(path: string): number {
  return withDb(path, (db) => db.query<{ user_version: number }, []>("PRAGMA user_version").get())
    ?.user_version as number;
}

function columnsOf(path: string, table: string): string[] {
  return withDb(path, (db) =>
    db
      .query<{ name: string }, []>(`PRAGMA table_info(${table})`)
      .all()
      .map((row) => row.name),
  );
}

function rowCounts(db: Database): Record<string, number> {
  const tables = db
    .query<{ name: string }, []>(
      "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all();
  return Object.fromEntries(
    tables.map(({ name }) => [
      name,
      db.query<{ n: number }, []>(`SELECT count(*) AS n FROM "${name}"`).get()?.n ?? 0,
    ]),
  );
}

const normalized = (sql: string | null) => (sql ?? "").replace(/\s+/g, " ").trim();
const withoutComments = (sql: string | null) =>
  (sql ?? "").replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");

/**
 * The structure a migrated database must share with a fresh one: each table's columns, keys and
 * indexes as SQLite reports them, and the text of indexes and triggers. A table's own `CREATE` text
 * is left out, since `ALTER TABLE` rewrites it differently from `schema.sql`.
 */
function shapeOf(db: Database): unknown[] {
  const objects = db
    .query<{ type: string; name: string; tbl_name: string; sql: string | null }, []>(
      "SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
    )
    .all();
  return objects.map((object) => {
    if (object.type !== "table") {
      return {
        type: object.type,
        name: object.name,
        table: object.tbl_name,
        sql: normalized(object.sql),
      };
    }
    const name = object.name;
    const kind = db.query<{ strict: number; wr: number }, []>(`PRAGMA table_list("${name}")`).get();
    const indexes = db
      .query<{ name: string; unique: number; origin: string; partial: number }, []>(
        `PRAGMA index_list("${name}")`,
      )
      .all()
      .map((index) => ({
        unique: index.unique,
        origin: index.origin,
        partial: index.partial,
        columns: db.query(`PRAGMA index_xinfo("${index.name}")`).all(),
      }))
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return {
      type: "table",
      name,
      strict: kind?.strict,
      withoutRowid: kind?.wr,
      autoincrement: /\bAUTOINCREMENT\b/i.test(withoutComments(object.sql)),
      columns: db.query(`PRAGMA table_xinfo("${name}")`).all(),
      foreignKeys: db.query(`PRAGMA foreign_key_list("${name}")`).all(),
      indexes,
    };
  });
}

function copiesIn(folder: string): string[] {
  return readdirSync(folder)
    .filter((name) => /^project-v\d+-.*\.db$/.test(name))
    .sort();
}

const addColumn: Migration = {
  version: BASELINE_VERSION + 1,
  migrate: (db) => db.run("ALTER TABLE ticket ADD COLUMN estimate INTEGER"),
};
const addTable: Migration = {
  version: BASELINE_VERSION + 2,
  migrate: (db) => db.run("CREATE TABLE label (id INTEGER PRIMARY KEY, name TEXT NOT NULL)"),
};

describe("the migration list", () => {
  test("goes up one version a step from the baseline, and the last step is SCHEMA_VERSION", () => {
    expect(MIGRATIONS.map((step) => step.version)).toEqual(
      MIGRATIONS.map((_, index) => BASELINE_VERSION + 1 + index),
    );
    expect(SCHEMA_VERSION).toBe(latestVersion(MIGRATIONS));
    expect(latestVersion([])).toBe(BASELINE_VERSION);
  });

  test("the baseline has a database file, and none is newer than SCHEMA_VERSION", () => {
    expect(RELEASED.map((release) => release.version)).toContain(BASELINE_VERSION);
    expect(Math.max(...RELEASED.map((release) => release.version))).toBeLessThanOrEqual(
      SCHEMA_VERSION,
    );
  });
});

describe("a database from each release", () => {
  for (const release of RELEASED) {
    test(`version ${release.version} opens at SCHEMA_VERSION with a fresh database's structure and every row`, async () => {
      const { path } = releasedDatabase(release.file);
      expect(versionOf(path)).toBe(release.version);
      const before = withDb(path, rowCounts);
      expect(Object.values(before).every((count) => count > 0)).toBe(true);

      const db = await openDatabaseFile(path);
      try {
        expect(db.query("PRAGMA user_version").get()).toEqual({ user_version: SCHEMA_VERSION });
        expect(db.query("PRAGMA integrity_check").all()).toEqual([{ integrity_check: "ok" }]);
        expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
        expect(rowCounts(db)).toEqual(before);
        const fresh = await freshDatabase();
        expect(shapeOf(db)).toEqual(withDb(fresh, shapeOf));
      } finally {
        db.close();
      }
    });
  }

  test("the store reads the baseline project's tickets, pages and settings", async () => {
    const fixture = join(FIXTURES, "project-v1.db");
    const id = withDb(
      fixture,
      (db) =>
        db.query<{ value: string }, []>("SELECT value FROM setting WHERE key = 'project-id'").get()
          ?.value,
    ) as string;
    mkdirSync(projectFolder(id), { recursive: true, mode: 0o700 });
    copyFileSync(fixture, projectDatabasePath(id));
    const store = await openProjectDatabase(id);
    try {
      expect((await store.getProject()).name).toBe("fixture");
      expect((await store.listTickets()).map((ticket) => ticket.title)).toEqual([
        "Release",
        "Parse flags",
        "Write help",
      ]);
      expect((await store.listStatuses()).map((status) => status.name)).toContain("Review");
    } finally {
      await store.close();
    }
  });
});

describe("migrating", () => {
  test("applies each step in order, stamps the last version and keeps a copy of the file as it was", async () => {
    const { folder, path } = releasedDatabase();
    const before = withDb(path, rowCounts);
    const now = Date.UTC(2027, 0, 2, 3, 4, 5, 6);
    const db = new Database(path);
    try {
      migrateDatabase(db, path, [addColumn, addTable], now);
    } finally {
      db.close();
    }
    expect(versionOf(path)).toBe(BASELINE_VERSION + 2);
    expect(columnsOf(path, "ticket")).toContain("estimate");
    expect(columnsOf(path, "label")).toEqual(["id", "name"]);

    const copy = migrationCopyPath(path, BASELINE_VERSION, now);
    expect(copy).toBe(join(folder, "project-v1-2027-01-02T03-04-05.006Z.db"));
    expect(copiesIn(folder)).toEqual(["project-v1-2027-01-02T03-04-05.006Z.db"]);
    expect(versionOf(copy)).toBe(BASELINE_VERSION);
    expect(columnsOf(copy, "ticket")).not.toContain("estimate");
    expect(withDb(copy, rowCounts)).toEqual(before);
  });

  test("opening an older database migrates it and turns foreign keys on after", async () => {
    const { folder, path } = releasedDatabase();
    const db = await openDatabaseFile(path, [addColumn]);
    try {
      expect(db.query("PRAGMA user_version").get()).toEqual({ user_version: BASELINE_VERSION + 1 });
      expect(db.query("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
      expect(db.query("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
    } finally {
      db.close();
    }
    const [copy] = copiesIn(folder);
    expect(
      withDb(join(folder, copy as string), (db) => db.query("PRAGMA journal_mode").get()),
    ).toEqual({
      journal_mode: "delete",
    });
  });

  test("the copy of a WAL database holds the writes not yet checkpointed, while a reader holds a snapshot", async () => {
    const { folder, path } = releasedDatabase();
    const writer = await openDatabaseFile(path, []);
    const reader = new Database(path);
    try {
      writer.run("PRAGMA wal_autocheckpoint = 0");
      reader.run("BEGIN");
      reader.query("SELECT count(*) FROM ticket").get();
      writer.run("UPDATE ticket SET title = title || ' (edited)'");
      writer.run("INSERT INTO setting (key, value) VALUES ('test-key', 'test-value')");
      migrateDatabase(writer, path, [addColumn]);
      reader.run("COMMIT");
    } finally {
      reader.close();
      writer.close();
    }
    const [copy] = copiesIn(folder);
    const copied = join(folder, copy as string);
    withDb(copied, (db) => {
      expect(db.query("PRAGMA integrity_check").all()).toEqual([{ integrity_check: "ok" }]);
      expect(db.query("SELECT value FROM setting WHERE key = 'test-key'").get()).toEqual({
        value: "test-value",
      });
      const titles = db.query<{ title: string }, []>("SELECT title FROM ticket").all();
      expect(titles.every((row) => row.title.endsWith(" (edited)"))).toBe(true);
    });
    expect(versionOf(copied)).toBe(BASELINE_VERSION);
  });

  test("leaves foreign keys as it found them", async () => {
    const { path } = releasedDatabase();
    for (const state of [0, 1]) {
      const db = new Database(path);
      try {
        db.run(`PRAGMA foreign_keys = ${state}`);
        migrateDatabase(db, path, []);
        expect(db.query("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: state });
      } finally {
        db.close();
      }
    }
  });

  test("runs only the steps after the database's version", async () => {
    const { folder, path } = releasedDatabase();
    (await openDatabaseFile(path, [addColumn])).close();
    // Run again, the first step would fail: the column is there.
    (await openDatabaseFile(path, [addColumn, addTable])).close();
    expect(versionOf(path)).toBe(BASELINE_VERSION + 2);
    expect(copiesIn(folder).map((name) => name.slice(0, 11))).toEqual([
      "project-v1-",
      "project-v2-",
    ]);
  });

  test("a database another connection already migrated is left alone, with no copy", async () => {
    const { folder, path } = releasedDatabase();
    const first = new Database(path);
    const second = new Database(path);
    try {
      migrateDatabase(first, path, [addColumn]);
      migrateDatabase(second, path, [addColumn]);
    } finally {
      first.close();
      second.close();
    }
    expect(versionOf(path)).toBe(BASELINE_VERSION + 1);
    expect(copiesIn(folder)).toHaveLength(1);
  });

  for (const [what, step] of [
    [
      "a step that throws",
      {
        version: BASELINE_VERSION + 2,
        migrate: () => {
          throw new Error("step failed");
        },
      },
    ],
    [
      "a step that leaves a reference to a missing row",
      {
        version: BASELINE_VERSION + 2,
        migrate: (db: Database) => db.run("DELETE FROM status"),
      },
    ],
  ] as const) {
    test(`${what} rolls every step back and keeps the copy`, async () => {
      const { folder, path } = releasedDatabase();
      const before = withDb(path, (db) => ({ counts: rowCounts(db), shape: shapeOf(db) }));
      let error: unknown;
      try {
        (await openDatabaseFile(path, [addColumn, step])).close();
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(HacopaError);
      const failure = error as HacopaError;
      expect(failure.code).toBe("unexpected");
      expect(failure.details).toEqual({
        found: BASELINE_VERSION,
        expected: BASELINE_VERSION + 2,
        step: BASELINE_VERSION + 2,
      });
      expect(failure.message).toContain(`the step to version ${BASELINE_VERSION + 2} failed`);
      expect(failure.cause).toBeInstanceOf(Error);
      const [copy] = copiesIn(folder);
      expect(failure.message).toContain(join(folder, copy as string));
      expect(failure.message).toContain("it is unchanged");
      expect(versionOf(path)).toBe(BASELINE_VERSION);
      expect(withDb(path, (db) => ({ counts: rowCounts(db), shape: shapeOf(db) }))).toEqual(before);
      expect(versionOf(join(folder, copy as string))).toBe(BASELINE_VERSION);
    });
  }

  test("keeps the step's own error as the cause, and the log line names the step and both stacks", async () => {
    const { folder, path } = releasedDatabase();
    const missingTable: Migration = {
      version: BASELINE_VERSION + 2,
      migrate: (db) => db.run("UPDATE no_such_table SET x = 1"),
    };
    let error: unknown;
    try {
      (await openDatabaseFile(path, [addColumn, missingTable])).close();
    } catch (caught) {
      error = caught;
    }
    const failure = error as HacopaError;
    expect(failure.code).toBe("unexpected");
    expect(failure.cause).toBeInstanceOf(SQLiteError);
    expect((failure.cause as SQLiteError).message).toContain("no_such_table");

    const logger = createLogger({ folder: join(folder, "logs"), front: "cli" });
    logger.logError("cli.unexpected", failure);
    const text = readFileSync(logger.file(), "utf8");
    expect(text).not.toContain("no_such_table");
    expect(text).not.toContain(folder);
    const line = JSON.parse(text);
    expect(line).toMatchObject({ code: "unexpected", step: BASELINE_VERSION + 2 });
    expect(line.stack).toContain("\nCaused by: SQLiteError\n");
    expect(line.stack).toContain("migrations.test.ts");
  });

  test("a HacopaError a step throws is reported as the failed migration, with the copy", async () => {
    const { folder, path } = releasedDatabase();
    const refused = new HacopaError("validation", "a value is out of range", { rule: "test" });
    const step: Migration = {
      version: BASELINE_VERSION + 1,
      migrate: () => {
        throw refused;
      },
    };
    let error: unknown;
    try {
      (await openDatabaseFile(path, [step])).close();
    } catch (caught) {
      error = caught;
    }
    const failure = error as HacopaError;
    expect(failure.code).toBe("unexpected");
    expect(failure.cause).toBe(refused);
    expect(failure.details).toEqual({
      found: BASELINE_VERSION,
      expected: BASELINE_VERSION + 1,
      step: BASELINE_VERSION + 1,
    });
    const [copy] = copiesIn(folder);
    expect(failure.message).toContain(join(folder, copy as string));
    expect(versionOf(path)).toBe(BASELINE_VERSION);
  });

  test("a newer database is refused and gets no copy", async () => {
    const { folder, path } = releasedDatabase();
    const db = new Database(path);
    try {
      expect(() => migrateDatabase(db, path, [])).not.toThrow();
      db.run(`PRAGMA user_version = ${BASELINE_VERSION + 1}`);
      expect(() => migrateDatabase(db, path, [])).toThrow("upgrade hacopa");
    } finally {
      db.close();
    }
    expect(copiesIn(folder)).toEqual([]);
  });

  test("a database below the baseline is refused with a message to recreate it, and gets no copy", async () => {
    const { folder, path } = releasedDatabase();
    const db = new Database(path);
    db.run(`PRAGMA user_version = ${BASELINE_VERSION - 1}`);
    db.close();
    let error: unknown;
    try {
      (await openDatabaseFile(path, [addColumn])).close();
    } catch (caught) {
      error = caught;
    }
    expect((error as HacopaError).code).toBe("schema-version");
    expect((error as HacopaError).message).toContain("recreate the project");
    expect(versionOf(path)).toBe(BASELINE_VERSION - 1);
    expect(copiesIn(folder)).toEqual([]);
  });
});

describe("the structure compared", () => {
  test("counts AUTOINCREMENT only outside an SQL comment", () => {
    const shape = (create: string) => {
      const db = new Database(":memory:");
      try {
        db.run(create);
        return shapeOf(db);
      } finally {
        db.close();
      }
    };
    const plain = shape("CREATE TABLE t (id INTEGER PRIMARY KEY)");
    expect(shape("CREATE TABLE t (\n  id INTEGER PRIMARY KEY -- no AUTOINCREMENT\n)")).toEqual(
      plain,
    );
    expect(shape("CREATE TABLE t (id INTEGER PRIMARY KEY /* AUTOINCREMENT */)")).toEqual(plain);
    expect(shape("CREATE TABLE t (id INTEGER PRIMARY KEY AUTOINCREMENT)")).not.toEqual(plain);
  });
});

describe("the version check", () => {
  test("tells an older stamp met after the open to restart, and one below the baseline to recreate", () => {
    const expected = BASELINE_VERSION + 2;
    const messageFor = (found: number) => {
      try {
        checkSchemaVersion(found, expected);
        return "";
      } catch (error) {
        return (error as HacopaError).message;
      }
    };
    expect(messageFor(expected)).toBe("");
    expect(messageFor(expected + 1)).toContain("upgrade hacopa");
    expect(messageFor(BASELINE_VERSION)).toContain("restart hacopa");
    expect(messageFor(BASELINE_VERSION - 1)).toContain("recreate the project");
  });
});
