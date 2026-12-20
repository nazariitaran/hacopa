import { describe, expect, test } from "bun:test";
import type { PageThreadAnchor } from "../../../src/core/entities/comment.ts";
import type { Store } from "../../../src/store/store.ts";
import { rejectionOf, withNewStore, withOpenedStore } from "./helpers.ts";
import type { StoreFactory } from "./index.ts";

const NOW = Date.UTC(2026, 11, 10, 9, 30);
const LATER = NOW + 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

const ANCHOR: PageThreadAnchor = {
  segmentKey: "p:0",
  start: 0,
  end: 5,
  quote: "Hello",
  prefix: "",
  suffix: "",
  detached: false,
};

/**
 * Page 1 Guide with thread 1 (comment 1 flagged, comment 2 a plain reply, comment 3 a flagged
 * reply); ticket 1 with comment 1 plain and comment 2 flagged. Items 1, 2 and 3 in that order.
 */
async function flagged(store: Store): Promise<void> {
  await store.createPage({ name: "Guide", body: "Hello world" }, NOW);
  await store.createPageThread("Guide", [ANCHOR], "Which file?", "Claude", NOW, true);
  await store.replyToPageThread(1, "Plain reply", "Ada", NOW + 1);
  await store.replyToPageThread(1, "Still open", "Claude", NOW + 2, true);
  await store.createTicket({ title: "Parse flags" }, NOW);
  await store.addTicketComment(1, "Plain note", null, NOW + 3);
  await store.addTicketComment(1, "Blocked on the parser", "Claude", NOW + 4, true);
}

export function inboxContract(factory: StoreFactory): void {
  describe("inbox", () => {
    test("a flagged comment gets an item showing its author and body; others get none", async () => {
      await withNewStore(factory, async (store) => {
        await flagged(store);
        expect(await store.listInboxItems()).toEqual([
          {
            id: 3,
            author: "Claude",
            body: "Blocked on the parser",
            about: { kind: "ticket-comment", ticketId: 1, commentId: 2 },
            read: null,
            created: iso(NOW + 4),
          },
          {
            id: 2,
            author: "Claude",
            body: "Still open",
            about: { kind: "page-thread", threadId: 1, commentId: 3, pageId: 1, pageName: "Guide" },
            read: null,
            created: iso(NOW + 2),
          },
          {
            id: 1,
            author: "Claude",
            body: "Which file?",
            about: { kind: "page-thread", threadId: 1, commentId: 1, pageId: 1, pageName: "Guide" },
            read: null,
            created: iso(NOW),
          },
        ]);
      });
    });

    test("an item is marked read and unread by its id, a thread or a ticket", async () => {
      await withNewStore(factory, async (store) => {
        await flagged(store);
        expect(await store.markInboxItems({ thread: 1 }, true, LATER)).toBe(2);
        expect((await store.listInboxItems("unread")).map((item) => item.id)).toEqual([3]);
        expect((await store.listInboxItems("read")).map((item) => item.read)).toEqual([
          iso(LATER),
          iso(LATER),
        ]);
        expect(await store.markInboxItems({ ticket: 1 }, true, LATER)).toBe(1);
        expect(await store.listInboxItems("unread")).toEqual([]);
        expect(await store.markInboxItems({ item: 2 }, false, LATER)).toBe(1);
        expect((await store.listInboxItems("unread")).map((item) => item.id)).toEqual([2]);
      });
    });

    test("marking an item that is already so changes nothing and keeps its read time", async () => {
      await withNewStore(factory, async (store) => {
        await flagged(store);
        await store.markInboxItems({ item: 1 }, true, NOW);
        expect(await store.markInboxItems({ thread: 1 }, true, LATER)).toBe(1);
        const read = await store.listInboxItems("read");
        expect(read.find((item) => item.id === 1)?.read).toBe(iso(NOW));
        expect(await store.markInboxItems({ item: 3 }, false, LATER)).toBe(0);
        expect(await store.markInboxItems({ ticket: 9 }, true, LATER)).toBe(0);
      });
    });

    test("an item id that does not exist is not-found", async () => {
      await withNewStore(factory, async (store) => {
        await flagged(store);
        for (const id of [99, 0, -1]) {
          const error = await rejectionOf(store.markInboxItems({ item: id }, true, LATER));
          expect(error.code).toBe("not-found");
          expect(error.details).toEqual({ id });
        }
      });
    });

    test("an unknown status is refused", async () => {
      await withNewStore(factory, async (store) => {
        const error = await rejectionOf(store.listInboxItems("new" as "all"));
        expect(error.code).toBe("validation");
        expect(error.details).toMatchObject({ rule: "unknown-inbox-status" });
      });
    });

    test("deleting a comment, a thread, a ticket or a page deletes its items", async () => {
      await withNewStore(factory, async (store) => {
        await flagged(store);
        await store.deleteTicketComment(2);
        expect((await store.listInboxItems()).map((item) => item.id)).toEqual([2, 1]);
        await store.deletePageThread(1);
        expect(await store.listInboxItems()).toEqual([]);

        await store.createPageThread("Guide", [ANCHOR], "Again", null, NOW, true);
        await store.addTicketComment(1, "Again", null, NOW, true);
        expect(await store.listInboxItems()).toHaveLength(2);
        await store.deleteTicket(1, LATER);
        await store.deletePage("Guide");
        expect(await store.listInboxItems()).toEqual([]);
      });
    });

    test("items on archived pages are left out until the page is unarchived", async () => {
      await withNewStore(factory, async (store) => {
        await flagged(store);
        await store.setPageArchived("Guide", true);
        expect((await store.listInboxItems()).map((item) => item.id)).toEqual([3]);
        await store.setPageArchived("Guide", false);
        expect((await store.listInboxItems()).map((item) => item.id)).toEqual([3, 2, 1]);
      });
    });

    test("a refused comment write leaves no item", async () => {
      await withNewStore(factory, async (store) => {
        await flagged(store);
        await rejectionOf(store.replyToPageThread(1, " ", null, LATER, true));
        await rejectionOf(store.addTicketComment(9, "Lost", null, LATER, true));
        expect(await store.listInboxItems()).toHaveLength(3);
      });
    });

    test("items and read marks last when the project is opened again", async () => {
      const id = await withNewStore(factory, async (store, project) => {
        await flagged(store);
        await store.markInboxItems({ item: 1 }, true, LATER);
        return project.id;
      });
      await withOpenedStore(factory, id, async (store) => {
        const items = await store.listInboxItems();
        expect(items.map((item) => [item.id, item.read])).toEqual([
          [3, null],
          [2, null],
          [1, iso(LATER)],
        ]);
      });
    });
  });
}
