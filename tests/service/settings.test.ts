import { describe, expect, test } from "bun:test";
import { createProject, openProject, resolveProject } from "../../src/service/projects.ts";
import {
  effectiveTheme,
  setProjectSetting,
  setUserSetting,
  userLogLevel,
  userSettings,
} from "../../src/service/settings.ts";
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
      setUserSetting(env, "theme", "monokai");
      expect(await effectiveTheme(handle, env)).toBe("monokai");
      await setProjectSetting(handle, { key: "theme", value: "catppuccin-latte" }, env);
      expect(await effectiveTheme(handle, env)).toBe("catppuccin-latte");
      await setProjectSetting(handle, { key: "theme", value: undefined }, env);
      expect(await effectiveTheme(handle, env)).toBe("monokai");
    });
  });
});

describe("the user settings", () => {
  test("have their defaults with no file, and the log level follows the file", () => {
    const env = { HACOPA_HOME: freshHome() };
    expect(userSettings(env)).toMatchObject({ theme: "dark", icons: "unicode", logLevel: "info" });
    expect(userLogLevel(env)).toBe("info");
    setUserSetting(env, "logLevel", "debug");
    expect(userLogLevel(env)).toBe("debug");
  });
});
