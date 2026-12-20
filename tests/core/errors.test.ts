import { describe, expect, test } from "bun:test";
import {
  ERROR_CODES,
  exitCodeOf,
  HacopaError,
  hasCode,
  redactedStack,
} from "../../src/core/errors.ts";

test("the code strings are pinned", () => {
  expect(ERROR_CODES).toEqual([
    "usage",
    "no-project",
    "not-found",
    "name-taken",
    "project-exists",
    "validation",
    "conflict",
    "archived",
    "schema-version",
    "unexpected",
  ]);
});

test("usage exits 2 and every other code exits 1", () => {
  const exits = Object.fromEntries(ERROR_CODES.map((code) => [code, exitCodeOf(code)]));
  expect(exits).toEqual({
    usage: 2,
    "no-project": 1,
    "not-found": 1,
    "name-taken": 1,
    "project-exists": 1,
    validation: 1,
    conflict: 1,
    archived: 1,
    "schema-version": 1,
    unexpected: 1,
  });
});

test("an error carries its code, message and details", () => {
  const error = new HacopaError("validation", "a rule refused the input", { rule: "title" });
  expect(error).toBeInstanceOf(Error);
  expect(error.name).toBe("HacopaError");
  expect(error.code).toBe("validation");
  expect(error.message).toBe("a rule refused the input");
  expect(error.details).toEqual({ rule: "title" });
});

test("details default to an empty object", () => {
  expect(new HacopaError("conflict", "the ticket changed").details).toEqual({});
});

test("hasCode holds for a HacopaError with that code only", () => {
  expect(hasCode(new HacopaError("not-found", "no ticket 7"), "not-found")).toBe(true);
  expect(hasCode(new HacopaError("conflict", "the ticket changed"), "not-found")).toBe(false);
  expect(hasCode(Object.assign(new Error("x"), { code: "not-found" }), "not-found")).toBe(false);
  expect(hasCode("not-found", "not-found")).toBe(false);
});

describe("redactedStack", () => {
  test("keeps the name and the frames, and no line of the message", () => {
    const stack = redactedStack(new TypeError("ticket title\n    at a line of the description"));
    expect(stack).toStartWith("TypeError\n    at ");
    expect(stack).toContain("errors.test.ts");
    expect(stack).not.toContain("ticket title");
    expect(stack).not.toContain("description");
  });

  test("an empty message keeps the frames", () => {
    expect(redactedStack(new Error(""))).toStartWith("Error\n    at ");
  });

  test("a stack that does not start with the name and message gives only the name", () => {
    const error = new Error("first");
    void error.stack;
    error.message = "second\n    at a line of content";
    expect(redactedStack(error)).toBe("Error");
  });
});
