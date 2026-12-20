import { describe, expect, test } from "bun:test";
import {
  checkAuthor,
  checkCommentBody,
  checkThreadAnchors,
  checkThreadStatusFilter,
  comparePageThreads,
  isCommentId,
  isThreadDetached,
  isThreadId,
  type PageThread,
  type PageThreadAnchor,
  threadNotFound,
  ticketCommentNotFound,
} from "../../../src/core/entities/comment.ts";
import { catchHacopaError } from "../../hacopa-error.ts";

function validationRule(fn: () => void): unknown {
  const error = catchHacopaError(fn);
  expect(error.code).toBe("validation");
  return error.details.rule;
}

const sampleAnchor: PageThreadAnchor = {
  segmentKey: "0:0:0",
  start: 0,
  end: 5,
  quote: "hello",
  prefix: "",
  suffix: " world",
  detached: false,
};

describe("checkCommentBody", () => {
  test("accepts non-empty plain and markdown bodies", () => {
    expect(() => checkCommentBody("Looks good.")).not.toThrow();
    expect(() => checkCommentBody("  indented\n\n- item")).not.toThrow();
  });

  test("rejects empty and whitespace-only bodies", () => {
    expect(validationRule(() => checkCommentBody(""))).toBe("comment-body");
    expect(validationRule(() => checkCommentBody("   \t\n  "))).toBe("comment-body");
  });
});

describe("checkAuthor", () => {
  test("returns null when omitted, null, or empty", () => {
    expect(checkAuthor(undefined)).toBeNull();
    expect(checkAuthor(null)).toBeNull();
    expect(checkAuthor("")).toBeNull();
  });

  test("accepts valid single-line author names", () => {
    expect(checkAuthor("Ada Lovelace")).toBe("Ada Lovelace");
    expect(checkAuthor("agent-1")).toBe("agent-1");
  });

  test("rejects whitespace-only names and control characters", () => {
    expect(validationRule(() => checkAuthor("   "))).toBe("author");
    expect(validationRule(() => checkAuthor("Ada\nLovelace"))).toBe("author");
    expect(validationRule(() => checkAuthor("Ada\tL"))).toBe("author");
    expect(validationRule(() => checkAuthor("Ada\x1b[31m"))).toBe("author");
  });
});

describe("checkThreadAnchors", () => {
  test("accepts one or more valid anchors, attached or detached", () => {
    expect(() => checkThreadAnchors([sampleAnchor])).not.toThrow();
    expect(() => checkThreadAnchors([{ ...sampleAnchor, detached: true }])).not.toThrow();
  });

  test("rejects empty anchor lists and invalid anchor fields", () => {
    expect(validationRule(() => checkThreadAnchors([]))).toBe("thread-anchors");
    expect(validationRule(() => checkThreadAnchors([{ ...sampleAnchor, segmentKey: "  " }]))).toBe(
      "thread-anchors",
    );
    expect(validationRule(() => checkThreadAnchors([{ ...sampleAnchor, quote: "   " }]))).toBe(
      "thread-anchors",
    );
    expect(validationRule(() => checkThreadAnchors([{ ...sampleAnchor, start: -1 }]))).toBe(
      "thread-anchors",
    );
    // Negative start whose length still matches quote.length violates only the range check.
    expect(validationRule(() => checkThreadAnchors([{ ...sampleAnchor, start: -1, end: 4 }]))).toBe(
      "thread-anchors",
    );
    expect(validationRule(() => checkThreadAnchors([{ ...sampleAnchor, start: 5, end: 5 }]))).toBe(
      "thread-anchors",
    );
    expect(
      validationRule(() => checkThreadAnchors([{ ...sampleAnchor, start: 1.5, end: 4 }])),
    ).toBe("thread-anchors");
    // Non-integer bounds whose difference still equals quote.length violate only the range check.
    expect(
      validationRule(() => checkThreadAnchors([{ ...sampleAnchor, start: 1.5, end: 6.5 }])),
    ).toBe("thread-anchors");
    expect(validationRule(() => checkThreadAnchors([{ ...sampleAnchor, start: 0, end: 4 }]))).toBe(
      "thread-anchors",
    );
    expect(validationRule(() => checkThreadAnchors([{ ...sampleAnchor, start: 0, end: 9 }]))).toBe(
      "thread-anchors",
    );
  });
});

describe("thread status filter and ids", () => {
  test("validates thread status filters", () => {
    expect(checkThreadStatusFilter("open")).toBe("open");
    expect(checkThreadStatusFilter("resolved")).toBe("resolved");
    expect(checkThreadStatusFilter("all")).toBe("all");
    expect(validationRule(() => checkThreadStatusFilter("closed"))).toBe("unknown-thread-status");
  });

  test("checks positive safe integer ids and builds not-found errors", () => {
    expect(isThreadId(1)).toBe(true);
    expect(isThreadId(0)).toBe(false);
    expect(isThreadId(-3)).toBe(false);
    expect(isThreadId(1.5)).toBe(false);
    expect(isCommentId(42)).toBe(true);
    expect(isCommentId(0)).toBe(false);

    const err1 = threadNotFound(7);
    expect(err1.code).toBe("not-found");
    expect(err1.details).toEqual({ id: 7 });

    const err2 = ticketCommentNotFound(9);
    expect(err2.code).toBe("not-found");
    expect(err2.details).toEqual({ id: 9 });
  });
});

describe("page order of threads", () => {
  function thread(
    id: number,
    anchors: readonly Partial<PageThreadAnchor>[],
    created = "2026-01-01T00:00:00.000Z",
  ): PageThread {
    return {
      id,
      pageId: 1,
      resolved: false,
      anchors: anchors.map((anchor) => ({ ...sampleAnchor, ...anchor })),
      comments: [],
      created,
      updated: created,
    };
  }

  function order(threads: readonly PageThread[]): number[] {
    return [...threads].sort(comparePageThreads).map((each) => each.id);
  }

  test("orders segment keys by their numbers, not as text", () => {
    expect(
      order([
        thread(1, [{ segmentKey: "10:0:0" }]),
        thread(2, [{ segmentKey: "2:0:0" }]),
        thread(3, [{ segmentKey: "2:0.10:0" }]),
        thread(4, [{ segmentKey: "2:0.2:0" }]),
        thread(5, [{ segmentKey: "2:0:1" }]),
      ]),
    ).toEqual([2, 5, 4, 3, 1]);
  });

  test("then by start, end, created and id", () => {
    expect(
      order([
        thread(1, [{ start: 2, end: 5 }]),
        thread(2, [{ start: 0, end: 5 }]),
        thread(3, [{ start: 0, end: 3 }]),
        thread(4, [{ start: 0, end: 3 }], "2025-12-31T00:00:00.000Z"),
        thread(5, [{ start: 0, end: 3 }]),
      ]),
    ).toEqual([4, 3, 5, 2, 1]);
  });

  test("places a thread by its earliest attached anchor, and detached threads last", () => {
    const detached = thread(1, [{ segmentKey: "0:0:0", detached: true }]);
    const split = thread(2, [
      { segmentKey: "0:0:0", detached: true },
      { segmentKey: "3:0:0" },
      { segmentKey: "1:0:0" },
    ]);
    const plain = thread(3, [{ segmentKey: "2:0:0" }]);
    expect(order([detached, plain, split])).toEqual([2, 3, 1]);
    expect(isThreadDetached(detached)).toBe(true);
    expect(isThreadDetached(split)).toBe(false);
  });
});
