import { expect, test } from "bun:test";
import { HacopaError } from "../../src/core/errors.ts";
import { checkProjectName, DEFAULT_STARTUP_PAGE, isStartupPage } from "../../src/core/project.ts";

test("the startup page is board or docs, and board by default", () => {
  expect(["board", "docs"].map(isStartupPage)).toEqual([true, true]);
  expect(["tickets", "Board", ""].map(isStartupPage)).toEqual([false, false, false]);
  expect(DEFAULT_STARTUP_PAGE).toBe("board");
});

test("a project name cannot be empty", () => {
  expect(() => checkProjectName("demo")).not.toThrow();
  try {
    checkProjectName("");
    throw new Error("expected a HacopaError");
  } catch (error) {
    expect(error).toBeInstanceOf(HacopaError);
    expect((error as HacopaError).details).toEqual({ rule: "project-name" });
  }
});
