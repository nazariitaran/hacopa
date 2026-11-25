import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createLogger, type Logger } from "../../../src/log/logger.ts";
import { openProject, type ProjectHandle } from "../../../src/service/projects.ts";
import { type AppStore, createAppStore } from "../../../src/tui/state/app-state.ts";
import {
  buildTicketFixture,
  type TicketFixture,
  type TicketFixtureOptions,
} from "../../fixtures/tickets.ts";
import { freshHome } from "../../workspace.ts";

export interface LoadedApp {
  app: AppStore;
  handle: ProjectHandle;
  fixture: TicketFixture;
  log: Logger;
  /** Today's log file, as raw text. */
  logText(): string;
}

const open: ProjectHandle[] = [];

/** Closes every handle `loadedApp` opened; call it from `afterEach`. */
export async function closeHandles(): Promise<void> {
  for (const handle of open.splice(0)) await handle.close();
}

/**
 * A registered project with `tickets` tickets in a data folder of its own, loaded into a new state.
 * `prepare` runs before the state is created, with the project open; `options` go to the fixture.
 */
export async function loadedApp(
  tickets = 3,
  prepare: (handle: ProjectHandle, env: TicketFixture["env"]) => unknown = () => {},
  options: Pick<TicketFixtureOptions, "milestones"> = {},
): Promise<LoadedApp> {
  const home = freshHome();
  const fixture = await buildTicketFixture({ ...options, home, tickets, name: "demo" });
  const handle = await openProject(
    { id: fixture.id, name: fixture.name, folders: [] },
    fixture.env,
  );
  open.push(handle);
  await prepare(handle, fixture.env);
  const log = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "tui" });
  const app = createAppStore({ log, env: fixture.env });
  if (!(await app.actions.load(handle))) throw new Error("the fixture project did not load");
  const logText = () => (existsSync(log.file()) ? readFileSync(log.file(), "utf8") : "");
  return { app, handle, fixture, log, logText };
}

export function logLines(text: string): Record<string, unknown>[] {
  return text
    .trim()
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line));
}

/** Sets the version stamp through a connection of its own, as another hacopa would. */
export function stampDatabase(path: string, version: number): void {
  const db = new Database(path);
  db.run(`PRAGMA user_version = ${version}`);
  db.close();
}

/** The database file and its write-ahead log. */
export function databaseHash(path: string): string {
  const hasher = new Bun.CryptoHasher("sha256");
  for (const file of [path, `${path}-wal`]) {
    hasher.update(file);
    if (existsSync(file)) hasher.update(readFileSync(file));
  }
  return hasher.digest("hex");
}

export function ticketRows(path: string): number {
  const db = new Database(path, { readonly: true });
  try {
    return db.query<{ n: number }, []>("SELECT count(*) AS n FROM ticket").get()?.n ?? -1;
  } finally {
    db.close();
  }
}
