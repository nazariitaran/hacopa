import { describe, expect, test } from "bun:test";
import {
  checkAuthor,
  checkCommentBody,
  checkThreadAnchors,
  checkThreadStatusFilter,
  isCommentId,
  isThreadId,
  type PageThreadAnchor,
  threadNotFound,
  ticketCommentNotFound,
} from "../../src/core/comment.ts";
import { HacopaError } from "../../src/core/errors.ts";

function validationRule(fn: () => void): string | undefined {
  try {
    fn();
    return undefined;
  } catch (error) {
    expect(error).toBeInstanceOf(HacopaError);
    const err = error as HacopaError;
    expect(err.code).toBe("validation");
    return String(err.details.rule);
  }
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
    expect(validationRule(() => checkThreadAnchors([{ ...sampleAnchor, start: 5, end: 5 }]))).toBe(
      "thread-anchors",
    );
    expect(
      validationRule(() => checkThreadAnchors([{ ...sampleAnchor, start: 1.5, end: 4 }])),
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
