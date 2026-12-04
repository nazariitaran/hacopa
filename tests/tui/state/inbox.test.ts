import { describe, expect, test } from "bun:test";
import type { PageThread } from "../../../src/core/comment.ts";
import {
  type InboxSort,
  inboxCount,
  inboxRows,
  inboxShown,
  isInboxFilter,
  nextInboxSort,
  reverseInboxSort,
  sortInboxBy,
  stepFilter,
} from "../../../src/tui/state/inbox.ts";

function thread(id: number, updated: string, resolved = false): PageThread {
  return { id, pageId: 1, resolved, anchors: [], comments: [], created: updated, updated };
}

describe("the Inbox's rows", () => {
  const threads = [
    thread(1, "2026-01-01T00:00:00.000Z"),
    thread(2, "2026-01-03T00:00:00.000Z", true),
    thread(3, "2026-01-02T00:00:00.000Z"),
    thread(4, "2026-01-02T00:00:00.000Z"),
  ];

  test("keep the filter's threads, the latest first and the newest thread on a tie", () => {
    const ids = (filter: "open" | "resolved" | "all") =>
      inboxRows(threads, filter).map((each) => each.id);
    expect(ids("open")).toEqual([4, 3, 1]);
    expect(ids("resolved")).toEqual([2]);
    expect(ids("all")).toEqual([2, 4, 3, 1]);
  });

  test("filters step in order and wrap", () => {
    expect(stepFilter("open", 1)).toBe("resolved");
    expect(stepFilter("all", 1)).toBe("open");
    expect(stepFilter("open", -1)).toBe("all");
    expect(isInboxFilter("resolved")).toBe(true);
    expect(isInboxFilter("closed")).toBe(false);
  });
});

describe("the Inbox's shown rows", () => {
  const comment = (threadId: number, author: string | null, body: string, id = threadId) => ({
    id,
    threadId,
    author,
    body,
    created: "2026-01-01T00:00:00.000Z",
  });
  const pages = [
    { id: 1, name: "Zeta" },
    { id: 2, name: "alpha" },
  ];
  const threads: readonly PageThread[] = [
    { ...thread(1, "2026-01-01T00:00:00.000Z"), comments: [comment(1, "ada", "First")] },
    {
      ...thread(2, "2026-01-03T00:00:00.000Z"),
      pageId: 2,
      comments: [comment(2, null, "Second"), comment(2, "Ben", "reply", 9)],
    },
    { ...thread(3, "2026-01-02T00:00:00.000Z"), comments: [comment(3, null, "Third")] },
  ];
  const shown = (query: string, sort: InboxSort | null) =>
    inboxShown(threads, pages, { filter: "open", query, sort }).map((each) => each.id);

  test("sort by page name ignoring case, by replies, and with no author last either way round", () => {
    expect(shown("", null)).toEqual([2, 3, 1]);
    expect(shown("", { column: "page", direction: "ascending" })).toEqual([2, 3, 1]);
    expect(shown("", { column: "replies", direction: "descending" })).toEqual([2, 3, 1]);
    expect(shown("", { column: "author", direction: "ascending" })).toEqual([1, 2, 3]);
    expect(shown("", { column: "author", direction: "descending" })).toEqual([2, 1, 3]);
  });

  test("sort by the quoted text without its quote marks, so a shorter quote comes first", () => {
    const anchor = (quote: string) => ({
      segmentKey: "p0",
      start: 0,
      end: quote.length,
      quote,
      prefix: "",
      suffix: "",
      detached: false,
    });
    const quoted: readonly PageThread[] = [
      { ...thread(1, "2026-01-02T00:00:00.000Z"), anchors: [anchor("fix bug")] },
      { ...thread(2, "2026-01-01T00:00:00.000Z"), anchors: [anchor("Fix")] },
    ];
    const sort = { column: "quote", direction: "ascending" } as const;
    const ids = (query: string) =>
      inboxShown(quoted, pages, { filter: "open", query, sort }).map((each) => each.id);
    expect(ids("")).toEqual([2, 1]);
    expect(ids('"')).toEqual([]);
  });

  test("keep the threads holding every word in the page's name, a comment or an author", () => {
    expect(shown("ZETA", null)).toEqual([3, 1]);
    expect(shown("ben", null)).toEqual([2]);
    expect(shown("zeta third", null)).toEqual([3]);
    expect(shown("zetathird", null)).toEqual([]);
  });

  test("the rows without the text filter asked for in between leave the filtered ones as they were", () => {
    const filtered = inboxShown(threads, pages, { filter: "open", query: "zeta", sort: null });
    inboxShown(threads, pages, { filter: "open", query: "", sort: null });
    expect(inboxShown(threads, pages, { filter: "open", query: "zeta", sort: null })).toBe(
      filtered,
    );
  });

  test("the sort steps through the columns given and back to none; a header turns its column round", () => {
    const columns = ["page", "replies", "updated"] as const;
    expect(nextInboxSort(null, columns)).toEqual({ column: "page", direction: "ascending" });
    expect(nextInboxSort({ column: "page", direction: "ascending" }, columns)).toEqual({
      column: "replies",
      direction: "descending",
    });
    expect(nextInboxSort({ column: "updated", direction: "descending" }, columns)).toBeNull();
    expect(sortInboxBy({ column: "page", direction: "ascending" }, "page").direction).toBe(
      "descending",
    );
    expect(reverseInboxSort(null)).toBeNull();
    expect(reverseInboxSort({ column: "updated", direction: "descending" })).toEqual({
      column: "updated",
      direction: "ascending",
    });
    expect(inboxCount(1, 3)).toBe("1 of 3 threads");
    expect(inboxCount(1, 1)).toBe("1 thread");
  });
});
