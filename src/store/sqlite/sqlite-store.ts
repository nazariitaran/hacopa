import type { Database } from "bun:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import { HacopaError } from "../../core/errors.ts";
import { checkProjectName } from "../../core/project.ts";
import {
  checkNotFixed,
  checkNotStarting,
  checkOtherStatus,
  checkStatusCategory,
  checkStatusName,
  checkStatusNameFree,
  isStatusCategory,
  reorderedIds,
  type StatusPlace,
  type StatusRecord,
  type StatusRemoval,
  statusNameTaken,
} from "../../core/status.ts";
import { projectDatabasePath, projectFolder } from "../paths.ts";
import type { ProjectRecord, Store } from "../store.ts";
import { createDatabaseFile, openDatabaseFile, SETTING, writeTransaction } from "./database.ts";

type Env = Readonly<Record<string, string | undefined>>;

interface StatusRow {
  id: number;
  name: string;
  category: string;
  position: number;
  is_starting: number;
  is_fixed: number;
}

function toStatus(row: StatusRow): StatusRecord {
  if (!isStatusCategory(row.category)) {
    throw new HacopaError("unexpected", `status ${row.id} has an unknown category`, { id: row.id });
  }
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    position: row.position,
    isStarting: row.is_starting === 1,
    isFixed: row.is_fixed === 1,
  };
}

function isUniqueNameViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    error.code === "SQLITE_CONSTRAINT_UNIQUE" &&
    error.message.includes("status.name")
  );
}

function statusById(statuses: readonly StatusRecord[], id: number): StatusRecord {
  const status = statuses.find((s) => s.id === id);
  if (status === undefined) {
    throw new HacopaError("not-found", `no status has id ${id}`, { id });
  }
  return status;
}

/** A status given as a value, such as a move target. */
function otherStatusById(statuses: readonly StatusRecord[], id: number): StatusRecord {
  const status = statuses.find((s) => s.id === id);
  if (status === undefined) {
    throw new HacopaError("validation", `no status has id ${id}`, { rule: "unknown-status", id });
  }
  return status;
}

export class SqliteStore implements Store {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  #write<T>(work: () => T): T {
    return writeTransaction(this.#db, work);
  }

  #setting(key: string): string | undefined {
    const row = this.#db
      .query<{ value: string }, [string]>("SELECT value FROM setting WHERE key = ?")
      .get(key);
    return row?.value;
  }

  #project(): ProjectRecord {
    const id = this.#setting(SETTING.projectId);
    const name = this.#setting(SETTING.projectName);
    if (id === undefined || name === undefined) {
      throw new HacopaError("unexpected", "the project database has no project id or name");
    }
    return { id, name };
  }

  async getProject(): Promise<ProjectRecord> {
    return this.#project();
  }

  async renameProject(name: string): Promise<ProjectRecord> {
    checkProjectName(name);
    return this.#write(() => {
      this.#db.run("UPDATE setting SET value = ? WHERE key = ?", [name, SETTING.projectName]);
      return this.#project();
    });
  }

  #statuses(): StatusRecord[] {
    return this.#db
      .query<StatusRow, []>(
        "SELECT id, name, category, position, is_starting, is_fixed FROM status ORDER BY position, id",
      )
      .all()
      .map(toStatus);
  }

  #status(id: number): StatusRecord {
    return statusById(this.#statuses(), id);
  }

  /** Gives the statuses the positions 0 to n - 1 in the order of `ids`. */
  #renumber(ids: readonly number[]): void {
    const update = this.#db.query("UPDATE status SET position = ? WHERE id = ? AND position <> ?");
    ids.forEach((id, position) => {
      update.run(position, id, position);
    });
  }

  /** Runs a write that sets a status name. The unique index backs up the check in code. */
  #writeName<T>(name: string, work: () => T): T {
    try {
      return this.#write(work);
    } catch (error) {
      if (isUniqueNameViolation(error)) throw statusNameTaken(name);
      throw error;
    }
  }

  async listStatuses(): Promise<StatusRecord[]> {
    return this.#statuses();
  }

  async addStatus(name: string, category: string): Promise<StatusRecord> {
    checkStatusName(name);
    const checked = checkStatusCategory(category);
    return this.#writeName(name, () => {
      const statuses = this.#statuses();
      checkStatusNameFree(name, statuses);
      const position = Math.max(-1, ...statuses.map((s) => s.position)) + 1;
      const row = this.#db
        .query<{ id: number }, [string, string, number]>(
          "INSERT INTO status (name, category, position) VALUES (?, ?, ?) RETURNING id",
        )
        .get(name, checked, position);
      if (row === null) throw new HacopaError("unexpected", "a new status got no id");
      return this.#status(row.id);
    });
  }

  async renameStatus(id: number, name: string): Promise<StatusRecord> {
    checkStatusName(name);
    return this.#writeName(name, () => {
      const statuses = this.#statuses();
      checkNotFixed(statusById(statuses, id), "rename");
      checkStatusNameFree(name, statuses, id);
      this.#db.run("UPDATE status SET name = ? WHERE id = ?", [name, id]);
      return this.#status(id);
    });
  }

  async moveStatus(id: number, place: StatusPlace, anchor: number): Promise<StatusRecord[]> {
    return this.#write(() => {
      const statuses = this.#statuses();
      const moving = statusById(statuses, id);
      checkOtherStatus(moving, otherStatusById(statuses, anchor), "place");
      this.#renumber(reorderedIds(statuses, id, place, anchor));
      return this.#statuses();
    });
  }

  async removeStatus(id: number, moveTo?: number): Promise<StatusRemoval> {
    return this.#write(() => {
      const statuses = this.#statuses();
      const removed = statusById(statuses, id);
      checkNotFixed(removed, "remove");
      checkNotStarting(removed);
      const target =
        moveTo === undefined ? statuses.find((s) => s.isFixed) : otherStatusById(statuses, moveTo);
      if (target === undefined) throw new HacopaError("unexpected", "the project has no Backlog");
      checkOtherStatus(removed, target, "move-to");
      const movedTicketIds = this.#db
        .query<{ id: number }, [number]>("SELECT id FROM ticket WHERE status_id = ? ORDER BY id")
        .all(id)
        .map((row) => row.id);
      this.#db.run("UPDATE ticket SET status_id = ? WHERE status_id = ?", [target.id, id]);
      this.#db.run("DELETE FROM status WHERE id = ?", [id]);
      const left = this.#statuses();
      this.#renumber(left.map((s) => s.id));
      return { removed, movedTo: this.#status(target.id), movedTicketIds };
    });
  }

  async setStartingStatus(id: number): Promise<StatusRecord> {
    return this.#write(() => {
      this.#status(id);
      this.#db.run("UPDATE status SET is_starting = 0 WHERE is_starting = 1 AND id <> ?", [id]);
      this.#db.run("UPDATE status SET is_starting = 1 WHERE id = ?", [id]);
      return this.#status(id);
    });
  }

  async close(): Promise<void> {
    this.#db.close();
  }
}

/**
 * Creates the project's folder and database. Several processes creating the same project at once
 * end with one schema, and each gets a store.
 */
export async function createProjectDatabase(
  project: ProjectRecord,
  env: Env = process.env,
): Promise<Store> {
  checkProjectName(project.name);
  mkdirSync(projectFolder(project.id, env), { recursive: true, mode: 0o700 });
  return new SqliteStore(await createDatabaseFile(projectDatabasePath(project.id, env), project));
}

export async function openProjectDatabase(id: string, env: Env = process.env): Promise<Store> {
  const path = projectDatabasePath(id, env);
  if (!existsSync(path)) {
    throw new HacopaError("not-found", `project ${id} has no database`, { project: id });
  }
  return new SqliteStore(await openDatabaseFile(path));
}
