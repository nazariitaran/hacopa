import { describe, expect, test } from "bun:test";
import { homedir } from "node:os";
import { join, sep } from "node:path";
import { dataFolder, logFolder, settingsPath, shortPath } from "../../src/service/paths.ts";
import { freshHome } from "../workspace.ts";

describe("service/paths", () => {
  test("name the data folder, its log folder and the user settings file", () => {
    const home = freshHome();
    const env = { HACOPA_HOME: home };
    expect(dataFolder(env)).toBe(home);
    expect(logFolder(env)).toBe(join(home, "logs"));
    expect(settingsPath(env)).toBe(join(home, "settings.json"));
  });
});

describe("shortPath", () => {
  test("replaces the home folder with ~ and leaves paths outside home unchanged", () => {
    const home = homedir();
    expect(shortPath(home)).toBe("~");
    expect(shortPath(join(home, "code", "hacopa"))).toBe(`~${sep}code${sep}hacopa`);
    // A sibling folder whose name merely starts with the home path is not inside home.
    expect(shortPath(`${home}2${sep}project`)).toBe(`${home}2${sep}project`);
    expect(shortPath(`${sep}var${sep}tmp${sep}hacopa`)).toBe(`${sep}var${sep}tmp${sep}hacopa`);
  });
});
