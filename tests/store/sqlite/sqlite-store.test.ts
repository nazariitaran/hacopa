import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { HacopaError } from "../../../src/core/errors.ts";
import { isEtag } from "../../../src/core/ticket.ts";
import { projectDatabasePath, projectFolder } from "../../../src/store/paths.ts";
import {
  checkSchemaVersion,
  deleteUnusedTags,
  openDatabaseFile,
  SCHEMA_VERSION,
  writeTransaction,
} from "../../../src/store/sqlite/database.ts";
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

  test("an older database is refused with a message to recreate it, and left unchanged", async () => {
    const { id, path } = await createdDatabase();
    const older = SCHEMA_VERSION - 1;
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

  test("a stamped file is out of WAL mode, so an open that switched it would change it", async () => {
    const { path } = await createdDatabase();
    stamp(path, SCHEMA_VERSION + 1);
    const db = new Database(path, { readonly: true });
    expect(db.query("PRAGMA journal_mode").get()).toEqual({ journal_mode: "delete" });
    db.close();
  });

  test("an open store sees a stamp another connection writes, and the check reads only that", async () => {
    const project = newProject();
    const store = await createProjectDatabase(project);
    const path = projectDatabasePath(project.id);
    try {
      await store.checkSchemaVersion();
      for (const found of [SCHEMA_VERSION + 1, SCHEMA_VERSION - 1]) {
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

  /** The id of a status a new project has. */
  function statusId(db: Database, name: string): number {
    const row = db
      .query<{ id: number }, [string]>("SELECT id FROM status WHERE name = ?")
      .get(name);
    if (row === null) throw new Error(`no status ${name}`);
    return row.id;
  }

  function addStatus(db: Database, name: string, flags: { fixed?: 1; starting?: 1 } = {}): number {
    const row = db
      .query<{ id: number }, [string, number, number]>(
        `INSERT INTO status (name, category, position, is_fixed, is_starting)
         VALUES (?, 'unstarted', 0, ?, ?) RETURNING id`,
      )
      .get(name, flags.fixed ?? 0, flags.starting ?? 0);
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

  function addTag(db: Database, ticketId: number, name: string): void {
    db.run("INSERT INTO tag (name) VALUES (?) ON CONFLICT (name) DO NOTHING", [name]);
    db.run("INSERT INTO ticket_tag (ticket_id, tag_id) SELECT ?, id FROM tag WHERE name = ?", [
      ticketId,
      name,
    ]);
  }

  const count = (db: Database, table: string): unknown =>
    db.query(`SELECT count(*) AS n FROM ${table}`).get();

  test("a new project holds its id and name as settings, the four statuses, and nothing else", async () => {
    const project = newProject("demo");
    await (await createProjectDatabase(project)).close();
    const db = await openDatabaseFile(projectDatabasePath(project.id));
    expect(db.query("SELECT key, value FROM setting ORDER BY key").all()).toEqual([
      { key: "project-id", value: project.id },
      { key: "project-name", value: "demo" },
    ]);
    expect(
      db
        .query("SELECT id, name, category, position, is_fixed, is_starting FROM status ORDER BY id")
        .all(),
    ).toEqual([
      { id: 1, name: "Backlog", category: "backlog", position: 0, is_fixed: 1, is_starting: 0 },
      { id: 2, name: "To do", category: "unstarted", position: 1, is_fixed: 0, is_starting: 1 },
      { id: 3, name: "In progress", category: "started", position: 2, is_fixed: 0, is_starting: 0 },
      { id: 4, name: "Done", category: "complete", position: 3, is_fixed: 0, is_starting: 0 },
    ]);
    for (const table of [
      "ticket",
      "tag",
      "ticket_tag",
      "ticket_dependency",
      "milestone",
      "plan",
      "plan_ticket",
      "plan_milestone",
    ]) {
      expect(count(db, table)).toEqual({ n: 0 });
    }
    db.close();
  });

  test("a setting key holds one value", async () => {
    await withDatabase((db) => {
      expect(() =>
        db.run("INSERT INTO setting (key, value) VALUES ('project-name', 'other')"),
      ).toThrow("UNIQUE");
    });
  });

  test("status names are unique ignoring case", async () => {
    await withDatabase((db) => {
      expect(() => addStatus(db, "TO DO")).toThrow("UNIQUE");
    });
  });

  test("at most one status is fixed and at most one is the starting status", async () => {
    await withDatabase((db) => {
      expect(() => addStatus(db, "Icebox", { fixed: 1 })).toThrow("UNIQUE");
      expect(() => addStatus(db, "Next", { starting: 1 })).toThrow("UNIQUE");
      addStatus(db, "Review");
      addStatus(db, "Blocked");
    });
  });

  test("a status that tickets use cannot be deleted", async () => {
    await withDatabase((db) => {
      const used = statusId(db, "In progress");
      addTicket(db, used, "a");
      expect(() => db.run("DELETE FROM status WHERE id = ?", [used])).toThrow("FOREIGN KEY");
    });
  });

  test("ticket ids are never reused after a delete", async () => {
    await withDatabase((db) => {
      const status = statusId(db, "To do");
      const ids = ["a", "b", "c"].map((rank) => addTicket(db, status, rank));
      expect(ids).toEqual([1, 2, 3]);
      db.run("DELETE FROM ticket WHERE id = 3");
      expect(addTicket(db, status, "d")).toBe(4);
    });
  });

  test("ranks are unique, and a description may be empty", async () => {
    await withDatabase((db) => {
      const status = statusId(db, "To do");
      const id = addTicket(db, status, "a");
      expect(() => addTicket(db, status, "a")).toThrow("UNIQUE");
      expect(db.query("SELECT description FROM ticket WHERE id = ?").get(id)).toEqual({
        description: null,
      });
    });
  });

  test("a tag name is unique ignoring case, and a ticket holds a tag once", async () => {
    await withDatabase((db) => {
      const ticket = addTicket(db, statusId(db, "To do"), "a");
      addTag(db, ticket, "cli");
      expect(() => db.run("INSERT INTO tag (name) VALUES ('CLI')")).toThrow("UNIQUE");
      expect(() =>
        db.run("INSERT INTO ticket_tag (ticket_id, tag_id) SELECT ?, id FROM tag", [ticket]),
      ).toThrow("UNIQUE");
    });
  });

  test("renaming a tag changes one row and every ticket shows the new name", async () => {
    await withDatabase((db) => {
      const status = statusId(db, "To do");
      const tickets = ["a", "b", "c"].map((rank) => addTicket(db, status, rank));
      for (const ticket of tickets) addTag(db, ticket, "cli");
      expect(db.run("UPDATE tag SET name = 'command-line' WHERE name = 'cli'").changes).toBe(1);
      const names = db
        .query<{ name: string }, []>(
          "SELECT tag.name FROM ticket_tag JOIN tag ON tag.id = ticket_tag.tag_id",
        )
        .all();
      expect(names).toEqual(tickets.map(() => ({ name: "command-line" })));
    });
  });

  test("a tag that tickets use cannot be deleted", async () => {
    await withDatabase((db) => {
      addTag(db, addTicket(db, statusId(db, "To do"), "a"), "cli");
      expect(() => db.run("DELETE FROM tag")).toThrow("FOREIGN KEY");
    });
  });

  test("deleting a ticket removes its tags and every dependency on it", async () => {
    await withDatabase((db) => {
      const status = statusId(db, "To do");
      const one = addTicket(db, status, "a");
      const two = addTicket(db, status, "b");
      const three = addTicket(db, status, "c");
      addTag(db, one, "cli");
      db.run("INSERT INTO ticket_dependency VALUES (?, ?), (?, ?), (?, ?)", [
        two,
        one,
        three,
        one,
        one,
        three,
      ]);
      db.run("DELETE FROM ticket WHERE id = ?", [one]);
      expect(count(db, "ticket_tag")).toEqual({ n: 0 });
      expect(count(db, "ticket_dependency")).toEqual({ n: 0 });
    });
  });

  function addMilestone(db: Database, name: string): number {
    const row = db
      .query<{ id: number }, [string]>(
        "INSERT INTO milestone (name, position, etag) VALUES (?, 0, 'AAAAAA') RETURNING id",
      )
      .get(name);
    if (row === null) throw new Error("no milestone id");
    return row.id;
  }

  test("a milestone name is unique ignoring case, and a milestone has no date unless given one", async () => {
    await withDatabase((db) => {
      const id = addMilestone(db, "Alpha");
      expect(() => addMilestone(db, "ALPHA")).toThrow("UNIQUE");
      expect(db.query("SELECT date FROM milestone WHERE id = ?").get(id)).toEqual({ date: null });
    });
  });

  test("a milestone that tickets are in cannot be deleted, and a ticket names an existing one", async () => {
    await withDatabase((db) => {
      const milestone = addMilestone(db, "Alpha");
      const ticket = addTicket(db, statusId(db, "To do"), "a");
      expect(db.query("SELECT milestone_id FROM ticket WHERE id = ?").get(ticket)).toEqual({
        milestone_id: null,
      });
      db.run("UPDATE ticket SET milestone_id = ? WHERE id = ?", [milestone, ticket]);
      expect(() => db.run("DELETE FROM milestone")).toThrow("FOREIGN KEY");
      expect(() => db.run("UPDATE ticket SET milestone_id = 99")).toThrow("FOREIGN KEY");
    });
  });

  test("milestone ids are never reused after a delete", async () => {
    await withDatabase((db) => {
      expect([addMilestone(db, "a"), addMilestone(db, "b")]).toEqual([1, 2]);
      db.run("DELETE FROM milestone WHERE id = 2");
      expect(addMilestone(db, "c")).toBe(3);
    });
  });

  function addPlan(db: Database, name: string): number {
    const row = db
      .query<{ id: number }, [string]>(
        "INSERT INTO plan (name, lanes, etag) VALUES (?, 'none', 'AAAAAA') RETURNING id",
      )
      .get(name);
    if (row === null) throw new Error("no plan id");
    return row.id;
  }

  test("a plan name is unique ignoring case, and plan ids are never reused after a delete", async () => {
    await withDatabase((db) => {
      expect([addPlan(db, "a"), addPlan(db, "b")]).toEqual([1, 2]);
      expect(() => addPlan(db, "A")).toThrow("UNIQUE");
      db.run("DELETE FROM plan WHERE id = 2");
      expect(addPlan(db, "c")).toBe(3);
    });
  });

  test("a plan lists a ticket or a milestone once, in one of its lists", async () => {
    await withDatabase((db) => {
      const plan = addPlan(db, "p");
      const ticket = addTicket(db, statusId(db, "To do"), "a");
      const milestone = addMilestone(db, "Alpha");
      db.run("INSERT INTO plan_ticket VALUES (?, ?, 1)", [plan, ticket]);
      db.run("INSERT INTO plan_milestone VALUES (?, ?, 0)", [plan, milestone]);
      expect(() => db.run("INSERT INTO plan_ticket VALUES (?, ?, 0)", [plan, ticket])).toThrow(
        "UNIQUE",
      );
      expect(() =>
        db.run("INSERT INTO plan_milestone VALUES (?, ?, 1)", [plan, milestone]),
      ).toThrow("UNIQUE");
      expect(() => db.run("INSERT INTO plan_ticket VALUES (?, 99, 1)", [plan])).toThrow(
        "FOREIGN KEY",
      );
      expect(() => db.run("INSERT INTO plan_milestone VALUES (?, 99, 1)", [plan])).toThrow(
        "FOREIGN KEY",
      );
    });
  });

  test("a ticket or milestone a plan lists cannot be deleted, and deleting the plan removes its rows", async () => {
    await withDatabase((db) => {
      const plan = addPlan(db, "p");
      const ticket = addTicket(db, statusId(db, "To do"), "a");
      const milestone = addMilestone(db, "Alpha");
      db.run("INSERT INTO plan_ticket VALUES (?, ?, 1)", [plan, ticket]);
      db.run("INSERT INTO plan_milestone VALUES (?, ?, 1)", [plan, milestone]);
      expect(() => db.run("DELETE FROM ticket")).toThrow("FOREIGN KEY");
      expect(() => db.run("DELETE FROM milestone")).toThrow("FOREIGN KEY");
      db.run("DELETE FROM plan");
      expect([count(db, "plan_ticket"), count(db, "plan_milestone")]).toEqual([{ n: 0 }, { n: 0 }]);
      db.run("DELETE FROM ticket");
      db.run("DELETE FROM milestone");
    });
  });

  test("a dependency names an existing ticket", async () => {
    await withDatabase((db) => {
      const ticket = addTicket(db, statusId(db, "To do"), "a");
      expect(() => db.run("INSERT INTO ticket_dependency VALUES (?, 99)", [ticket])).toThrow(
        "FOREIGN KEY",
      );
    });
  });
});

describe("unused tags", () => {
  test("are deleted, and tags still in use are kept", async () => {
    const { path } = await createdDatabase();
    const db = await openDatabaseFile(path);
    for (const rank of ["a", "b"]) {
      db.run(
        `INSERT INTO ticket (title, status_id, rank, created, updated, etag)
         VALUES ('t', 1, ?, 0, 0, 'aB3dE9')`,
        [rank],
      );
    }
    db.run("INSERT INTO tag (name) VALUES ('cli'), ('tui')");
    db.run("INSERT INTO ticket_tag VALUES (1, 1), (2, 1), (2, 2)");

    writeTransaction(db, () => {
      db.run("DELETE FROM ticket WHERE id = 2");
      deleteUnusedTags(db);
    });
    expect(db.query("SELECT name FROM tag").all()).toEqual([{ name: "cli" }]);
    db.close();
  });
});

describe("removing a status", () => {
  test("moves the tickets it holds with a new etag and update time, and lists them", async () => {
    const project = newProject();
    const store = await createProjectDatabase(project);
    const db = new Database(projectDatabasePath(project.id));
    try {
      const statuses = await store.listStatuses();
      const id = (name: string): number => statuses.find((s) => s.name === name)?.id ?? 0;
      const insert = db.query<{ id: number }, [number, string]>(
        `INSERT INTO ticket (title, status_id, rank, created, updated, etag)
         VALUES ('t', ?, ?, 0, 0, 'aB3dE9') RETURNING id`,
      );
      const ticketIn = (status: string, rank: string): number =>
        insert.get(id(status), rank)?.id ?? 0;
      const moving = [ticketIn("In progress", "a"), ticketIn("In progress", "c")];
      const staying = ticketIn("Done", "b");

      const now = Date.UTC(2026, 10, 22);
      const removal = await store.removeStatus("In progress", now, "To do");
      expect(removal.movedTicketIds).toEqual(moving);
      const rows = db
        .query<{ id: number; status_id: number; etag: string; updated: number }, []>(
          "SELECT id, status_id, etag, updated FROM ticket ORDER BY id",
        )
        .all();
      expect(rows.map((row) => [row.id, row.status_id])).toEqual([
        ...moving.map((ticket) => [ticket, id("To do")]),
        [staying, id("Done")],
      ]);
      for (const row of rows.slice(0, 2)) {
        expect(isEtag(row.etag)).toBe(true);
        expect(row.etag).not.toBe("aB3dE9");
        expect(row.updated).toBe(now);
      }
      expect(rows[2]).toEqual({ id: staying, status_id: id("Done"), etag: "aB3dE9", updated: 0 });
    } finally {
      db.close();
      await store.close();
    }
  });
});
