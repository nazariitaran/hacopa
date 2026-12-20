import { describe, expect, test } from "bun:test";
import { checkInboxStatusFilter, checkInboxTarget } from "../../../src/core/entities/inbox.ts";
import { catchHacopaError } from "../../hacopa-error.ts";

describe("inbox", () => {
  test("a status is unread, read or all", async () => {
    expect(checkInboxStatusFilter("unread")).toBe("unread");
    expect(checkInboxStatusFilter("all")).toBe("all");
    const error = await catchHacopaError(
      Promise.resolve().then(() => checkInboxStatusFilter("Read")),
    );
    expect(error.code).toBe("validation");
    expect(error.details).toEqual({
      rule: "unknown-inbox-status",
      status: "Read",
      statuses: ["unread", "read", "all"],
    });
  });

  test("an item points at exactly one comment", async () => {
    expect(checkInboxTarget(3, null)).toEqual({ pageCommentId: 3 });
    expect(checkInboxTarget(null, 4)).toEqual({ ticketCommentId: 4 });
    for (const [page, ticket] of [
      [null, null],
      [3, 4],
    ] as const) {
      const error = await catchHacopaError(
        Promise.resolve().then(() => checkInboxTarget(page, ticket)),
      );
      expect(error.details).toEqual({ rule: "inbox-target" });
    }
  });
});
