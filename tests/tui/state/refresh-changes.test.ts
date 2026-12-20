import { describe, expect, test } from "bun:test";
import type { PageThread, TicketComment } from "../../../src/core/entities/comment.ts";
import type { PageSummary } from "../../../src/core/entities/page.ts";
import type { TicketRecord } from "../../../src/core/entities/ticket.ts";
import {
  diffRefresh,
  EMPTY_REFRESH_CHANGES,
  resolvePendingTicketComments,
  threadCommentMap,
  withHeldComments,
} from "../../../src/tui/state/refresh-changes.ts";

function ticket(
  id: number,
  overrides: Partial<Pick<TicketRecord, "etag" | "title">> = {},
): TicketRecord {
  return {
    id,
    title: overrides.title ?? `Ticket ${id}`,
    description: null,
    status: "To do",
    category: "unstarted",
    tags: [],
    assignee: null,
    milestone: null,
    dependsOn: [],
    created: "2026-01-01T00:00:00.000Z",
    updated: "2026-01-01T00:00:00.000Z",
    etag: overrides.etag ?? `e${id}`,
  };
}

function page(id: number, etag = `p${id}`): PageSummary {
  return {
    id,
    name: `Page ${id}`,
    folder: "",
    created: "2026-01-01T00:00:00.000Z",
    updated: "2026-01-01T00:00:00.000Z",
    etag,
    archived: false,
  };
}

function ticketComment(id: number, ticketId: number): TicketComment {
  return {
    id,
    ticketId,
    author: "Ada",
    body: `Comment ${id}`,
    created: "2026-01-01T00:00:00.000Z",
  };
}

function thread(
  id: number,
  pageId: number,
  commentIds: readonly number[],
  resolved = false,
): PageThread {
  return {
    id,
    pageId,
    resolved,
    anchors: [],
    comments: commentIds.map((cid) => ({
      id: cid,
      threadId: id,
      author: "Ada",
      body: `Reply ${cid}`,
      created: "2026-01-01T00:00:00.000Z",
    })),
    created: "2026-01-01T00:00:00.000Z",
    updated: "2026-01-01T00:00:00.000Z",
  };
}

describe("diffRefresh", () => {
  test("returns EMPTY_REFRESH_CHANGES when nothing changed or items were only deleted", () => {
    const before = {
      tickets: [ticket(1), ticket(2)],
      pages: [page(10), page(11)],
      lastTicketCommentIds: { 1: 100 },
      ticketComments: new Map([[1, [ticketComment(100, 1)]]]),
      threadComments: threadCommentMap([thread(20, 10, [200])]),
      inboxItems: [],
    };
    expect(diffRefresh(before, before)).toBe(EMPTY_REFRESH_CHANGES);

    const afterDelete = {
      tickets: [ticket(1)],
      pages: [page(10)],
      lastTicketCommentIds: { 1: 100 },
      ticketComments: new Map([[1, [ticketComment(100, 1)]]]),
      threadComments: threadCommentMap([]),
      inboxItems: [],
    };
    expect(diffRefresh(before, afterDelete)).toBe(EMPTY_REFRESH_CHANGES);
  });

  test("marks new tickets, tickets with new etags, and tickets with a new comment", () => {
    const before = {
      tickets: [
        ticket(1, { etag: "a" }),
        ticket(2, { etag: "b" }),
        ticket(3, { etag: "c" }),
        ticket(4, { etag: "d" }),
      ],
      pages: [],
      lastTicketCommentIds: { 1: 10, 3: 30, 4: 41 },
      ticketComments: new Map([[1, [ticketComment(10, 1)]]]),
      threadComments: new Map(),
      inboxItems: [],
    };
    const after = {
      tickets: [
        ticket(1, { etag: "a" }), // comment added while held
        ticket(2, { etag: "b2" }), // etag changed
        ticket(3, { etag: "c" }), // comments added while not held
        ticket(4, { etag: "d" }), // unchanged
        ticket(5, { etag: "e" }), // brand new ticket with a comment
      ],
      pages: [],
      lastTicketCommentIds: { 1: 11, 3: 32, 4: 41, 5: 50 },
      ticketComments: new Map([[1, [ticketComment(10, 1), ticketComment(11, 1)]]]),
      threadComments: new Map(),
      inboxItems: [],
    };

    const changes = diffRefresh(before, after);
    expect([...changes.tickets].sort((a, b) => a - b)).toEqual([1, 2, 3, 5]);
    expect([...changes.ticketComments]).toEqual([11]);
    expect([...changes.pendingTicketComments.entries()]).toEqual([
      [3, { above: 30, upTo: 32 }],
      [5, { above: 0, upTo: 50 }],
    ]);

    // Comment 33 came after the refresh, so only 31 and 32 are marked when the list is read.
    const resolved = resolvePendingTicketComments(changes, 3, [
      ticketComment(30, 3),
      ticketComment(31, 3),
      ticketComment(32, 3),
      ticketComment(33, 3),
    ]);
    expect([...resolved.ticketComments].sort((a, b) => a - b)).toEqual([11, 31, 32]);
    expect(resolved.pendingTicketComments.has(3)).toBe(false);
    expect(resolvePendingTicketComments(resolved, 4, [])).toEqual(resolved);
  });

  test("a held list finds a comment that came in unseen below one the TUI added", () => {
    const before = {
      tickets: [ticket(1)],
      pages: [],
      lastTicketCommentIds: { 1: 12 },
      ticketComments: new Map([[1, [ticketComment(10, 1), ticketComment(12, 1)]]]),
      threadComments: new Map(),
      inboxItems: [],
    };
    const after = {
      ...before,
      ticketComments: new Map([
        [1, [ticketComment(10, 1), ticketComment(11, 1), ticketComment(12, 1)]],
      ]),
    };
    const changes = diffRefresh(before, after);
    expect([...changes.tickets]).toEqual([1]);
    expect([...changes.ticketComments]).toEqual([11]);
  });

  test("withHeldComments raises a ticket's last id to the highest comment held", () => {
    const last = { 1: 5, 2: 9 };
    expect(withHeldComments(last, new Map([[2, [ticketComment(8, 2)]]]))).toEqual(last);
    expect(
      withHeldComments(
        last,
        new Map([
          [1, [ticketComment(4, 1), ticketComment(7, 1)]],
          [3, [ticketComment(2, 3)]],
        ]),
      ),
    ).toEqual({ 1: 7, 2: 9, 3: 2 });
  });

  test("marks new and updated pages and threads with new comments, ignoring resolve-only changes", () => {
    const before = {
      tickets: [],
      pages: [page(1, "p1"), page(2, "p2")],
      lastTicketCommentIds: {},
      ticketComments: new Map(),
      threadComments: threadCommentMap([thread(10, 1, [100]), thread(11, 1, [101])]),
      inboxItems: [],
    };
    const after = {
      tickets: [],
      pages: [page(1, "p1"), page(2, "p2-edited"), page(3, "p3")],
      lastTicketCommentIds: {},
      ticketComments: new Map(),
      threadComments: threadCommentMap([
        thread(10, 1, [100], true), // resolved only, no new comment
        thread(11, 1, [101, 102]), // new reply
        thread(12, 3, [103]), // new thread
      ]),
      inboxItems: [],
    };

    const changes = diffRefresh(before, after);
    expect([...changes.pages].sort((a, b) => a - b)).toEqual([2, 3]);
    expect([...changes.threads].sort((a, b) => a - b)).toEqual([11, 12]);
    expect([...changes.threadComments].sort((a, b) => a - b)).toEqual([102, 103]);
  });

  test("marks the inbox items it did not know, and nothing for one gone", () => {
    const snapshot = (inboxItems: { id: number }[]) => ({
      tickets: [],
      pages: [],
      lastTicketCommentIds: {},
      ticketComments: new Map(),
      threadComments: new Map(),
      inboxItems,
    });
    const before = snapshot([{ id: 1 }, { id: 2 }]);
    expect(diffRefresh(before, snapshot([{ id: 2 }]))).toBe(EMPTY_REFRESH_CHANGES);
    expect([
      ...diffRefresh(before, snapshot([{ id: 4 }, { id: 2 }, { id: 3 }])).inboxItems,
    ]).toEqual([4, 3]);
  });
});
