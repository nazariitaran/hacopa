import { describe, expect, test } from "bun:test";
import { homedir } from "node:os";
import { join, sep } from "node:path";
import { THEME_NAMES } from "../../src/core/themes/registry.ts";
import { createProject, openProject, resolveProject } from "../../src/service/projects.ts";
import { effectiveTheme, setProjectSetting } from "../../src/service/settings.ts";
import {
  getUserSetting,
  listUserSettings,
  setUserSetting,
  shortPath,
  userEditingKeys,
  userLogLevel,
  userSettings,
  userSettingsFile,
} from "../../src/service/user-settings.ts";
import { freshHome, workFolder } from "../workspace.ts";

async function withHandle(
  use: (
    handle: Awaited<ReturnType<typeof openProject>>,
    env: { HACOPA_HOME: string },
  ) => Promise<void>,
): Promise<void> {
  const env = { HACOPA_HOME: freshHome() };
  const cwd = workFolder();
  await createProject({ cwd, env, name: "demo" });
  const handle = await openProject(resolveProject({ cwd, env }), env);
  try {
    await use(handle, env);
  } finally {
    await handle.close();
  }
}

describe("the effective theme", () => {
  test("is the project's theme when it is set, and the user's otherwise", async () => {
    await withHandle(async (handle, env) => {
      expect(await effectiveTheme(handle, env)).toBe("dark");
      setUserSetting(env, "theme", "light");
      expect(await effectiveTheme(handle, env)).toBe("light");
      await setProjectSetting(handle, { key: "theme", value: "dark" }, env);
      expect(await effectiveTheme(handle, env)).toBe("dark");
      await setProjectSetting(handle, { key: "theme", value: undefined }, env);
      expect(await effectiveTheme(handle, env)).toBe("light");
    });
  });

  test("a theme that is not in the registry is refused in both scopes", async () => {
    const message = new RegExp(`^theme is one of ${THEME_NAMES.join(", ")}$`);
    await withHandle(async (handle, env) => {
      expect(() => setUserSetting(env, "theme", "nope")).toThrow(message);
      const change = { key: "theme", value: "nope" } as const;
      await expect(setProjectSetting(handle, change, env)).rejects.toThrow(message);
      expect(await effectiveTheme(handle, env)).toBe("dark");
    });
  });
});

describe("the user settings", () => {
  test("have their defaults with no file, and the log level follows the file", () => {
    const home = freshHome();
    const env = { HACOPA_HOME: home };
    expect(userSettingsFile(env)).toBe(join(home, "settings.json"));
    expect(userSettings(env)).toMatchObject({ theme: "dark", icons: "unicode", logLevel: "info" });
    expect(userLogLevel(env)).toBe("info");
    expect(userEditingKeys(env)).toBe("platform");
    expect(getUserSetting(env, "theme")).toEqual({
      scope: "user",
      key: "theme",
      value: "dark",
      isDefault: true,
    });
    expect(listUserSettings(env).map((entry) => entry.key)).toContain("editingKeys");

    setUserSetting(env, "logLevel", "debug");
    setUserSetting(env, "editingKeys", "pc");
    expect(userLogLevel(env)).toBe("debug");
    expect(userEditingKeys(env)).toBe("pc");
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
