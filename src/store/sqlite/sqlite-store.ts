import type { Database } from "bun:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import { HacopaError } from "../../core/errors.ts";
import { projectDatabasePath, projectFolder } from "../paths.ts";
import type { ProjectRecord, Store } from "../store.ts";
import { createDatabaseFile, openDatabaseFile, writeTransaction } from "./database.ts";

type Env = Readonly<Record<string, string | undefined>>;

export class SqliteStore implements Store {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  #write<T>(work: () => T): T {
    return writeTransaction(this.#db, work);
  }

  #project(): ProjectRecord {
    const row = this.#db.query<ProjectRecord, []>("SELECT id, name FROM project").get();
    if (row === null) throw new HacopaError("unexpected", "the project database has no project");
    return row;
  }

  async getProject(): Promise<ProjectRecord> {
    return this.#project();
  }

  async renameProject(name: string): Promise<ProjectRecord> {
    return this.#write(() => {
      this.#db.run("UPDATE project SET name = ?", [name]);
      return this.#project();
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
