import { expect, test } from "bun:test";
import { HacopaError } from "../../src/core/errors.ts";
import {
  checkProjectName,
  DEFAULT_STARTUP_PAGE,
  defaultProjectName,
  isStartupPage,
} from "../../src/core/project.ts";

test("the default name is the path with every character outside [A-Za-z0-9-] made a -", () => {
  expect(defaultProjectName("/Users/x/code/hacopa-src")).toBe("-Users-x-code-hacopa-src");
  expect(defaultProjectName("/private/tmp/x/My Proj")).toBe("-private-tmp-x-My-Proj");
  expect(defaultProjectName("/a-b")).toBe(defaultProjectName("/a/b"));
  expect(defaultProjectName("/Ünï_cödé.v2")).toBe("--n--c-d--v2");
  expect(defaultProjectName("/emoji😀")).toBe("-emoji-");
});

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
