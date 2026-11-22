import { expect, test } from "bun:test";
import { ERROR_CODES, exitCodeOf, HacopaError } from "../../src/core/errors.ts";

test("the code strings are pinned", () => {
  expect(ERROR_CODES).toEqual([
    "usage",
    "no-project",
    "not-found",
    "name-taken",
    "project-exists",
    "validation",
    "conflict",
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
  expect(JSON.parse(JSON.stringify(error.details))).toEqual(error.details);
});

test("details default to an empty object", () => {
  expect(new HacopaError("conflict", "the ticket changed").details).toEqual({});
});
