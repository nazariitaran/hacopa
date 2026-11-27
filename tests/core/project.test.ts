import { expect, test } from "bun:test";
import { HacopaError } from "../../src/core/errors.ts";
import {
  checkProjectName,
  DEFAULT_STARTUP_PAGE,
  defaultProjectName,
  isStartupPage,
} from "../../src/core/project.ts";

test("the default name is the folder's name with every character outside [A-Za-z0-9-] made a -", () => {
  expect(defaultProjectName("/Users/x/code/hacopa-src")).toBe("hacopa-src");
  expect(defaultProjectName("/private/tmp/x/My Proj")).toBe("My-Proj");
  expect(defaultProjectName("/a/b/")).toBe("b");
  expect(defaultProjectName("/Ünï_cödé.v2")).toBe("-n--c-d--v2");
  expect(defaultProjectName("/emoji😀")).toBe("emoji-");
  expect(defaultProjectName("/")).toBe("project");
});

test("the startup page is board or docs, and board by default", () => {
  expect(["board", "docs"].map(isStartupPage)).toEqual([true, true]);
  expect(["tickets", "Board", ""].map(isStartupPage)).toEqual([false, false, false]);
  expect(DEFAULT_STARTUP_PAGE).toBe("board");
});

function refusal(name: string): HacopaError {
  try {
    checkProjectName(name);
  } catch (error) {
    if (error instanceof HacopaError) return error;
    throw error;
  }
  throw new Error(`expected "${name}" to be refused`);
}

test("a project name is not blank and holds no control character", () => {
  for (const name of ["demo", "my project", " padded ", "café"]) {
    expect(() => checkProjectName(name)).not.toThrow();
  }
  for (const name of ["", " ", "\t", "a\nb", "a\tb", "a\rb", "\u001b[2J", "a\u007f", "a\u0085"]) {
    const error = refusal(name);
    expect([error.code, error.details]).toEqual(["validation", { rule: "project-name" }]);
  }
  expect(refusal("").message).toBe("a project name cannot be blank");
  expect(refusal("a\nb").message).toBe("a project name cannot contain a control character");
});
