import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { matchQuote } from "../../../src/core/markdown/anchors.ts";
import { parsePage, segmentsOf } from "../../../src/core/markdown/segments.ts";
import { createLogger, type Logger } from "../../../src/log/logger.ts";
import { openProject, type ProjectHandle } from "../../../src/service/projects.ts";
import { setUserSetting } from "../../../src/service/user-settings.ts";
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
 * The icons are the Unicode set, whose glyphs a test can spell, unless `prepare` sets them.
 */
export async function loadedApp(
  tickets = 3,
  prepare: (handle: ProjectHandle, env: TicketFixture["env"]) => unknown = () => {},
  options: Pick<TicketFixtureOptions, "milestones"> = {},
): Promise<LoadedApp> {
  const home = freshHome();
  const fixture = await buildTicketFixture({ ...options, home, tickets, name: "demo" });
  setUserSetting(fixture.env, "icons", "unicode");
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

/** The kind of the screen on top of the stack. */
export function topKind(loaded: { app: AppStore }): string | undefined {
  return loaded.app.getState().screens.at(-1)?.kind;
}

/** The kinds of the screens on the stack, the top last. */
export function screenKinds(loaded: { app: AppStore }): string[] {
  return loaded.app.getState().screens.map((screen) => screen.kind);
}

/** The anchor of the one place `quote` matches in the page `body`, as a new thread takes it. */
export function anchorFor(body: string, quote: string) {
  const match = matchQuote(segmentsOf(parsePage(body)), quote);
  if (match.kind !== "matched") throw new Error(`quote not matched: ${quote} (${match.kind})`);
  return match.occurrence.anchor;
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
