import type { Database } from "bun:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import { HacopaError } from "../../core/errors.ts";
import { checkProjectName } from "../../core/project.ts";
import { projectDatabasePath, projectFolder } from "../paths.ts";
import type { ProjectRecord, Store } from "../store.ts";
import { createDatabaseFile, openDatabaseFile, SETTING, writeTransaction } from "./database.ts";

type Env = Readonly<Record<string, string | undefined>>;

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
