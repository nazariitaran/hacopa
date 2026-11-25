import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { PageThreadAnchor } from "../../../src/core/comment.ts";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import { openDatabaseFile, SCHEMA_VERSION } from "../../../src/store/sqlite/database.ts";
import {
  createProjectDatabase,
  openProjectDatabase,
} from "../../../src/store/sqlite/sqlite-store.ts";
import type { Store } from "../../../src/store/store.ts";
import { newProject, rejectionOf } from "../contract/helpers.ts";

const NOW = Date.UTC(2026, 10, 24, 9, 30);

async function withStoreAndDatabase(use: (store: Store, db: Database) => Promise<void>) {
  const project = newProject();
  const store = await createProjectDatabase(project);
  const db = await openDatabaseFile(projectDatabasePath(project.id));
  try {
    await use(store, db);
  } finally {
    db.close();
    await store.close();
  }
}

function count(db: Database, table: string): number {
  return db.query<{ n: number }, []>(`SELECT count(*) AS n FROM ${table}`).get()?.n ?? -1;
}

const ANCHORS: PageThreadAnchor[] = [
  {
    segmentKey: "p:0",
    start: 0,
    end: 5,
    quote: "Hello",
    prefix: "",
    suffix: " world",
    detached: false,
  },
  {
    segmentKey: "p:1",
    start: 0,
    end: 5,
    quote: "Again",
    prefix: "",
    suffix: "",
    detached: false,
  },
];

describe("the comment schema", () => {
  test("a database stamped 2, before comments, is refused and left byte-for-byte unchanged", async () => {
    const project = newProject();
    await (await createProjectDatabase(project)).close();
    const path = projectDatabasePath(project.id);
    const db = new Database(path);
    db.run("PRAGMA journal_mode = DELETE");
    db.run("PRAGMA user_version = 2");
    db.close();
    const hash = () => new Bun.CryptoHasher("sha256").update(readFileSync(path)).digest("hex");
    const before = hash();
    const error = await rejectionOf(openProjectDatabase(project.id));
    expect([error.code, error.details]).toEqual([
      "schema-version",
      { found: 2, expected: SCHEMA_VERSION },
    ]);
    expect(hash()).toBe(before);
  });

  test("ON DELETE CASCADE removes page_thread_anchor, page_comment, and ticket_comment rows on thread, page, folder, and ticket deletion", async () => {
    await withStoreAndDatabase(async (store, db) => {
      await store.createFolder("Docs/Sub");
      const p1 = await store.createPage({ name: "One", body: "Hello world\n\nAgain" }, NOW);
      const p2 = await store.createPage(
        { name: "Two", folder: "Docs/Sub", body: "Hello world\n\nAgain" },
        NOW,
      );

      const t1 = await store.createPageThread(p1.id, ANCHORS, "Thread 1", "Ada", NOW);
      await store.replyToPageThread(t1.id, "Reply 1", "Bob", NOW + 1);
      const t2 = await store.createPageThread(p1.id, ANCHORS, "Thread 2", null, NOW);
      const t3 = await store.createPageThread(p2.id, ANCHORS, "Thread 3", null, NOW);
      await store.replyToPageThread(t3.id, "Reply 3", null, NOW + 1);

      const ticket = await store.createTicket({ title: "Work" }, NOW);
      await store.addTicketComment(ticket.id, "Note 1", "Ada", NOW);
      await store.addTicketComment(ticket.id, "Note 2", null, NOW + 1);

      expect([
        count(db, "page_thread"),
        count(db, "page_thread_anchor"),
        count(db, "page_comment"),
        count(db, "ticket_comment"),
      ]).toEqual([3, 6, 5, 2]);

      // Thread deletion removes its anchors and comments.
      await store.deletePageThread(t1.id);
      expect([
        count(db, "page_thread"),
        count(db, "page_thread_anchor"),
        count(db, "page_comment"),
      ]).toEqual([2, 4, 3]);

      // Page deletion cascades to remaining threads, anchors, and comments on that page.
      await store.deletePage(p1.id);
      expect([
        count(db, "page_thread"),
        count(db, "page_thread_anchor"),
        count(db, "page_comment"),
      ]).toEqual([1, 2, 2]);

      // Folder deletion cascades through pages to threads, anchors, and comments.
      await store.deleteFolder("Docs");
      expect([
        count(db, "page_thread"),
        count(db, "page_thread_anchor"),
        count(db, "page_comment"),
      ]).toEqual([0, 0, 0]);
      expect(t2.id).toBe(2);

      // Ticket deletion cascades to ticket_comment rows.
      await store.deleteTicket(ticket.id, NOW + 2);
      expect(count(db, "ticket_comment")).toBe(0);
    });
  });

  test("listing more than 500 threads chunks anchor and comment queries cleanly", async () => {
    await withStoreAndDatabase(async (store) => {
      const page = await store.createPage({ name: "Big", body: "Hello world" }, NOW);
      const single = ANCHORS.slice(0, 1);
      const total = 550;
      for (let i = 0; i < total; i++) {
        await store.createPageThread(page.id, single, `Thread ${i}`, null, NOW + i);
      }
      const listed = await store.listPageThreads({ page: page.id });
      expect(listed).toHaveLength(total);
      expect(listed[0]?.comments[0]?.body).toBe("Thread 0");
      expect(listed[total - 1]?.comments[0]?.body).toBe(`Thread ${total - 1}`);
      expect(listed.every((t) => t.anchors.length === 1 && t.comments.length === 1)).toBe(true);
    });
  });
});
