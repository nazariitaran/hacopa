import { describe, expect, test } from "bun:test";
import { THEME_NAMES } from "../../src/core/themes/registry.ts";
import { getProjectSetting, setProjectSetting } from "../../src/service/project-settings.ts";
import { createProject, openProject, resolveProject } from "../../src/service/projects.ts";
import { getUserSetting, setUserSetting } from "../../src/service/user-settings.ts";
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

describe("the theme", () => {
  test("a theme that is not in the registry is refused in both scopes", async () => {
    const message = new RegExp(`^theme is one of ${THEME_NAMES.join(", ")}$`);
    await withHandle(async (handle, env) => {
      expect(() => setUserSetting(env, "theme", "nope")).toThrow(message);
      const change = { key: "theme", value: "nope" } as const;
      await expect(setProjectSetting(handle, change, env)).rejects.toThrow(message);
      expect(getUserSetting(env, "theme")).toMatchObject({ value: "hacopa", isDefault: true });
      expect(await getProjectSetting(handle, "theme")).toMatchObject({ isDefault: true });
    });
  });
});
