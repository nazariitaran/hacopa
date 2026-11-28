import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { isEtag, newEtag, type RandomBytes } from "../../../src/core/ticket.ts";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import { openDatabaseFile } from "../../../src/store/sqlite/database.ts";
import { createProjectDatabase, SqliteStore } from "../../../src/store/sqlite/sqlite-store.ts";
import type { Store } from "../../../src/store/store.ts";
import { newProject, rejectionOf } from "../contract/helpers.ts";

const NOW = Date.UTC(2026, 10, 22);

/** Runs `use` on a new project's store and a second connection to its file. */
async function withProject(
  use: (store: Store, db: Database, path: string) => Promise<void>,
): Promise<void> {
  const project = newProject();
  const store = await createProjectDatabase(project);
  const path = projectDatabasePath(project.id);
  const db = new Database(path);
  try {
    await use(store, db, path);
  } finally {
    db.close();
    await store.close();
  }
}

function tagRows(db: Database): unknown[] {
  return db.query("SELECT name FROM tag ORDER BY id").all();
}

describe("the tag table", () => {
  test("two tickets tagged cli share one row, deleted when the second loses it by an update", async () => {
    await withProject(async (store, db) => {
      await store.createTicket({ title: "a", tags: ["cli"] }, NOW);
      await store.createTicket({ title: "b", tags: ["CLI", "tui"] }, NOW);
      expect(tagRows(db)).toEqual([{ name: "cli" }, { name: "tui" }]);
      expect(db.query("SELECT ticket_id, tag_id FROM ticket_tag ORDER BY ticket_id").all()).toEqual(
        [
          { ticket_id: 1, tag_id: 1 },
          { ticket_id: 2, tag_id: 1 },
          { ticket_id: 2, tag_id: 2 },
        ],
      );
      await store.updateTicket(1, { removeTags: ["cli"] }, NOW);
      expect(tagRows(db)).toEqual([{ name: "cli" }, { name: "tui" }]);
      await store.updateTicket(2, { removeTags: ["Cli"] }, NOW);
      expect(tagRows(db)).toEqual([{ name: "tui" }]);
    });
  });

  test("Über and über are one row, matched in code since SQLite folds only ASCII", async () => {
    await withProject(async (store, db) => {
      await store.createTicket({ title: "a", tags: ["Über"] }, NOW);
      await store.createTicket({ title: "b", tags: ["über"] }, NOW);
      await store.updateTicket(1, { addTags: ["ÜBER"] }, NOW);
      expect(tagRows(db)).toEqual([{ name: "Über" }]);
      await store.updateTicket(1, { removeTags: ["über"] }, NOW);
      await store.deleteTicket(2, NOW);
      expect(tagRows(db)).toEqual([]);
    });
  });

  test("the row is deleted when the second ticket that has it is deleted", async () => {
    await withProject(async (store, db) => {
      await store.createTicket({ title: "a", tags: ["cli"] }, NOW);
      await store.createTicket({ title: "b", tags: ["cli"] }, NOW);
      await store.deleteTicket(1, NOW);
      expect(tagRows(db)).toEqual([{ name: "cli" }]);
      await store.deleteTicket(2, NOW);
      expect(tagRows(db)).toEqual([]);
      expect(db.query("SELECT count(*) AS n FROM ticket_tag").get()).toEqual({ n: 0 });
    });
  });
});

const ETAG_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** Random bytes that spell `etag` first, then the bytes of `next`. */
function spelling(etag: string, next: string): { random: RandomBytes; calls: () => number } {
  const batches = [etag, next].map((e) => [...e].map((char) => ETAG_ALPHABET.indexOf(char)));
  let calls = 0;
  return {
    random: (length) => {
      const batch = batches[Math.min(calls++, batches.length - 1)] ?? [];
      if (batch.length !== length) throw new Error("unexpected length");
      return Uint8Array.from(batch);
    },
    calls: () => calls,
  };
}

describe("the etag of an edit", () => {
  test("differs from the old one even when the generator returns the old value first", async () => {
    await withProject(async (store, db, path) => {
      const old = (await store.createTicket({ title: "a" }, NOW)).etag;
      const { random, calls } = spelling(old, old === "Zz9Zz9" ? "Yy8Yy8" : "Zz9Zz9");
      const forced = new SqliteStore(await openDatabaseFile(path), random);
      try {
        const edited = await forced.updateTicket(1, { title: "b" }, NOW, old);
        expect(calls()).toBe(2);
        expect(edited.etag).not.toBe(old);
        expect(isEtag(edited.etag)).toBe(true);
        expect(db.query("SELECT etag FROM ticket WHERE id = 1").get()).toEqual({
          etag: edited.etag,
        });
      } finally {
        await forced.close();
      }
    });
  });

  test("a change another connection wrote makes the loaded etag stale, and that change is kept", async () => {
    await withProject(async (store, db) => {
      const loaded = await store.createTicket({ title: "a" }, NOW);
      const other = newEtag(loaded.etag);
      db.run("UPDATE ticket SET title = 'other', etag = ? WHERE id = 1", [other]);
      const error = await rejectionOf(store.updateTicket(1, { title: "b" }, NOW, loaded.etag));
      expect([error.code, error.details]).toEqual([
        "conflict",
        { id: 1, ifEtag: loaded.etag, etag: other },
      ]);
      expect(db.query("SELECT title, etag FROM ticket WHERE id = 1").get()).toEqual({
        title: "other",
        etag: other,
      });
    });
  });
});

describe("deleting a ticket that others depend on", () => {
  test("gives each dependent a new etag and update time, so a stale edit of it conflicts", async () => {
    await withProject(async (store, db) => {
      for (const title of ["a", "b", "c", "d"]) await store.createTicket({ title }, NOW);
      db.run(
        "INSERT INTO ticket_dependency (ticket_id, depends_on_id) VALUES (2, 1), (3, 1), (3, 4)",
      );
      const before = await store.listTickets();
      expect(before.map((t) => t.dependsOn)).toEqual([[], [1], [1, 4], []]);

      const later = NOW + 60_000;
      const deletion = await store.deleteTicket(1, later);
      expect(deletion.changedTicketIds).toEqual([2, 3]);
      const after = await store.listTickets();
      expect(after.map((t) => [t.id, t.dependsOn])).toEqual([
        [2, []],
        [3, [4]],
        [4, []],
      ]);
      for (const ticket of after.slice(0, 2)) {
        const loaded = before.find((t) => t.id === ticket.id);
        expect(ticket.etag).not.toBe(loaded?.etag);
        expect(ticket.updated).toBe(new Date(later).toISOString());
        const stale = await rejectionOf(
          store.updateTicket(ticket.id, { title: "x" }, later, loaded?.etag),
        );
        expect(stale.code).toBe("conflict");
      }
      expect(after[2]).toEqual(before[3]);
    });
  });
});

describe("a dependency check that walks past the tickets it reads one at a time", () => {
  const LONG = 1500;

  /** Tickets 1 to LONG, each depending on the one before it. */
  async function withChain(use: (store: Store) => Promise<void>): Promise<void> {
    await withProject(async (store, db) => {
      for (let n = 1; n <= LONG; n++) await store.createTicket({ title: `t${n}` }, NOW);
      db.run(
        "INSERT INTO ticket_dependency (ticket_id, depends_on_id) SELECT id, id - 1 FROM ticket WHERE id > 1",
      );
      await use(store);
    });
  }

  const down = (from: number) => Array.from({ length: from }, (_, n) => from - n);

  test("refuses the cycle with the shortest path", async () => {
    await withChain(async (store) => {
      const refused = await rejectionOf(store.updateTicket(1, { addDeps: [LONG] }, NOW));
      expect(refused.details).toMatchObject({ rule: "cycle", path: [1, ...down(LONG)] });
      const blocked = await rejectionOf(
        store.createTicket({ title: "x", dependsOn: [LONG], blocks: [1] }, NOW),
      );
      expect(blocked.details).toMatchObject({
        rule: "blocks-cycle",
        path: [1, LONG + 1, ...down(LONG)],
      });
      expect((await store.listTickets()).length).toBe(LONG);
    });
  });

  test("judges the graph with the write's own changes, not as stored", async () => {
    await withChain(async (store) => {
      const ticket = await store.updateTicket(1, { addDeps: [LONG], removeBlocks: [2] }, NOW);
      expect(ticket.dependsOn).toEqual([LONG]);
      expect((await store.getTicket(2)).dependsOn).toEqual([]);
    });
  });
});

describe("rank", () => {
  test("each new ticket is appended after the last rank", async () => {
    await withProject(async (store, db) => {
      for (let n = 0; n < 64; n++) await store.createTicket({ title: `t${n}` }, NOW);
      const ranks = db
        .query<{ rank: string }, []>("SELECT rank FROM ticket ORDER BY id")
        .all()
        .map((row) => row.rank);
      expect(ranks.slice(0, 3)).toEqual(["a0", "a1", "a2"]);
      expect(ranks.slice(-3)).toEqual(["az", "b00", "b01"]);
    });
  });

  test("lists follow the rank, not the id, and the rank is in no record", async () => {
    await withProject(async (store, db) => {
      for (const title of ["a", "b", "c"]) await store.createTicket({ title, tags: ["x"] }, NOW);
      db.run("UPDATE ticket SET rank = 'Z' || char(unicode('z') - id) WHERE id IN (1, 3)");
      expect((await store.listTickets()).map((t) => t.id)).toEqual([3, 1, 2]);
      expect((await store.listTickets({ tag: "x" })).map((t) => t.id)).toEqual([3, 1, 2]);
      for (const ticket of await store.listTickets())
        expect(Object.keys(ticket)).not.toContain("rank");
      expect((await store.createTicket({ title: "d" }, NOW)).id).toBe(4);
      expect((await store.listTickets()).map((t) => t.id)).toEqual([3, 1, 2, 4]);
    });
  });
});
