import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { isEtag, type RandomBytes } from "../../../src/core/ticket.ts";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import { openDatabaseFile } from "../../../src/store/sqlite/database.ts";
import { createProjectDatabase, SqliteStore } from "../../../src/store/sqlite/sqlite-store.ts";
import type { Store } from "../../../src/store/store.ts";
import { newProject } from "../contract/helpers.ts";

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

  test("the row is deleted when the second ticket that has it is deleted", async () => {
    await withProject(async (store, db) => {
      await store.createTicket({ title: "a", tags: ["cli"] }, NOW);
      await store.createTicket({ title: "b", tags: ["cli"] }, NOW);
      await store.deleteTicket(1);
      expect(tagRows(db)).toEqual([{ name: "cli" }]);
      await store.deleteTicket(2);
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

  test("is checked in the update itself: a row changed behind the store's back is a conflict", async () => {
    await withProject(async (store, db) => {
      const loaded = await store.createTicket({ title: "a" }, NOW);
      db.run("UPDATE ticket SET title = 'other', etag = 'aaaaaa' WHERE id = 1");
      const error = await store.updateTicket(1, { title: "b" }, NOW, loaded.etag).catch((e) => e);
      expect(error.code).toBe("conflict");
      expect(db.query("SELECT title, etag FROM ticket WHERE id = 1").get()).toEqual({
        title: "other",
        etag: "aaaaaa",
      });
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
