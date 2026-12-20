import { describe, expect, test } from "bun:test";
import type { PageThreadAnchor } from "../../../src/core/entities/comment.ts";
import type { SearchRow, SearchRowFilter } from "../../../src/core/search-rows.ts";
import type { Store } from "../../../src/store/store.ts";
import { rejectionOf, withNewStore } from "./helpers.ts";
import type { StoreFactory } from "./index.ts";

const NOW = Date.UTC(2026, 11, 10, 9, 30);

const ANCHOR: PageThreadAnchor = {
  segmentKey: "p:0",
  start: 0,
  end: 4,
  quote: "Body",
  prefix: "",
  suffix: "",
  detached: false,
};

/**
 * Tickets 1 Alpha (To do) and 2 Beta (Перевірка), a comment on each. Folders Guide, Guide/Deep,
 * Other and Old; pages 1 Intro at the top, 2 Setup in Guide, 3 Inner in Guide/Deep, 4 Else in
 * Other, 5 Gone in Old, 6 Retired at the top. Threads: 1 on Setup (comments 1 and 2, resolved),
 * 2 on Else (comment 3), 3 on Gone (comment 4), 4 on Retired (comment 5). Old and Retired are then
 * archived.
 */
async function fixture(store: Store): Promise<void> {
  await store.addStatus("Перевірка", "started");
  await store.createTicket({ title: "Alpha", description: "line one\nline two" }, NOW);
  await store.createTicket({ title: "Beta", status: "Перевірка" }, NOW);
  await store.addTicketComment(1, "On alpha", null, NOW);
  await store.addTicketComment(2, "On beta", "ann", NOW);
  await store.createFolder("Guide/Deep");
  await store.createFolder("Other");
  await store.createFolder("Old");
  await store.createPage({ name: "Intro", body: "Body of intro" }, NOW);
  await store.createPage({ name: "Setup", folder: "Guide", body: "Body of setup" }, NOW);
  await store.createPage({ name: "Inner", folder: "Guide/Deep", body: "Body of inner" }, NOW);
  await store.createPage({ name: "Else", folder: "Other", body: "Body of else" }, NOW);
  await store.createPage({ name: "Gone", folder: "Old", body: "Body of gone" }, NOW);
  await store.createPage({ name: "Retired", body: "Body of retired" }, NOW);
  await store.createPageThread("Setup", [ANCHOR], "First on setup", null, NOW);
  await store.replyToPageThread(1, "Reply on setup", null, NOW);
  await store.setPageThreadResolved(1, true, NOW);
  await store.createPageThread("Else", [ANCHOR], "On else", null, NOW);
  await store.createPageThread("Gone", [ANCHOR], "On gone", null, NOW);
  await store.createPageThread("Retired", [ANCHOR], "On retired", null, NOW);
  await store.setFolderArchived("Old", true);
  await store.setPageArchived("Retired", true);
}

async function rows(store: Store, filter: SearchRowFilter = {}): Promise<SearchRow[]> {
  const seen: SearchRow[] = [];
  await store.visitSearchRows(filter, (row) => seen.push(row));
  return seen;
}

/** Each row as its kind and id, in the order visited. */
async function keys(store: Store, filter: SearchRowFilter = {}): Promise<string[]> {
  return (await rows(store, filter)).map((row) => `${row.kind} ${row.id}`);
}

export function searchContract(factory: StoreFactory): void {
  describe("search rows", () => {
    test("every kind with its fields, each kind by id, archived pages left out", async () => {
      await withNewStore(factory, async (store) => {
        await fixture(store);
        expect(await rows(store)).toEqual([
          { kind: "ticket", id: 1, title: "Alpha", body: "line one\nline two", status: "To do" },
          { kind: "ticket", id: 2, title: "Beta", body: null, status: "Перевірка" },
          {
            kind: "page",
            id: 1,
            title: "Intro",
            body: "Body of intro",
            folder: null,
            archived: false,
          },
          {
            kind: "page",
            id: 2,
            title: "Guide/Setup",
            body: "Body of setup",
            folder: "Guide",
            archived: false,
          },
          {
            kind: "page",
            id: 3,
            title: "Guide/Deep/Inner",
            body: "Body of inner",
            folder: "Guide/Deep",
            archived: false,
          },
          {
            kind: "page",
            id: 4,
            title: "Other/Else",
            body: "Body of else",
            folder: "Other",
            archived: false,
          },
          {
            kind: "ticket-comment",
            id: 1,
            body: "On alpha",
            ticketId: 1,
            ticketTitle: "Alpha",
            status: "To do",
          },
          {
            kind: "ticket-comment",
            id: 2,
            body: "On beta",
            ticketId: 2,
            ticketTitle: "Beta",
            status: "Перевірка",
          },
          {
            kind: "page-comment",
            id: 1,
            body: "First on setup",
            threadId: 1,
            resolved: true,
            pageId: 2,
            pagePath: "Guide/Setup",
            archived: false,
          },
          {
            kind: "page-comment",
            id: 2,
            body: "Reply on setup",
            threadId: 1,
            resolved: true,
            pageId: 2,
            pagePath: "Guide/Setup",
            archived: false,
          },
          {
            kind: "page-comment",
            id: 3,
            body: "On else",
            threadId: 2,
            resolved: false,
            pageId: 4,
            pagePath: "Other/Else",
            archived: false,
          },
        ]);
      });
    });

    test("archived pages, the pages of archived folders and their comments on request", async () => {
      await withNewStore(factory, async (store) => {
        await fixture(store);
        const all = await rows(store, { includeArchived: true });
        expect(all.filter((row) => "archived" in row && row.archived)).toEqual([
          {
            kind: "page",
            id: 5,
            title: "Old/Gone",
            body: "Body of gone",
            folder: "Old",
            archived: true,
          },
          {
            kind: "page",
            id: 6,
            title: "Retired",
            body: "Body of retired",
            folder: null,
            archived: true,
          },
          {
            kind: "page-comment",
            id: 4,
            body: "On gone",
            threadId: 3,
            resolved: false,
            pageId: 5,
            pagePath: "Old/Gone",
            archived: true,
          },
          {
            kind: "page-comment",
            id: 5,
            body: "On retired",
            threadId: 4,
            resolved: false,
            pageId: 6,
            pagePath: "Retired",
            archived: true,
          },
        ]);
        expect(all).toHaveLength(15);
      });
    });

    test("--in keeps one kind, comments being both kinds of comment", async () => {
      await withNewStore(factory, async (store) => {
        await fixture(store);
        expect(await keys(store, { scope: "tickets" })).toEqual(["ticket 1", "ticket 2"]);
        expect(await keys(store, { scope: "pages" })).toEqual([
          "page 1",
          "page 2",
          "page 3",
          "page 4",
        ]);
        expect(await keys(store, { scope: "comments" })).toEqual([
          "ticket-comment 1",
          "ticket-comment 2",
          "page-comment 1",
          "page-comment 2",
          "page-comment 3",
        ]);
      });
    });

    test("a folder keeps its pages, those of the folders below it and their comments", async () => {
      await withNewStore(factory, async (store) => {
        await fixture(store);
        expect(await keys(store, { folder: "gUIDE" })).toEqual([
          "page 2",
          "page 3",
          "page-comment 1",
          "page-comment 2",
        ]);
        expect(await keys(store, { folder: "Guide/Deep" })).toEqual(["page 3"]);
        expect(await keys(store, { folder: "Guide", scope: "comments" })).toEqual([
          "page-comment 1",
          "page-comment 2",
        ]);
        expect(await keys(store, { folder: "Guide", scope: "tickets" })).toEqual([]);
      });
    });

    test("an archived folder holds nothing unless archived rows are asked for", async () => {
      await withNewStore(factory, async (store) => {
        await fixture(store);
        expect(await keys(store, { folder: "Old" })).toEqual([]);
        expect(await keys(store, { folder: "Old", includeArchived: true })).toEqual([
          "page 5",
          "page-comment 4",
        ]);
      });
    });

    test("a status keeps its tickets and their comments, its name matched ignoring case", async () => {
      await withNewStore(factory, async (store) => {
        await fixture(store);
        expect(await keys(store, { status: "ПЕРЕВІРКА" })).toEqual([
          "ticket 2",
          "ticket-comment 2",
        ]);
        expect(await keys(store, { status: "to do", scope: "comments" })).toEqual([
          "ticket-comment 1",
        ]);
        expect(await keys(store, { status: "to do", scope: "pages" })).toEqual([]);
      });
    });

    test("a folder and a status together keep nothing", async () => {
      await withNewStore(factory, async (store) => {
        await fixture(store);
        expect(await keys(store, { folder: "Guide", status: "To do" })).toEqual([]);
      });
    });

    test("an unknown folder or status fails as page and ticket lists do", async () => {
      await withNewStore(factory, async (store) => {
        await fixture(store);
        const visit = () => {};
        const folder = await rejectionOf(store.visitSearchRows({ folder: "Guide/Nope" }, visit));
        const listed = await rejectionOf(store.listPages({ folder: "Guide/Nope" }));
        expect([folder.code, folder.details]).toEqual([listed.code, listed.details]);
        expect(folder.details).toEqual({ rule: "unknown-folder", path: "Guide/Nope" });

        const status = await rejectionOf(
          store.visitSearchRows({ status: "Nope", scope: "pages" }, visit),
        );
        const ticketList = await rejectionOf(store.listTickets({ status: "Nope" }));
        expect([status.code, status.details]).toEqual([ticketList.code, ticketList.details]);
        expect(status.details).toMatchObject({ rule: "unknown-status", name: "Nope" });
      });
    });

    test("a throw from the visitor ends the read and leaves the store usable", async () => {
      await withNewStore(factory, async (store) => {
        await fixture(store);
        const stop = new Error("stop");
        let calls = 0;
        const failed = store.visitSearchRows({}, () => {
          calls++;
          throw stop;
        });
        await expect(failed).rejects.toBe(stop);
        expect(calls).toBe(1);
        await store.addTicketComment(1, "After", null, NOW);
        expect(await keys(store, { scope: "comments", status: "To do" })).toEqual([
          "ticket-comment 1",
          "ticket-comment 3",
        ]);
      });
    });
  });
}
