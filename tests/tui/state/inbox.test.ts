import { describe, expect, test } from "bun:test";
import type { InboxItem } from "../../../src/core/entities/inbox.ts";
import {
  aboutText,
  hasUnread,
  INBOX_PAGE_START,
  inboxShown,
  nextInboxSort,
  reverseInboxSort,
  sortInboxBy,
  stepFilter,
  unreadCount,
} from "../../../src/tui/state/inbox.ts";

function onPage(id: number, created: string, read: string | null = null): InboxItem {
  return {
    id,
    author: id === 3 ? null : `Agent ${id}`,
    body: `Comment ${id}\nSecond line`,
    about: { kind: "page-thread", threadId: id, commentId: id, pageId: 1, pageName: "Old name" },
    read,
    created,
  };
}

function onTicket(id: number, ticketId: number, created: string, read: string | null = null) {
  return {
    ...onPage(id, created, read),
    about: { kind: "ticket-comment", ticketId, commentId: id },
  } satisfies InboxItem;
}

// Newest first, as the store gives them.
const ITEMS: readonly InboxItem[] = [
  onTicket(4, 7, "2026-12-10T10:04:00.000Z"),
  onPage(3, "2026-12-10T10:03:00.000Z", "2026-12-10T11:00:00.000Z"),
  onTicket(2, 9, "2026-12-10T10:02:00.000Z", "2026-12-10T11:00:00.000Z"),
  onPage(1, "2026-12-10T10:01:00.000Z"),
];
const PAGES = [{ id: 1, name: "Guide" }];

const ids = (items: readonly InboxItem[]) => items.map((item) => item.id);

describe("the Inbox's rows", () => {
  test("keep the filter's items in the order given, newest first", () => {
    const shown = (filter: "unread" | "read" | "all") =>
      ids(inboxShown(ITEMS, PAGES, { ...INBOX_PAGE_START, filter }));
    expect(shown("unread")).toEqual([4, 1]);
    expect(shown("read")).toEqual([3, 2]);
    expect(shown("all")).toEqual([4, 3, 2, 1]);
  });

  test("filters step in order and wrap", () => {
    expect(stepFilter("unread", 1)).toBe("read");
    expect(stepFilter("all", 1)).toBe("unread");
    expect(stepFilter("unread", -1)).toBe("all");
  });

  test("an item is about its page by the name the state holds, or its ticket as #N", () => {
    const names = new Map([[1, "Guide"]]);
    expect(aboutText(onPage(1, "x"), names)).toBe("Guide");
    expect(aboutText(onPage(1, "x"), new Map())).toBe("Old name");
    expect(aboutText(onTicket(2, 9, "x"), names)).toBe("#9");
  });

  test("keep the items holding every word in the author, the comment or what it is about", () => {
    const page = { ...INBOX_PAGE_START, filter: "all" as const };
    expect(ids(inboxShown(ITEMS, PAGES, { ...page, query: "guide second" }))).toEqual([3, 1]);
    expect(ids(inboxShown(ITEMS, PAGES, { ...page, query: "#9" }))).toEqual([2]);
    expect(ids(inboxShown(ITEMS, PAGES, { ...page, query: "agent 4" }))).toEqual([4]);
  });

  test("sort by author with none last either way round, and by status unread first", () => {
    const page = { ...INBOX_PAGE_START, filter: "all" as const };
    const from = (direction: "ascending" | "descending") =>
      ids(inboxShown(ITEMS, PAGES, { ...page, sort: { column: "from", direction } }));
    expect(from("ascending")).toEqual([1, 2, 4, 3]);
    expect(from("descending")).toEqual([4, 2, 1, 3]);
    const status = { column: "status", direction: "ascending" } as const;
    expect(ids(inboxShown(ITEMS, PAGES, { ...page, sort: status }))).toEqual([4, 1, 3, 2]);
  });

  test("the sort steps through the columns given and back to none; a header turns its column round", () => {
    const columns = ["from", "message", "about", "when"] as const;
    let sort = nextInboxSort(null, columns);
    expect(sort).toEqual({ column: "from", direction: "ascending" });
    for (const column of ["message", "about", "when"] as const) {
      sort = nextInboxSort(sort, columns);
      expect(sort?.column).toBe(column);
    }
    expect(sort?.direction).toBe("descending");
    expect(nextInboxSort(sort, columns)).toBeNull();
    expect(reverseInboxSort(sort)).toEqual({ column: "when", direction: "ascending" });
    expect(sortInboxBy(null, "about")).toEqual({ column: "about", direction: "ascending" });
  });
});

describe("unread items", () => {
  test("are counted, and found by thread or by ticket", () => {
    expect(unreadCount(ITEMS)).toBe(2);
    expect(hasUnread(ITEMS, { thread: 1 })).toBe(true);
    expect(hasUnread(ITEMS, { thread: 3 })).toBe(false);
    expect(hasUnread(ITEMS, { ticket: 7 })).toBe(true);
    expect(hasUnread(ITEMS, { ticket: 9 })).toBe(false);
    expect(hasUnread(ITEMS, { thread: 7 })).toBe(false);
  });
});
