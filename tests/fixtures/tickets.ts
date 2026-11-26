// A project with many tickets, for the tests and benchmarks that need a large list. It writes the
// rows in one transaction, so it is fast; the tickets are what the store would write.

import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { isProjectId, type ProjectId } from "../../src/core/ids.ts";
import { rankAfter } from "../../src/core/rank.ts";
import { newEtag } from "../../src/core/ticket.ts";
import { dataFolder, projectDatabasePath } from "../../src/store/paths.ts";
import { addProject } from "../../src/store/registry.ts";
import {
  deleteUnusedTags,
  openDatabaseFile,
  writeTransaction,
} from "../../src/store/sqlite/database.ts";
import { createProjectDatabase } from "../../src/store/sqlite/sqlite-store.ts";
import { readStatuses } from "../../src/store/sqlite/status-rows.ts";

export const FIXTURE_TAGS = ["cli", "tui", "docs", "bug", "perf", "storage"] as const;
export const FIXTURE_ASSIGNEES = ["ada", "grace", "linus"] as const;
const START = Date.UTC(2026, 0, 1);

export interface TicketFixtureOptions {
  /** The data folder: an absolute path that is never the real `~/.hacopa`. */
  readonly home: string;
  readonly name?: string;
  readonly tickets?: number;
  readonly seed?: number;
  /** How many dependencies to add, each from a ticket to one with a lower id, so none is a cycle. */
  readonly dependencies?: number;
  /** How many milestones to make (none by default); every ticket is then in one of them. */
  readonly milestones?: number;
}

export interface TicketFixture {
  readonly id: ProjectId;
  readonly name: string;
  readonly env: { readonly HACOPA_HOME: string };
  readonly databasePath: string;
  /** The ticket ids in rank order, which is not id order. */
  readonly rankOrder: readonly number[];
}

function canonical(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

/** Scripts outside `bun test` use the fixture too, without the preload's guard. */
export function checkNotRealDataFolder(env: { readonly HACOPA_HOME: string }): void {
  const data = canonical(dataFolder(env));
  const real = canonical(join(homedir(), ".hacopa"));
  const rel = relative(real, data);
  if (env.HACOPA_HOME === "" || rel === "" || !(rel.startsWith("..") || isAbsolute(rel))) {
    throw new Error(`refusing to build a fixture in the real data folder: ${data}`);
  }
}

/** A small seeded generator, so a fixture is the same on every run. */
export function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/**
 * Creates a registered project with `tickets` tickets (4,000 by default) spread over every status,
 * some with tags, an assignee or a description, ranked in a shuffled order, `dependencies`
 * dependencies (none by default), and the tickets spread over `milestones` milestones (none by
 * default).
 */
export async function buildTicketFixture(options: TicketFixtureOptions): Promise<TicketFixture> {
  const env = { HACOPA_HOME: options.home };
  checkNotRealDataFolder(env);
  const name = options.name ?? "bench";
  const count = options.tickets ?? 4000;
  const random = generator(options.seed ?? 1);
  const wanted = options.dependencies ?? 0;
  const milestones = options.milestones ?? 0;
  if (wanted > (count * (count - 1)) / 2) {
    throw new Error(`${count} tickets cannot hold ${wanted} dependencies, each to a lower id`);
  }
  const id = Bun.randomUUIDv7();
  if (!isProjectId(id)) throw new Error("a new project id is malformed");

  await (await createProjectDatabase({ id, name }, env)).close();
  addProject({ id, name, folders: [] }, { env });

  const ranks: string[] = [];
  for (let n = 0; n < count; n++) ranks.push(rankAfter(ranks.at(-1) ?? null));
  const slots = ranks.map((_, n) => n);
  for (let n = slots.length - 1; n > 0; n--) {
    const other = Math.floor(random() * (n + 1));
    [slots[n], slots[other]] = [slots[other] ?? 0, slots[n] ?? 0];
  }

  const databasePath = projectDatabasePath(id, env);
  const db = await openDatabaseFile(databasePath);
  try {
    writeTransaction(db, () => {
      const statuses = readStatuses(db);
      const milestone = db.query<{ id: number }, [string, number, string]>(
        "INSERT INTO milestone (name, position, etag) VALUES (?, ?, ?) RETURNING id",
      );
      const milestoneIds: number[] = [];
      for (let n = 0; n < milestones; n++) {
        const row = milestone.get(`Milestone ${n + 1}`, n, newEtag());
        if (row === null) throw new Error("a fixture milestone was not inserted");
        milestoneIds.push(row.id);
      }
      const insert = db.query(
        `INSERT INTO ticket
           (title, description, status_id, assignee, milestone_id, rank, created, updated, etag)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (let n = 0; n < count; n++) {
        // The assignee repeats every four tickets; the shift keeps the status from following it.
        const status = statuses[(n + Math.floor(n / 4)) % statuses.length];
        if (status === undefined) throw new Error("the project has no statuses");
        const created = START + n * 60_000;
        insert.run(
          `Ticket ${n + 1}`,
          n % 3 === 0 ? null : `Description of ticket ${n + 1}.\n\nA second paragraph.`,
          status.id,
          n % 4 === 3 ? null : (FIXTURE_ASSIGNEES[n % 4] ?? null),
          milestoneIds[n % milestones] ?? null,
          ranks[slots[n] ?? 0] ?? "",
          created,
          created + (n % 7) * 3_600_000,
          newEtag(),
        );
      }
      db.run(`INSERT INTO tag (name) VALUES ${FIXTURE_TAGS.map(() => "(?)").join(", ")}`, [
        ...FIXTURE_TAGS,
      ]);
      const link = db.query("INSERT INTO ticket_tag (ticket_id, tag_id) VALUES (?, ?)");
      for (let ticket = 1; ticket <= count; ticket++) {
        const first = ticket % FIXTURE_TAGS.length;
        if (ticket % 5 !== 0) link.run(ticket, first + 1);
        if (ticket % 3 === 0) link.run(ticket, ((first + 2) % FIXTURE_TAGS.length) + 1);
      }
      // A small ticket count leaves some tags unused, and no tag outlives its last ticket.
      deleteUnusedTags(db);

      const edges = new Set<string>();
      const depend = db.query(
        "INSERT INTO ticket_dependency (ticket_id, depends_on_id) VALUES (?, ?)",
      );
      while (edges.size < wanted) {
        const ticket = 2 + Math.floor(random() * (count - 1));
        const dependsOn = 1 + Math.floor(random() * (ticket - 1));
        const key = `${ticket} ${dependsOn}`;
        if (edges.has(key)) continue;
        edges.add(key);
        depend.run(ticket, dependsOn);
      }
    });
  } finally {
    db.close();
  }

  const rankOrder = slots
    .map((slot, n) => ({ id: n + 1, slot }))
    .sort((a, b) => a.slot - b.slot)
    .map((ticket) => ticket.id);
  return { id, name, env, databasePath, rankOrder };
}
