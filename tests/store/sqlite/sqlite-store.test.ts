import { Database, SQLiteError } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { HacopaError } from "../../../src/core/errors.ts";
import { projectDatabasePath, projectFolder } from "../../../src/store/paths.ts";
import {
  checkSchemaVersion,
  openDatabaseFile,
  SCHEMA_VERSION,
  writeTransaction,
} from "../../../src/store/sqlite/database.ts";
import { BASELINE_VERSION } from "../../../src/store/sqlite/migrations.ts";
import {
  createProjectDatabase,
  openProjectDatabase,
} from "../../../src/store/sqlite/sqlite-store.ts";
import { newProject, rejectionOf } from "../contract/helpers.ts";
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

/**
 * Leaves the file out of WAL mode too, so a refused open that switched it to WAL before the version
 * check would change the file.
 */
function stamp(path: string, version: number): void {
  const db = new Database(path);
  db.run("PRAGMA journal_mode = DELETE");
  db.run(`PRAGMA user_version = ${version}`);
  db.close();
}

function hashOf(path: string): string {
  return new Bun.CryptoHasher("sha256").update(readFileSync(path)).digest("hex");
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
  const result = Bun.spawnSync([sqlite3, path, sql]);
  if (result.exitCode !== 0) {
    throw new Error(`sqlite3 exited with ${result.exitCode}: ${result.stderr.toString().trim()}`);
  }
  return result.stdout.toString().trim();
}

describe("creating a project database", () => {
  test("a refused create leaves no project folder", async () => {
    const project = newProject("");
    expect((await rejectionOf(createProjectDatabase(project))).code).toBe("validation");
    expect(existsSync(projectFolder(project.id))).toBe(false);
  });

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
      expect(dump).toContain("CREATE TABLE setting");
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

  test("retries when switching to WAL mode hits SQLITE_BUSY", async () => {
    const { path } = await createdDatabase();
    // Put the file back in DELETE mode so opening must switch it to WAL, which returns SQLITE_BUSY
    // immediately (ignoring busy_timeout) while another connection holds a write transaction.
    stamp(path, SCHEMA_VERSION);
    const holder = new Database(path);
    holder.run("BEGIN IMMEDIATE");
    try {
      const opening = openDatabaseFile(path);
      await Bun.sleep(40);
      holder.run("COMMIT");
      holder.close();
      const db = await opening;
      try {
        expect(db.query("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
        expect(db.query("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
      } finally {
        db.close();
      }
    } finally {
      holder.close();
    }
  });

  test("a project with no database is not found", async () => {
    const error = await rejectionOf(openProjectDatabase(Bun.randomUUIDv7()));
    expect(error.code).toBe("not-found");
  });

  test("a newer database is refused, names both versions and is left unchanged", async () => {
    const { id, path } = await createdDatabase();
    const newer = SCHEMA_VERSION + 1;
    stamp(path, newer);
    const hash = hashOf(path);

    const error = await rejectionOf(openProjectDatabase(id));
    expect(error.code).toBe("schema-version");
    expect(error.message).toContain(`version ${newer}`);
    expect(error.message).toContain(`version ${SCHEMA_VERSION}`);
    expect(error.message).toContain("upgrade hacopa");
    expect(error.details).toEqual({ found: newer, expected: SCHEMA_VERSION });
    expect(hashOf(path)).toBe(hash);
  });

  test("a database below the baseline is refused with a message to recreate it, and left unchanged", async () => {
    const { id, path } = await createdDatabase();
    const older = BASELINE_VERSION - 1;
    stamp(path, older);
    const hash = hashOf(path);

    const error = await rejectionOf(openProjectDatabase(id));
    expect(error.code).toBe("schema-version");
    expect(error.message).toContain(`version ${older}`);
    expect(error.message).toContain("recreate the project");
    expect(hashOf(path)).toBe(hash);
  });

  test("a create that meets a newer database refuses it too", async () => {
    const project = newProject();
    await (await createProjectDatabase(project)).close();
    const path = projectDatabasePath(project.id);
    stamp(path, SCHEMA_VERSION + 1);
    const hash = hashOf(path);
    expect((await rejectionOf(createProjectDatabase(project))).code).toBe("schema-version");
    expect(hashOf(path)).toBe(hash);
  });

  test("an opened store keeps the methods every object has", async () => {
    const store = await createProjectDatabase(newProject());
    try {
      expect(store.toString()).toBe("[object Object]");
      expect(store.constructor.name).toBe("SqliteStore");
    } finally {
      await store.close();
    }
  });

  test("an open store sees a stamp another connection writes, and the check reads only that", async () => {
    const project = newProject();
    const store = await createProjectDatabase(project);
    const path = projectDatabasePath(project.id);
    try {
      await store.checkSchemaVersion();
      for (const found of [SCHEMA_VERSION + 1, BASELINE_VERSION - 1]) {
        const other = new Database(path);
        other.run(`PRAGMA user_version = ${found}`);
        other.close();
        const files = [path, `${path}-wal`].map(hashOf);
        const error = await rejectionOf(store.checkSchemaVersion());
        expect(error.code).toBe("schema-version");
        expect(error.details).toEqual({ found, expected: SCHEMA_VERSION });
        expect([path, `${path}-wal`].map(hashOf)).toEqual(files);
      }
    } finally {
      await store.close();
    }
  });

  test("a write after another connection raises the stamp fails with schema-version and leaves the file unchanged", async () => {
    const project = newProject();
    const store = await createProjectDatabase(project);
    const path = projectDatabasePath(project.id);
    try {
      const other = new Database(path);
      other.run(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
      other.close();
      const files = [path, `${path}-wal`].map(hashOf);
      const error = await rejectionOf(store.createTicket({ title: "Refused" }, Date.now()));
      expect(error.code).toBe("schema-version");
      expect((await rejectionOf(store.renameProject("refused"))).code).toBe("schema-version");
      expect([path, `${path}-wal`].map(hashOf)).toEqual(files);
    } finally {
      await store.close();
    }
  });

  test("the version check accepts only the current version", () => {
    expect(() => checkSchemaVersion(SCHEMA_VERSION)).not.toThrow();
    for (const found of [0, SCHEMA_VERSION + 1]) {
      expect(() => checkSchemaVersion(found)).toThrow(HacopaError);
    }
  });
});

// Raw SQL, because every Store method refuses these writes in code before SQLite would.
describe("the schema", () => {
  const SEED = [
    `INSERT INTO ticket (title, status_id, rank, created, updated, etag)
     VALUES ('t', (SELECT id FROM status WHERE name = 'To do'), 'a', 0, 0, 'aB3dE9')`,
    "INSERT INTO tag (name) VALUES ('cli')",
    "INSERT INTO milestone (name, position, etag) VALUES ('Alpha', 0, 'aB3dE9')",
    "INSERT INTO plan (name, lanes, etag) VALUES ('Roadmap', 'none', 'aB3dE9')",
    "INSERT INTO folder (parent_id, name) VALUES (NULL, 'Docs')",
    "INSERT INTO folder (parent_id, name) VALUES (1, 'Notes')",
    "INSERT INTO page (folder_id, name, created, updated, etag) VALUES (NULL, 'Home', 0, 0, 'aB3dE9')",
  ];

  async function seeded(setup: string[]): Promise<Database> {
    const db = await openDatabaseFile((await createdDatabase()).path);
    for (const sql of [...SEED, ...setup]) db.run(sql);
    return db;
  }

  const refusals: [rule: string, kind: "UNIQUE" | "FOREIGN KEY", setup: string[], write: string][] =
    [
      [
        "a setting key holds one value",
        "UNIQUE",
        [],
        "INSERT INTO setting VALUES ('project-name', 'x')",
      ],
      [
        "status names are unique ignoring case",
        "UNIQUE",
        [],
        "INSERT INTO status (name, category, position) VALUES ('TO DO', 'unstarted', 9)",
      ],
      [
        "one status is fixed",
        "UNIQUE",
        [],
        "INSERT INTO status (name, category, position, is_fixed) VALUES ('Icebox', 'backlog', 9, 1)",
      ],
      [
        "one status is the starting status",
        "UNIQUE",
        [],
        "INSERT INTO status (name, category, position, is_starting) VALUES ('Next', 'unstarted', 9, 1)",
      ],
      [
        "a status that a ticket uses cannot be deleted",
        "FOREIGN KEY",
        [],
        "DELETE FROM status WHERE name = 'To do'",
      ],
      [
        "ticket ranks are unique",
        "UNIQUE",
        [],
        `INSERT INTO ticket (title, status_id, rank, created, updated, etag)
         SELECT 'u', status_id, rank, 0, 0, etag FROM ticket`,
      ],
      ["tag names are unique ignoring case", "UNIQUE", [], "INSERT INTO tag (name) VALUES ('CLI')"],
      [
        "a ticket holds a tag once",
        "UNIQUE",
        ["INSERT INTO ticket_tag VALUES (1, 1)"],
        "INSERT INTO ticket_tag VALUES (1, 1)",
      ],
      [
        "a tag that a ticket uses cannot be deleted",
        "FOREIGN KEY",
        ["INSERT INTO ticket_tag VALUES (1, 1)"],
        "DELETE FROM tag",
      ],
      [
        "a dependency names an existing ticket",
        "FOREIGN KEY",
        [],
        "INSERT INTO ticket_dependency VALUES (1, 99)",
      ],
      [
        "milestone names are unique ignoring case",
        "UNIQUE",
        [],
        "INSERT INTO milestone (name, position, etag) VALUES ('ALPHA', 1, 'aB3dE9')",
      ],
      [
        "a milestone that a ticket is in cannot be deleted",
        "FOREIGN KEY",
        ["UPDATE ticket SET milestone_id = 1"],
        "DELETE FROM milestone",
      ],
      [
        "plan names are unique ignoring case",
        "UNIQUE",
        [],
        "INSERT INTO plan (name, lanes, etag) VALUES ('ROADMAP', 'none', 'aB3dE9')",
      ],
      [
        "top-level folder names are unique ignoring case",
        "UNIQUE",
        [],
        "INSERT INTO folder (parent_id, name) VALUES (NULL, 'DOCS')",
      ],
      [
        "folder names are unique among siblings ignoring case",
        "UNIQUE",
        [],
        "INSERT INTO folder (parent_id, name) VALUES (1, 'NOTES')",
      ],
      [
        "page names are unique in the project ignoring case, whatever the folder",
        "UNIQUE",
        [],
        "INSERT INTO page (folder_id, name, created, updated, etag) VALUES (2, 'HOME', 0, 0, 'aB3dE9')",
      ],
    ];

  test.each(refusals)("%s", async (_rule, kind, setup, write) => {
    const db = await seeded(setup);
    try {
      expect(() => db.run(write)).toThrow(`${kind} constraint failed`);
    } finally {
      db.close();
    }
  });

  test("allows more statuses that are neither fixed nor starting, and a folder name under another parent", async () => {
    const db = await seeded([
      "INSERT INTO status (name, category, position) VALUES ('Review', 'started', 9)",
      "INSERT INTO status (name, category, position) VALUES ('Blocked', 'started', 10)",
      "INSERT INTO folder (parent_id, name) VALUES (2, 'Docs')",
      "INSERT INTO folder (parent_id, name) VALUES (1, 'Docs')",
    ]);
    db.close();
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
    const name = "SELECT value FROM setting WHERE key = 'project-name'";
    expect(() =>
      writeTransaction(db, () => {
        db.run("UPDATE setting SET value = 'lost' WHERE key = 'project-name'");
        throw new Error("stop");
      }),
    ).toThrow("stop");
    expect(db.query(name).get()).toEqual({ value: "kept" });
    db.close();
  });
});

describe("a read after a newer hacopa changed the file", () => {
  /** What a newer hacopa's migration could do to the file under an open store. */
  function changeUnder(path: string, version: number): void {
    const db = new Database(path);
    db.run("ALTER TABLE ticket RENAME COLUMN assignee TO owner");
    db.run("ALTER TABLE page_thread RENAME COLUMN resolved TO is_resolved");
    db.run(`PRAGMA user_version = ${version}`);
    db.close();
  }

  test("fails with schema-version instead of the SQLite error", async () => {
    const { id, path } = await createdDatabase();
    const store = await openProjectDatabase(id);
    try {
      await store.createTicket({ title: "One" }, 1);
      changeUnder(path, SCHEMA_VERSION + 1);
      for (const read of [
        () => store.listTickets(),
        () => store.getTicket(1),
        () => store.listPageThreads(),
      ]) {
        const error = await rejectionOf(read());
        expect(error).toBeInstanceOf(HacopaError);
        expect((error as HacopaError).code).toBe("schema-version");
        expect((error as HacopaError).details).toEqual({
          found: SCHEMA_VERSION + 1,
          expected: SCHEMA_VERSION,
        });
      }
    } finally {
      await store.close();
    }
  });

  test("an SQLite error with the stamp unchanged is the SQLite error", async () => {
    const { id, path } = await createdDatabase();
    const store = await openProjectDatabase(id);
    try {
      changeUnder(path, SCHEMA_VERSION);
      const error = await store.listTickets().then(
        () => undefined,
        (caught: unknown) => caught,
      );
      expect(error).toBeInstanceOf(SQLiteError);
      expect((error as Error).message).toContain("assignee");
    } finally {
      await store.close();
    }
  });
});
