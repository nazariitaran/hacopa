import { describe, expect, test } from "bun:test";
import type { PageThreadAnchor } from "../../../src/core/entities/comment.ts";
import type { Store } from "../../../src/store/store.ts";
import { rejectionOf, withNewStore, withOpenedStore } from "./helpers.ts";
import type { StoreFactory } from "./index.ts";

const NOW = Date.UTC(2026, 10, 24, 9, 30);
const LATER = NOW + 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

function anchor(quote: string, overrides: Partial<PageThreadAnchor> = {}): PageThreadAnchor {
  return {
    segmentKey: "p:0",
    start: 0,
    end: quote.length,
    quote,
    prefix: "",
    suffix: "",
    detached: false,
    ...overrides,
  };
}

async function createPage(store: Store, name = "Guide", folder?: string) {
  return store.createPage(
    { name, ...(folder === undefined ? {} : { folder }), body: "Hello world" },
    NOW,
  );
}

export function commentContract(factory: StoreFactory): void {
  describe("comments", () => {
    describe("page threads", () => {
      test("creating a thread stores anchors in order and an opening comment", async () => {
        await withNewStore(factory, async (store) => {
          const page = await createPage(store);
          const anchors: PageThreadAnchor[] = [
            anchor("Hello", { segmentKey: "p:0", start: 0, end: 5, suffix: " world" }),
            anchor("world", { segmentKey: "p:1", start: 6, end: 11, prefix: "Hello " }),
          ];
          const thread = await store.createPageThread(
            "guide",
            anchors,
            "Check wording",
            "Ada",
            NOW,
          );
          expect(thread).toEqual({
            id: 1,
            pageId: page.id,
            resolved: false,
            anchors,
            comments: [
              {
                id: 1,
                threadId: 1,
                author: "Ada",
                body: "Check wording",
                created: iso(NOW),
              },
            ],
            created: iso(NOW),
            updated: iso(NOW),
          });
          expect(await store.getPageThread(1)).toEqual(thread);
        });
      });

      test("an empty or null author is stored as null", async () => {
        await withNewStore(factory, async (store) => {
          await createPage(store);
          const first = await store.createPageThread(1, [anchor("Hello")], "First", null, NOW);
          const second = await store.createPageThread(1, [anchor("world")], "Second", "", NOW);
          expect(first.comments[0]?.author).toBeNull();
          expect(second.comments[0]?.author).toBeNull();
        });
      });

      test("validates anchors, body, author, and page existence", async () => {
        await withNewStore(factory, async (store) => {
          await createPage(store);
          const noAnchors = await rejectionOf(store.createPageThread(1, [], "Hi", null, NOW));
          expect([noAnchors.code, noAnchors.details.rule]).toEqual([
            "validation",
            "thread-anchors",
          ]);

          const badRange = await rejectionOf(
            store.createPageThread(1, [anchor("Hello", { start: 0, end: 3 })], "Hi", null, NOW),
          );
          expect([badRange.code, badRange.details.rule]).toEqual(["validation", "thread-anchors"]);

          const blankBody = await rejectionOf(
            store.createPageThread(1, [anchor("Hello")], "   \n ", null, NOW),
          );
          expect([blankBody.code, blankBody.details.rule]).toEqual(["validation", "comment-body"]);

          const badAuthor = await rejectionOf(
            store.createPageThread(1, [anchor("Hello")], "Hi", "Ada\nLovelace", NOW),
          );
          expect([badAuthor.code, badAuthor.details.rule]).toEqual(["validation", "author"]);

          const missingPage = await rejectionOf(
            store.createPageThread("Nope", [anchor("Hello")], "Hi", null, NOW),
          );
          expect([missingPage.code, missingPage.details]).toEqual(["not-found", { name: "Nope" }]);
        });
      });

      test("replying appends comments in order and advances updated monotonically", async () => {
        await withNewStore(factory, async (store) => {
          await createPage(store);
          const created = await store.createPageThread(1, [anchor("Hello")], "Open", "Ada", NOW);
          const firstReply = await store.replyToPageThread(created.id, "Reply 1", null, NOW);
          expect(firstReply.updated).toBe(iso(NOW + 1));
          expect(firstReply.comments.map((c) => [c.id, c.author, c.body])).toEqual([
            [1, "Ada", "Open"],
            [2, null, "Reply 1"],
          ]);

          const secondReply = await store.replyToPageThread(created.id, "Reply 2", "Bob", LATER);
          expect(secondReply.updated).toBe(iso(LATER));
          expect(secondReply.comments).toHaveLength(3);

          const missing = await rejectionOf(store.replyToPageThread(99, "Hi", null, LATER));
          expect([missing.code, missing.details]).toEqual(["not-found", { id: 99 }]);

          const blank = await rejectionOf(store.replyToPageThread(created.id, " ", null, LATER));
          expect([blank.code, blank.details.rule]).toEqual(["validation", "comment-body"]);
        });
      });

      test("resolving and reopening toggles resolved and advances updated only when changed", async () => {
        await withNewStore(factory, async (store) => {
          await createPage(store);
          const created = await store.createPageThread(1, [anchor("Hello")], "Open", null, NOW);
          const resolved = await store.setPageThreadResolved(created.id, true, NOW);
          expect(resolved.resolved).toBe(true);
          expect(resolved.updated).toBe(iso(NOW + 1));

          // Idempotent when already resolved.
          const again = await store.setPageThreadResolved(created.id, true, LATER);
          expect(again).toEqual(resolved);

          const reopened = await store.setPageThreadResolved(created.id, false, LATER);
          expect(reopened.resolved).toBe(false);
          expect(reopened.updated).toBe(iso(LATER));

          const missing = await rejectionOf(store.setPageThreadResolved(99, true, LATER));
          expect([missing.code, missing.details]).toEqual(["not-found", { id: 99 }]);
        });
      });

      test("listing filters by page and status in created ASC, id ASC order", async () => {
        await withNewStore(factory, async (store) => {
          const a = await createPage(store, "Alpha");
          const b = await createPage(store, "Beta");
          const t1 = await store.createPageThread(a.id, [anchor("Hello")], "A1", null, NOW + 20);
          const t2 = await store.createPageThread(a.id, [anchor("world")], "A2", null, NOW + 10);
          const t3 = await store.createPageThread(b.id, [anchor("Hello")], "B1", null, NOW + 10);
          await store.setPageThreadResolved(t2.id, true, LATER);

          expect((await store.listPageThreads()).map((t) => t.id)).toEqual([t2.id, t3.id, t1.id]);
          expect((await store.listPageThreads({ status: "open" })).map((t) => t.id)).toEqual([
            t3.id,
            t1.id,
          ]);
          expect((await store.listPageThreads({ status: "resolved" })).map((t) => t.id)).toEqual([
            t2.id,
          ]);
          expect((await store.listPageThreads({ page: "ALPHA" })).map((t) => t.id)).toEqual([
            t2.id,
            t1.id,
          ]);
          expect(
            (await store.listPageThreads({ page: a.id, status: "open" })).map((t) => t.id),
          ).toEqual([t1.id]);

          const missingPage = await rejectionOf(store.listPageThreads({ page: "Nope" }));
          expect([missingPage.code, missingPage.details]).toEqual(["not-found", { name: "Nope" }]);

          const badStatus = await rejectionOf(
            store.listPageThreads({ status: "closed" as "open" }),
          );
          expect([badStatus.code, badStatus.details.rule]).toEqual([
            "validation",
            "unknown-thread-status",
          ]);
        });
      });

      test("countOpenPageThreads counts open threads per page and omits pages with zero", async () => {
        await withNewStore(factory, async (store) => {
          const a = await createPage(store, "Alpha");
          const b = await createPage(store, "Beta");
          await createPage(store, "Gamma");
          expect(await store.countOpenPageThreads()).toEqual({});
          const onPages = () =>
            Promise.all([a.id, b.id, 99].map((id) => store.countOpenThreadsOnPage(id)));
          expect(await onPages()).toEqual([0, 0, 0]);

          const t1 = await store.createPageThread(a.id, [anchor("Hello")], "A1", null, NOW);
          await store.createPageThread(a.id, [anchor("world")], "A2", null, NOW);
          const t3 = await store.createPageThread(b.id, [anchor("Hello")], "B1", null, NOW);
          expect(await store.countOpenPageThreads()).toEqual({ [a.id]: 2, [b.id]: 1 });
          expect(await onPages()).toEqual([2, 1, 0]);

          await store.setPageThreadResolved(t3.id, true, LATER);
          expect(await store.countOpenPageThreads()).toEqual({ [a.id]: 2 });
          expect(await onPages()).toEqual([2, 0, 0]);

          await store.deletePageThread(t1.id);
          expect(await store.countOpenPageThreads()).toEqual({ [a.id]: 1 });
          expect(await onPages()).toEqual([1, 0, 0]);
        });
      });

      test("deleting a thread removes it and never reuses deleted thread or comment ids", async () => {
        await withNewStore(factory, async (store) => {
          await createPage(store);
          const t1 = await store.createPageThread(1, [anchor("Hello")], "First", "Ada", NOW);
          const withReply = await store.replyToPageThread(t1.id, "Second", null, LATER);
          const deleted = await store.deletePageThread(t1.id);
          expect(deleted).toEqual({ deleted: withReply });
          expect((await rejectionOf(store.getPageThread(t1.id))).code).toBe("not-found");
          expect((await rejectionOf(store.deletePageThread(t1.id))).code).toBe("not-found");

          const t2 = await store.createPageThread(1, [anchor("Hello")], "Next", null, LATER);
          expect(t2.id).toBe(2);
          expect(t2.comments[0]?.id).toBe(3);
        });
      });

      test("deleting a page or folder cascades to its threads", async () => {
        await withNewStore(factory, async (store) => {
          await store.createFolder("Docs/Sub");
          const p1 = await createPage(store, "One");
          const p2 = await createPage(store, "Two", "Docs/Sub");
          const t1 = await store.createPageThread(p1.id, [anchor("Hello")], "On One", null, NOW);
          const t2 = await store.createPageThread(p2.id, [anchor("Hello")], "On Two", null, NOW);

          await store.deletePage(p1.id);
          expect((await rejectionOf(store.getPageThread(t1.id))).code).toBe("not-found");
          expect((await store.listPageThreads()).map((t) => t.id)).toEqual([t2.id]);

          await store.deleteFolder("Docs");
          expect((await rejectionOf(store.getPageThread(t2.id))).code).toBe("not-found");
          expect(await store.listPageThreads()).toEqual([]);
          expect(await store.countOpenPageThreads()).toEqual({});
        });
      });

      test("getting an invalid thread id is not-found", async () => {
        await withNewStore(factory, async (store) => {
          for (const id of [0, -1, 1.5, 99]) {
            const error = await rejectionOf(store.getPageThread(id));
            expect([error.code, error.details]).toEqual(["not-found", { id }]);
          }
        });
      });

      test("writePageBody with reanchor updates changed multi-anchor threads, skips unchanged ones, and rolls back on throw or conflict", async () => {
        await withNewStore(factory, async (store) => {
          const page = await createPage(store);

          // When the page has no threads, reanchor is not called.
          let calls = 0;
          const afterNoThreads = await store.writePageBody(
            page.id,
            "Body 1",
            LATER,
            page.etag,
            (threads) => {
              calls++;
              return { threads, changed: false };
            },
          );
          expect(calls).toBe(0);

          const stayAnchors = [anchor("Hello", { segmentKey: "p:0", start: 0, end: 5 })];
          const moveAnchors = [
            anchor("First", { segmentKey: "p:1", start: 0, end: 5 }),
            anchor("Second", { segmentKey: "p:2", start: 0, end: 6 }),
          ];
          const tStay = await store.createPageThread(page.id, stayAnchors, "Stay", null, NOW);
          const tMove = await store.createPageThread(page.id, moveAnchors, "Move", null, NOW);

          // A throwing reanchor rolls back the page body write cleanly.
          const sentinel = new Error("needs-reanchor");
          await expect(
            store.writePageBody(
              page.id,
              "Body rolled back",
              LATER + 10,
              afterNoThreads.etag,
              () => {
                throw sentinel;
              },
            ),
          ).rejects.toBe(sentinel);
          expect(await store.getPage(page.id)).toEqual(afterNoThreads);

          // Re-anchoring updates changed threads in anchor order while keeping unchanged threads and updated intact.
          const movedAnchors: PageThreadAnchor[] = [
            anchor("First", { segmentKey: "p:3", start: 4, end: 9, prefix: "pre " }),
            anchor("Second", { segmentKey: "p:4", start: 0, end: 6, detached: true }),
          ];
          const afterMove = await store.writePageBody(
            page.id,
            "Body 2",
            LATER + 20,
            afterNoThreads.etag,
            (threads) => ({
              threads: threads.map((t) =>
                t.id === tMove.id ? { ...t, anchors: movedAnchors } : t,
              ),
              changed: true,
            }),
          );
          expect(afterMove.body).toBe("Body 2");
          expect(await store.getPageThread(tStay.id)).toEqual(tStay);
          expect(await store.getPageThread(tMove.id)).toEqual({
            ...tMove,
            anchors: movedAnchors,
          });

          // A stale ifEtag conflicts before reanchor is called and leaves anchors untouched.
          let calledOnConflict = false;
          const conflict = await rejectionOf(
            store.writePageBody(page.id, "Body 3", LATER + 30, afterNoThreads.etag, (threads) => {
              calledOnConflict = true;
              return { threads, changed: false };
            }),
          );
          expect(conflict.code).toBe("conflict");
          expect(calledOnConflict).toBe(false);
          expect((await store.getPage(page.id)).body).toBe("Body 2");
          expect((await store.getPageThread(tMove.id)).anchors).toEqual(movedAnchors);
        });
      });
    });

    describe("ticket comments", () => {
      test("adding, listing in chronological order, counting, and deleting", async () => {
        await withNewStore(factory, async (store) => {
          const ticket = await store.createTicket({ title: "Fix bug" }, NOW);
          expect(await store.listTicketComments(ticket.id)).toEqual([]);
          expect(await store.countTicketComments(ticket.id)).toBe(0);

          const c1 = await store.addTicketComment(ticket.id, "First note", "Ada", NOW);
          const c2 = await store.addTicketComment(ticket.id, "Second note", "", LATER);
          expect(c1).toEqual({
            id: 1,
            ticketId: ticket.id,
            author: "Ada",
            body: "First note",
            created: iso(NOW),
          });
          expect(c2).toEqual({
            id: 2,
            ticketId: ticket.id,
            author: null,
            body: "Second note",
            created: iso(LATER),
          });
          expect(await store.listTicketComments(ticket.id)).toEqual([c1, c2]);
          expect(await store.countTicketComments(ticket.id)).toBe(2);

          expect(await store.deleteTicketComment(c1.id)).toEqual({ deleted: c1 });
          expect(await store.listTicketComments(ticket.id)).toEqual([c2]);
          expect(await store.countTicketComments(ticket.id)).toBe(1);

          // Deleted comment id is never reused.
          await store.deleteTicketComment(c2.id);
          const c3 = await store.addTicketComment(ticket.id, "Third note", null, LATER);
          expect(c3.id).toBe(3);
        });
      });

      test("validates body, author, ticket existence, and comment existence", async () => {
        await withNewStore(factory, async (store) => {
          const ticket = await store.createTicket({ title: "Fix bug" }, NOW);

          const blank = await rejectionOf(store.addTicketComment(ticket.id, "  \t ", null, NOW));
          expect([blank.code, blank.details.rule]).toEqual(["validation", "comment-body"]);

          const badAuthor = await rejectionOf(
            store.addTicketComment(ticket.id, "Ok", "Bad\u0007Author", NOW),
          );
          expect([badAuthor.code, badAuthor.details.rule]).toEqual(["validation", "author"]);

          for (const id of [0, -1, 99]) {
            expect((await rejectionOf(store.listTicketComments(id))).code).toBe("not-found");
            expect((await rejectionOf(store.countTicketComments(id))).code).toBe("not-found");
            expect((await rejectionOf(store.addTicketComment(id, "Hi", null, NOW))).code).toBe(
              "not-found",
            );
            expect((await rejectionOf(store.deleteTicketComment(id))).code).toBe("not-found");
          }
        });
      });

      test("deleting a ticket cascades to its comments", async () => {
        await withNewStore(factory, async (store) => {
          const ticket = await store.createTicket({ title: "Temp" }, NOW);
          const comment = await store.addTicketComment(ticket.id, "Note", "Ada", NOW);
          await store.deleteTicket(ticket.id, LATER);
          expect((await rejectionOf(store.deleteTicketComment(comment.id))).code).toBe("not-found");
        });
      });

      test("lastTicketCommentIds returns the highest comment id per ticket and omits tickets without comments", async () => {
        await withNewStore(factory, async (store) => {
          const t1 = await store.createTicket({ title: "One" }, NOW);
          const t2 = await store.createTicket({ title: "Two" }, NOW);
          await store.createTicket({ title: "Three" }, NOW);
          expect(await store.lastTicketCommentIds()).toEqual({});

          const c1 = await store.addTicketComment(t1.id, "First on 1", "Ada", NOW);
          const c2 = await store.addTicketComment(t2.id, "First on 2", null, NOW);
          const c3 = await store.addTicketComment(t1.id, "Second on 1", "Bob", LATER);
          expect(await store.lastTicketCommentIds()).toEqual({ [t1.id]: c3.id, [t2.id]: c2.id });

          await store.deleteTicketComment(c3.id);
          expect(await store.lastTicketCommentIds()).toEqual({ [t1.id]: c1.id, [t2.id]: c2.id });

          await store.deleteTicketComment(c1.id);
          expect(await store.lastTicketCommentIds()).toEqual({ [t2.id]: c2.id });

          await store.deleteTicket(t2.id, LATER);
          expect(await store.lastTicketCommentIds()).toEqual({});
        });
      });
    });

    test("threads and ticket comments last when the project is opened again", async () => {
      const { project, threads, ticketComments } = await withNewStore(
        factory,
        async (store, project) => {
          const page = await createPage(store);
          const ticket = await store.createTicket({ title: "Keep" }, NOW);
          const thread = await store.createPageThread(
            page.id,
            [anchor("Hello")],
            "Open",
            "Ada",
            NOW,
          );
          await store.replyToPageThread(thread.id, "Reply", null, LATER);
          await store.addTicketComment(ticket.id, "Note", "Bob", NOW);
          return {
            project,
            threads: await store.listPageThreads(),
            ticketComments: await store.listTicketComments(ticket.id),
          };
        },
      );
      await withOpenedStore(factory, project.id, async (store) => {
        expect(await store.listPageThreads()).toEqual(threads);
        expect(await store.listTicketComments(1)).toEqual(ticketComments);
      });
    });
  });
}
