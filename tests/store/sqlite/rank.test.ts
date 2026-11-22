import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { evenRanks, MAX_RANK_LENGTH, rankParts, type TicketPlace } from "../../../src/core/rank.ts";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import { openDatabaseFile } from "../../../src/store/sqlite/database.ts";
import { createProjectDatabase, SqliteStore } from "../../../src/store/sqlite/sqlite-store.ts";
import { buildTicketFixture } from "../../fixtures/tickets.ts";
import { freshHome } from "../../workspace.ts";
import { newProject } from "../contract/helpers.ts";

const NOW = Date.UTC(2026, 10, 22);

/** Runs `use` on a store over a connection the test can count the changes of. */
async function withCountedStore(
  path: string,
  use: (store: SqliteStore, db: Database) => Promise<void>,
): Promise<void> {
  const db = await openDatabaseFile(path);
  const store = new SqliteStore(db);
  try {
    await use(store, db);
  } finally {
    await store.close();
  }
}

async function withTickets(
  count: number,
  use: (store: SqliteStore, db: Database) => Promise<void>,
): Promise<void> {
  const project = newProject();
  await (await createProjectDatabase(project)).close();
  await withCountedStore(projectDatabasePath(project.id), async (store, db) => {
    for (let n = 1; n <= count; n++) await store.createTicket({ title: `Ticket ${n}` }, NOW + n);
    await use(store, db);
  });
}

function totalChanges(db: Database): number {
  return db.query<{ n: number }, []>("SELECT total_changes() AS n").get()?.n ?? 0;
}

/** Moves the ticket and returns the number of rows the move wrote. */
async function countedMove(
  store: SqliteStore,
  db: Database,
  id: number,
  place: TicketPlace,
): Promise<number> {
  const before = totalChanges(db);
  await store.moveTicket(id, place);
  return totalChanges(db) - before;
}

function rankRows(db: Database): { id: number; rank: string }[] {
  return db
    .query<{ id: number; rank: string }, []>("SELECT id, rank FROM ticket ORDER BY rank")
    .all();
}

/** The order after the move, on a plain array. */
function moved(order: readonly number[], id: number, place: TicketPlace): number[] {
  const rest = order.filter((other) => other !== id);
  if (place === "top") return [id, ...rest];
  if (place === "bottom") return [...rest, id];
  const anchor = "before" in place ? place.before : place.after;
  rest.splice(rest.indexOf(anchor) + ("before" in place ? 0 : 1), 0, id);
  return rest;
}

/** Every rank is valid, no longer than the limit, and sorts strictly after the one before. */
function expectRanksSound(rows: readonly { rank: string }[]): void {
  const bad = rows.filter((row, n) => {
    try {
      rankParts(row.rank);
    } catch {
      return true;
    }
    const previous = rows[n - 1];
    return (
      row.rank.length > MAX_RANK_LENGTH || (previous !== undefined && previous.rank >= row.rank)
    );
  });
  expect(bad).toEqual([]);
  expect(new Set(rows.map((row) => row.rank)).size).toBe(rows.length);
}

const KINDS = ["top", "bottom", "before", "after"] as const;

function placeOf(kind: (typeof KINDS)[number], anchor: number): TicketPlace {
  if (kind === "before") return { before: anchor };
  if (kind === "after") return { after: anchor };
  return kind;
}

/** A small seeded generator, so a failing case is the same on every run. */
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

describe("moving tickets", () => {
  test("10,000 random moves on 200 tickets keep the order of a plain array, ranks unique", async () => {
    const count = 200;
    await withTickets(count, async (store, db) => {
      const random = generator(42);
      const pick = () => 1 + Math.floor(random() * count);
      let order = Array.from({ length: count }, (_, n) => n + 1);
      const writes = { none: 0, one: 0, rebalance: 0 };
      for (let move = 0; move < 10_000; move++) {
        const id = pick();
        let anchor = pick();
        while (anchor === id) anchor = pick();
        const place = placeOf(KINDS[Math.floor(random() * KINDS.length)] ?? "top", anchor);
        const expected = moved(order, id, place);
        const changes = await countedMove(store, db, id, place);
        const rows = rankRows(db);
        expect({ move, place, ids: rows.map((row) => row.id) }).toEqual({
          move,
          place,
          ids: expected,
        });
        expectRanksSound(rows);
        const unchanged = expected.every((other, n) => other === order[n]);
        if (unchanged) {
          expect({ move, changes }).toEqual({ move, changes: 0 });
          writes.none++;
        } else if (changes === 1) writes.one++;
        else {
          expect({ move, changes }).toEqual({ move, changes: 2 * count });
          writes.rebalance++;
        }
        if (move % 500 === 0)
          expect((await store.listTickets()).map((t) => t.id)).toEqual(expected);
        order = expected;
      }
      expect((await store.listTickets()).map((t) => t.id)).toEqual(order);
      expect(writes.none).toBeGreaterThan(0);
      expect(writes.one).toBeGreaterThan(9000);
    });
  }, 60_000);

  test("1,000 moves in a row into the same gap all succeed and keep the order", async () => {
    const count = 200;
    await withTickets(count, async (store, db) => {
      let order = Array.from({ length: count }, (_, n) => n + 1);
      let rebalances = 0;
      for (let move = 0; move < 1000; move++) {
        // The bottom ticket goes right after ticket 1, so each move splits the gap the last one left.
        const id = order.at(-1) ?? 0;
        const place = { after: 1 };
        order = moved(order, id, place);
        if ((await countedMove(store, db, id, place)) > 1) rebalances++;
        const rows = rankRows(db);
        expect({ move, ids: rows.map((row) => row.id) }).toEqual({ move, ids: order });
        expectRanksSound(rows);
      }
      expect(rebalances).toBeGreaterThan(0);
      expect((await store.listTickets()).map((t) => t.id)).toEqual(order);
    });
  }, 60_000);

  test("a rank past the length limit rewrites every rank short, keeping etags and update times", async () => {
    const count = 10;
    await withTickets(count, async (store, db) => {
      let order = Array.from({ length: count }, (_, n) => n + 1);
      for (let move = 0; ; move++) {
        expect(move).toBeLessThan(1000);
        const id = order.at(-1) ?? 0;
        const place = { after: 1 };
        const before = await store.listTickets();
        const longest = Math.max(...rankRows(db).map((row) => row.rank.length));
        order = moved(order, id, place);
        const changes = await countedMove(store, db, id, place);
        if (changes === 1) continue;
        expect(longest).toBeGreaterThan(MAX_RANK_LENGTH - 2);
        expect(changes).toBe(2 * count);
        const rows = rankRows(db);
        expect(rows.map((row) => row.id)).toEqual(order);
        expect(rows.map((row) => row.rank)).toEqual(evenRanks(count));
        const after = await store.listTickets();
        expect(after.map((t) => t.id)).toEqual(order);
        const byId = (tickets: typeof before) => [...tickets].sort((a, b) => a.id - b.id);
        expect(byId(after)).toEqual(byId(before));
        break;
      }
    });
  });

  test("in a project of 4,000 tickets, each move writes one row and no other rank changes", async () => {
    const fixture = await buildTicketFixture({ home: freshHome() });
    await withCountedStore(fixture.databasePath, async (store, db) => {
      let order = [...fixture.rankOrder];
      const random = generator(9);
      const pick = () => order[Math.floor(random() * order.length)] ?? 0;
      for (let round = 0; round < 25; round++) {
        for (const kind of KINDS) {
          const id = pick();
          let anchor = pick();
          while (anchor === id) anchor = pick();
          const place = placeOf(kind, anchor);
          const before = new Map(rankRows(db).map((row) => [row.id, row.rank]));
          const expected = moved(order, id, place);
          const changes = await countedMove(store, db, id, place);
          expect({ round, place, changes }).toEqual({ round, place, changes: 1 });
          const rows = rankRows(db);
          expect(rows.map((row) => row.id)).toEqual(expected);
          expect(rows.filter((row) => row.id !== id && before.get(row.id) !== row.rank)).toEqual(
            [],
          );
          order = expected;
        }
      }
      expect(await countedMove(store, db, order[0] ?? 0, "top")).toBe(0);
      expect(await countedMove(store, db, order.at(-1) ?? 0, "bottom")).toBe(0);
      expect((await store.listTickets()).map((t) => t.id)).toEqual(order);
    });
  }, 30_000);
});
