import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import type { PageThreadAnchor } from "../../../src/core/entities/comment.ts";
import { createAnchor, reanchorThreads } from "../../../src/core/markdown/anchors.ts";
import { parsePage, segmentsOf } from "../../../src/core/markdown/segments.ts";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import { openDatabaseFile } from "../../../src/store/sqlite/database.ts";
import { createProjectDatabase } from "../../../src/store/sqlite/sqlite-store.ts";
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

function segments(body: string) {
  return segmentsOf(parsePage(body));
}

function anchorFor(body: string, segment: number, quote: string): PageThreadAnchor {
  const start = segments(body)[segment]?.text.indexOf(quote) ?? -1;
  const anchor = createAnchor(segments(body), segment, start, start + quote.length);
  if (start === -1 || anchor === undefined) throw new Error(`no "${quote}" in segment ${segment}`);
  return anchor;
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

describe("comment rows", () => {
  test("deleting a thread, a page, a folder or a ticket leaves none of its anchor or comment rows behind", async () => {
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

  test("a page with 550 threads lists every one with its anchor and comment", async () => {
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

  test("a body write rewrites the anchor rows of only the threads whose anchors changed", async () => {
    await withStoreAndDatabase(async (store, db) => {
      db.run("CREATE TABLE anchor_writes (thread_id INTEGER NOT NULL)");
      db.run(
        `CREATE TRIGGER anchor_write AFTER INSERT ON page_thread_anchor
         BEGIN INSERT INTO anchor_writes VALUES (NEW.thread_id); END`,
      );
      const written = () => {
        const ids = db
          .query<{ thread_id: number }, []>("SELECT thread_id FROM anchor_writes ORDER BY rowid")
          .all()
          .map((row) => row.thread_id);
        db.run("DELETE FROM anchor_writes");
        return ids;
      };

      const initial = "First stays.\n\nSecond has target word.\n";
      const page = await store.createPage({ name: "Guide", body: initial }, NOW);
      const stay = await store.createPageThread(
        page.id,
        [anchorFor(initial, 0, "First")],
        "Stay",
        null,
        NOW,
      );
      const move = await store.createPageThread(
        page.id,
        [anchorFor(initial, 1, "target")],
        "Move",
        null,
        NOW,
      );
      written();
      const write = (body: string, etag: string) =>
        store.writePageBody(page.id, body, NOW, etag, (threads) =>
          reanchorThreads(segments(body), threads),
        );

      const shifted = "First stays.\n\nNow Second has target word.\n";
      const afterShift = await write(shifted, page.etag);
      expect(written()).toEqual([move.id]);
      expect((await store.getPageThread(stay.id)).anchors).toEqual(stay.anchors);
      expect((await store.getPageThread(move.id)).anchors).toEqual([
        anchorFor(shifted, 1, "target"),
      ]);

      const same = await write(shifted, afterShift.etag);
      expect(written()).toEqual([]);

      expect((await rejectionOf(write("Replaced.", afterShift.etag))).code).toBe("conflict");
      expect(written()).toEqual([]);

      const removed = "First stays.\n\nSecond has no match.\n";
      const afterRemove = await write(removed, same.etag);
      expect(written()).toEqual([move.id]);
      expect((await store.getPageThread(move.id)).anchors[0]?.detached).toBe(true);

      const restored = "First stays.\n\nBack with target word.\n";
      await write(restored, afterRemove.etag);
      expect(written()).toEqual([move.id]);
      expect((await store.getPageThread(move.id)).anchors).toEqual([
        anchorFor(restored, 1, "target"),
      ]);
    });
  });
});
