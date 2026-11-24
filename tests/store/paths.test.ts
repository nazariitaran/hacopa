import { describe, expect, test } from "bun:test";
import { homedir, tmpdir } from "node:os";
import { join, relative } from "node:path";
import { HacopaError } from "../../src/core/errors.ts";
import {
  dataFolder,
  isProjectId,
  logFolder,
  projectDatabasePath,
  projectFolder,
  registryPath,
  settingsPath,
  treeSitterFolder,
} from "../../src/store/paths.ts";

const id = Bun.randomUUIDv7();

function errorOf(run: () => unknown): HacopaError {
  try {
    run();
  } catch (error) {
    if (error instanceof HacopaError) return error;
    throw error;
  }
  throw new Error("expected a HacopaError");
}

function isUnder(path: string, folder: string): boolean {
  const rel = relative(folder, path);
  return rel !== "" && !rel.startsWith("..") && !rel.startsWith("/");
}

describe("the data folder", () => {
  test("is ~/.hacopa when HACOPA_HOME is unset", () => {
    expect(dataFolder({})).toBe(join(homedir(), ".hacopa"));
  });

  test("is ~/.hacopa when HACOPA_HOME is empty", () => {
    expect(dataFolder({ HACOPA_HOME: "" })).toBe(join(homedir(), ".hacopa"));
  });

  test("is HACOPA_HOME when it is set", () => {
    expect(dataFolder({ HACOPA_HOME: "/var/data/hacopa/" })).toBe("/var/data/hacopa");
  });

  test("a relative HACOPA_HOME is refused", () => {
    const error = errorOf(() => dataFolder({ HACOPA_HOME: "data" }));
    expect(error.code).toBe("validation");
    expect(error.details).toEqual({ rule: "hacopa-home-absolute" });
  });

  test("is read from the environment on each call", () => {
    const saved = process.env.HACOPA_HOME;
    const other = join(tmpdir(), "hacopa-other");
    try {
      process.env.HACOPA_HOME = other;
      expect(dataFolder()).toBe(other);
      expect(registryPath()).toBe(join(other, "registry.json"));
    } finally {
      process.env.HACOPA_HOME = saved;
    }
  });
});

describe("builders", () => {
  const home = "/var/data/hacopa";
  const env = { HACOPA_HOME: home };

  test("build each path in the data folder", () => {
    expect(registryPath(env)).toBe(`${home}/registry.json`);
    expect(settingsPath(env)).toBe(`${home}/settings.json`);
    expect(logFolder(env)).toBe(`${home}/logs`);
    expect(treeSitterFolder(env)).toBe(`${home}/tree-sitter`);
    expect(projectFolder(id, env)).toBe(`${home}/projects/${id}`);
    expect(projectDatabasePath(id, env)).toBe(`${home}/projects/${id}/project.db`);
  });

  test("every builder returns a path under HACOPA_HOME", () => {
    const testHome = process.env.HACOPA_HOME ?? "";
    expect(testHome).not.toBe("");
    const paths = [
      registryPath(),
      settingsPath(),
      logFolder(),
      treeSitterFolder(),
      projectFolder(id),
      projectDatabasePath(id),
    ];
    for (const path of paths) expect(isUnder(path, testHome)).toBe(true);
  });

  const refused: [string, string][] = [
    ["..", ".."],
    ["a/b", "a/b"],
    ["an absolute path", "/etc"],
    ["an empty id", ""],
    ["an id with a path inside", `${id}/../..`],
    ["an upper-case id", id.toUpperCase()],
    ["a UUID version 4", crypto.randomUUID()],
  ];
  for (const [name, bad] of refused) {
    test(`refuse ${name}`, () => {
      for (const build of [projectFolder, projectDatabasePath]) {
        const error = errorOf(() => build(bad, env));
        expect(error.code).toBe("validation");
        expect(error.details).toEqual({ rule: "project-id" });
      }
    });
  }

  test("an id from Bun's generator is a project id", () => {
    for (let i = 0; i < 100; i++) expect(isProjectId(Bun.randomUUIDv7())).toBe(true);
  });
});
