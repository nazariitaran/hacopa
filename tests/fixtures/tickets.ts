// A project with many tickets, for the tests and benchmarks that need a large list. It writes the
// rows in one transaction, so it is fast; the tickets are what the store would write.

import { isProjectId, type ProjectId } from "../../src/core/ids.ts";
import { rankAfter } from "../../src/core/rank.ts";
import { newEtag } from "../../src/core/ticket.ts";
import { projectDatabasePath } from "../../src/store/paths.ts";
import { addProject } from "../../src/store/registry.ts";
import { openDatabaseFile, writeTransaction } from "../../src/store/sqlite/database.ts";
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
}

export interface TicketFixture {
  readonly id: ProjectId;
  readonly name: string;
  readonly env: { readonly HACOPA_HOME: string };
  readonly databasePath: string;
  /** The ticket ids in rank order, which is not id order. */
  readonly rankOrder: readonly number[];
}

/** A small seeded generator, so a fixture is the same on every run. */
function generator(seed: number): () => number {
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
 * some with tags, an assignee or a description, ranked in a shuffled order.
 */
export async function buildTicketFixture(options: TicketFixtureOptions): Promise<TicketFixture> {
  const env = { HACOPA_HOME: options.home };
  const name = options.name ?? "bench";
  const count = options.tickets ?? 4000;
  const random = generator(options.seed ?? 1);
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
      const insert = db.query(
        `INSERT INTO ticket (title, description, status_id, assignee, rank, created, updated, etag)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (let n = 0; n < count; n++) {
        const status = statuses[n % statuses.length];
        if (status === undefined) throw new Error("the project has no statuses");
        const created = START + n * 60_000;
        insert.run(
          `Ticket ${n + 1}`,
          n % 3 === 0 ? null : `Description of ticket ${n + 1}.\n\nA second paragraph.`,
          status.id,
          n % 4 === 3 ? null : (FIXTURE_ASSIGNEES[n % 4] ?? null),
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
