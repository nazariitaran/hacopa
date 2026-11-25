import { describe, expect, test } from "bun:test";
import type { PageThread } from "../../../src/core/comment.ts";
import { inboxRows, isInboxFilter, stepFilter } from "../../../src/tui/state/inbox.ts";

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

  test("are the same array for the same threads and filter", () => {
    expect(inboxRows(threads, "open")).toBe(inboxRows(threads, "open"));
    expect(inboxRows([...threads], "open")).not.toBe(inboxRows(threads, "open"));
  });

  test("filters step in order and wrap", () => {
    expect(stepFilter("open", 1)).toBe("resolved");
    expect(stepFilter("all", 1)).toBe("open");
    expect(stepFilter("open", -1)).toBe("all");
    expect(isInboxFilter("resolved")).toBe(true);
    expect(isInboxFilter("closed")).toBe(false);
  });
});
