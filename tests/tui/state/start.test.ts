import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createLogger } from "../../../src/log/logger.ts";
import { createProject, defaultNameFor } from "../../../src/service/projects.ts";
import { type AppStore, createAppStore } from "../../../src/tui/state/app-state.ts";
import { freshHome, registryOf, workFolder } from "../../workspace.ts";
import { logLines } from "./helpers.ts";

const apps: AppStore[] = [];

afterEach(async () => {
  for (const app of apps.splice(0)) await app.getState().project?.handle.close();
});

function startState(home = freshHome()) {
  const env = { HACOPA_HOME: home };
  const cwd = workFolder("repo");
  const log = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "tui" });
  const app = createAppStore({ log, env, cwd });
  apps.push(app);
  const lines = () => logLines(existsSync(log.file()) ? readFileSync(log.file(), "utf8") : "");
  return { app, env, cwd, home, lines };
}

describe("the start page's state", () => {
  test("showStart offers the default name and the registered projects, and shows the start page", async () => {
    const home = freshHome();
    for (const name of ["beta", "alpha"]) {
      await createProject({ cwd: workFolder(name), env: { HACOPA_HOME: home }, name });
    }
    const { app, cwd } = startState(home);
    app.actions.showStart();
    expect(app.getState().start).toEqual({
      defaultName: defaultNameFor(cwd),
      projects: ["beta", "alpha"],
    });
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["start"]);
  });

  test("a refused name comes back for the field, is logged with its code, and creates nothing", async () => {
    const { app, home, lines } = startState();
    expect(await app.actions.createProject(" ")).toContain("project name");
    expect(app.getState()).toMatchObject({ project: null, notice: null });
    expect(existsSync(join(home, "registry.json"))).toBe(false);
    expect(lines()).toMatchObject([{ event: "tui.error", code: "validation" }]);
  });

  test("a folder that already opens a project is refused for the field", async () => {
    const { app, env, cwd } = startState();
    await createProject({ cwd, env, name: "here" });
    expect(await app.actions.createProject("other")).toContain("already opens project");
    expect(registryOf(env.HACOPA_HOME).projects.map((project) => project.name)).toEqual(["here"]);
  });

  test("a create opens the project on its startup page", async () => {
    const { app } = startState();
    app.actions.showStart();
    expect(await app.actions.createProject("fresh")).toBeUndefined();
    expect(app.getState().project?.name).toBe("fresh");
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
  });

  test("a link to a project that is gone shows the error as the notice and opens nothing", async () => {
    const { app, env } = startState();
    app.actions.showStart();
    expect(await app.actions.linkProject("gone")).toBe(false);
    expect(app.getState().notice).toContain('no project is named "gone"');
    expect(app.getState().noticeKind).toBe("error");
    expect(app.getState().project).toBeNull();
    expect(existsSync(join(env.HACOPA_HOME, "registry.json"))).toBe(false);
  });
});
