import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { HacopaError } from "../../../src/core/errors.ts";
import { projectDatabasePath, projectFolder } from "../../../src/store/paths.ts";
import {
  checkSchemaVersion,
  openDatabaseFile,
  SCHEMA_VERSION,
  writeTransaction,
} from "../../../src/store/sqlite/database.ts";
import {
  createProjectDatabase,
  openProjectDatabase,
} from "../../../src/store/sqlite/sqlite-store.ts";
import { newProject } from "../contract/helpers.ts";
import { runStoreContract } from "../contract/index.ts";

runStoreContract("SQLite", {
  create: (project) => createProjectDatabase(project),
  open: (id) => openProjectDatabase(id),
});

/** Creates a project, closes its store and returns the database path. */
async function createdDatabase(name = "demo"): Promise<{ id: string; path: string }> {
  const project = newProject(name);
  await (await createProjectDatabase(project)).close();
  return { id: project.id, path: projectDatabasePath(project.id) };
}

function stamp(path: string, version: number): void {
  const db = new Database(path);
  db.run(`PRAGMA user_version = ${version}`);
  db.close();
}

function hashOf(path: string): string {
  return new Bun.CryptoHasher("sha256").update(readFileSync(path)).digest("hex");
}

async function rejection(promise: Promise<unknown>): Promise<HacopaError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HacopaError) return error;
    throw error;
  }
  throw new Error("expected a HacopaError");
}

function schemaNames(db: Database): string[] {
  return db
    .query<{ name: string }, []>("SELECT name FROM sqlite_schema ORDER BY name")
    .all()
    .map((row) => row.name);
}

const sqlite3 = Bun.which("sqlite3");

function sqlite3Output(path: string, sql: string): string {
  if (sqlite3 === null) throw new Error("sqlite3 is not installed");
  return Bun.spawnSync([sqlite3, path, sql]).stdout.toString().trim();
}

describe("creating a project database", () => {
  test("puts it in the project's folder, readable by the owner only", async () => {
    const { id } = await createdDatabase();
    expect(statSync(projectFolder(id)).mode & 0o777).toBe(0o700);
    expect(statSync(projectDatabasePath(id)).isFile()).toBe(true);
  });

  test("stamps the schema version and turns on WAL", async () => {
    const { path } = await createdDatabase();
    const db = new Database(path, { readonly: true });
    expect(db.query("PRAGMA user_version").get()).toEqual({ user_version: SCHEMA_VERSION });
    expect(db.query("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
    db.close();
  });

  test.skipIf(sqlite3 === null)("the sqlite3 shell reads the stamp and WAL mode", async () => {
    const { path } = await createdDatabase();
    expect(sqlite3Output(path, "PRAGMA user_version")).toBe(String(SCHEMA_VERSION));
    expect(sqlite3Output(path, "PRAGMA journal_mode")).toBe("wal");
  });

  test("a second create of the same project keeps one schema and the first record", async () => {
    const project = newProject("first");
    await (await createProjectDatabase(project)).close();
    const path = projectDatabasePath(project.id);
    const before = new Database(path, { readonly: true });
    const names = schemaNames(before);
    before.close();

    const again = await createProjectDatabase({ ...project, name: "second" });
    expect(await again.getProject()).toEqual(project);
    await again.close();
    const after = new Database(path, { readonly: true });
    expect(schemaNames(after)).toEqual(names);
    after.close();
  });

  test("stores no path from this machine", async () => {
    const { path } = await createdDatabase();
    const home = process.env.HACOPA_HOME ?? "";
    expect(home).not.toBe("");
    const bytes = readFileSync(path).toString("latin1");
    for (const machinePath of [home, homedir()]) expect(bytes).not.toContain(machinePath);
    if (sqlite3 !== null) {
      const dump = sqlite3Output(path, ".dump");
      expect(dump).toContain("CREATE TABLE project");
      for (const machinePath of [home, homedir()]) expect(dump).not.toContain(machinePath);
    }
  });
});

describe("opening a project database", () => {
  test("turns on foreign keys", async () => {
    const { path } = await createdDatabase();
    const db = await openDatabaseFile(path);
    expect(db.query("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    db.close();
  });

  test("a project with no database is not found", async () => {
    const error = await rejection(openProjectDatabase(Bun.randomUUIDv7()));
    expect(error.code).toBe("not-found");
  });

  test("a newer database is refused, names both versions and is left unchanged", async () => {
    const { id, path } = await createdDatabase();
    const newer = SCHEMA_VERSION + 1;
    stamp(path, newer);
    const hash = hashOf(path);

    const error = await rejection(openProjectDatabase(id));
    expect(error.code).toBe("schema-version");
    expect(error.message).toContain(`version ${newer}`);
    expect(error.message).toContain(`version ${SCHEMA_VERSION}`);
    expect(error.message).toContain("upgrade hacopa");
    expect(error.details).toEqual({ found: newer, expected: SCHEMA_VERSION });
    expect(hashOf(path)).toBe(hash);
  });

  test("an older database is refused with a message to recreate it, and left unchanged", async () => {
    const { id, path } = await createdDatabase();
    const older = SCHEMA_VERSION - 1;
    stamp(path, older);
    const hash = hashOf(path);

    const error = await rejection(openProjectDatabase(id));
    expect(error.code).toBe("schema-version");
    expect(error.message).toContain(`version ${older}`);
    expect(error.message).toContain("recreate the project");
    expect(hashOf(path)).toBe(hash);
  });

  test("a create that meets a newer database refuses it too", async () => {
    const project = newProject();
    await (await createProjectDatabase(project)).close();
    stamp(projectDatabasePath(project.id), SCHEMA_VERSION + 1);
    expect((await rejection(createProjectDatabase(project))).code).toBe("schema-version");
  });

  test("the version check accepts only the current version", () => {
    expect(() => checkSchemaVersion(SCHEMA_VERSION)).not.toThrow();
    for (const found of [0, SCHEMA_VERSION + 1]) {
      expect(() => checkSchemaVersion(found)).toThrow(HacopaError);
    }
  });
});

describe("a write transaction", () => {
  test("holds the write lock from its start, before it writes anything", async () => {
    const { path } = await createdDatabase();
    const db = await openDatabaseFile(path);
    const other = new Database(path);
    other.run("PRAGMA busy_timeout = 0");
    let seen: unknown;
    writeTransaction(db, () => {
      try {
        other.run("BEGIN IMMEDIATE");
      } catch (error) {
        seen = error;
      }
    });
    expect(String((seen as { code?: unknown } | undefined)?.code)).toBe("SQLITE_BUSY");
    other.close();
    db.close();
  });

  test("rolls back everything when the work throws", async () => {
    const { path } = await createdDatabase("kept");
    const db = await openDatabaseFile(path);
    expect(() =>
      writeTransaction(db, () => {
        db.run("UPDATE project SET name = 'lost'");
        throw new Error("stop");
      }),
    ).toThrow("stop");
    expect(db.query("SELECT name FROM project").get()).toEqual({ name: "kept" });
    db.close();
  });
});

describe("the schema", () => {
  async function withDatabase(use: (db: Database) => void): Promise<void> {
    const { path } = await createdDatabase();
    const db = await openDatabaseFile(path);
    try {
      use(db);
    } finally {
      db.close();
    }
  }

  function addStatus(db: Database, name: string, category: string, fixed = 0): number {
    const row = db
      .query<{ id: number }, [string, string, number]>(
        "INSERT INTO status (name, category, position, fixed) VALUES (?, ?, 0, ?) RETURNING id",
      )
      .get(name, category, fixed);
    if (row === null) throw new Error("no status id");
    return row.id;
  }

  function addTicket(db: Database, statusId: number, rank: string): number {
    const row = db
      .query<{ id: number }, [number, string]>(
        `INSERT INTO ticket (title, status_id, rank, created, updated, etag)
         VALUES ('t', ?, ?, 0, 0, 'aB3dE9') RETURNING id`,
      )
      .get(statusId, rank);
    if (row === null) throw new Error("no ticket id");
    return row.id;
  }

  test("holds one project record, with the default settings", async () => {
    await withDatabase((db) => {
      expect(db.query("SELECT startup_page, theme, starting_status_id FROM project").all()).toEqual(
        [{ startup_page: "board", theme: null, starting_status_id: null }],
      );
      expect(() => db.run("INSERT INTO project (id, name) VALUES ('x', 'y')")).toThrow();
      expect(() => db.run("UPDATE project SET startup_page = 'tickets'")).toThrow();
    });
  });

  test("status names are unique ignoring case, and categories are the four", async () => {
    await withDatabase((db) => {
      addStatus(db, "Todo", "unstarted");
      expect(() => addStatus(db, "TODO", "unstarted")).toThrow("UNIQUE");
      expect(() => addStatus(db, "Later", "someday")).toThrow("CHECK");
    });
  });

  test("one status is fixed, and it is in the backlog category", async () => {
    await withDatabase((db) => {
      expect(() => addStatus(db, "Todo", "unstarted", 1)).toThrow("CHECK");
      addStatus(db, "Backlog", "backlog", 1);
      expect(() => addStatus(db, "Icebox", "backlog", 1)).toThrow("UNIQUE");
    });
  });

  test("a status in use, or the starting status, cannot be deleted", async () => {
    await withDatabase((db) => {
      const used = addStatus(db, "Doing", "started");
      addTicket(db, used, "a");
      expect(() => db.run("DELETE FROM status WHERE id = ?", [used])).toThrow("FOREIGN KEY");
      const starting = addStatus(db, "Todo", "unstarted");
      db.run("UPDATE project SET starting_status_id = ?", [starting]);
      expect(() => db.run("DELETE FROM status WHERE id = ?", [starting])).toThrow("FOREIGN KEY");
    });
  });

  test("ticket ids are never reused after a delete", async () => {
    await withDatabase((db) => {
      const status = addStatus(db, "Todo", "unstarted");
      const ids = [
        addTicket(db, status, "a"),
        addTicket(db, status, "b"),
        addTicket(db, status, "c"),
      ];
      expect(ids).toEqual([1, 2, 3]);
      db.run("DELETE FROM ticket WHERE id = 3");
      expect(addTicket(db, status, "d")).toBe(4);
    });
  });

  test("ranks are unique, and an etag is 6 letters or digits", async () => {
    await withDatabase((db) => {
      const status = addStatus(db, "Todo", "unstarted");
      const id = addTicket(db, status, "a");
      expect(() => addTicket(db, status, "a")).toThrow("UNIQUE");
      for (const bad of ["abc", "abcdefg", "ab-cd!", "abcdé1"]) {
        expect(() => db.run("UPDATE ticket SET etag = ? WHERE id = ?", [bad, id])).toThrow("CHECK");
      }
    });
  });

  test("a ticket holds a tag once, whatever its case", async () => {
    await withDatabase((db) => {
      const ticket = addTicket(db, addStatus(db, "Todo", "unstarted"), "a");
      db.run("INSERT INTO ticket_tag (ticket_id, tag) VALUES (?, 'cli')", [ticket]);
      expect(() =>
        db.run("INSERT INTO ticket_tag (ticket_id, tag) VALUES (?, 'CLI')", [ticket]),
      ).toThrow("UNIQUE");
    });
  });

  test("deleting a ticket removes its tags and every dependency on it", async () => {
    await withDatabase((db) => {
      const status = addStatus(db, "Todo", "unstarted");
      const [one, three, four] = [
        addTicket(db, status, "a"),
        addTicket(db, status, "b"),
        addTicket(db, status, "c"),
      ];
      db.run("INSERT INTO ticket_tag (ticket_id, tag) VALUES (?, 'cli')", [one]);
      db.run("INSERT INTO ticket_dependency VALUES (?, ?), (?, ?), (?, ?)", [
        three,
        one,
        four,
        one,
        one,
        four,
      ]);
      db.run("DELETE FROM ticket WHERE id = ?", [one]);
      expect(db.query("SELECT count(*) AS n FROM ticket_tag").get()).toEqual({ n: 0 });
      expect(db.query("SELECT count(*) AS n FROM ticket_dependency").get()).toEqual({ n: 0 });
    });
  });

  test("a ticket cannot depend on itself or on a missing ticket", async () => {
    await withDatabase((db) => {
      const ticket = addTicket(db, addStatus(db, "Todo", "unstarted"), "a");
      expect(() => db.run("INSERT INTO ticket_dependency VALUES (?, ?)", [ticket, ticket])).toThrow(
        "CHECK",
      );
      expect(() => db.run("INSERT INTO ticket_dependency VALUES (?, 99)", [ticket])).toThrow(
        "FOREIGN KEY",
      );
    });
  });
});
