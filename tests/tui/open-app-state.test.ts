import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { createLogger } from "../../src/log/logger.ts";
import { createProject } from "../../src/service/projects.ts";
import { projectDatabasePath } from "../../src/store/paths.ts";
import { SCHEMA_VERSION } from "../../src/store/sqlite/database.ts";
import { openAppState } from "../../src/tui/main.tsx";
import { freshHome, workFolder } from "../workspace.ts";
import { stampDatabase } from "./state/helpers.ts";

function place() {
  const home = freshHome();
  const env = { HACOPA_HOME: home };
  const log = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "tui" });
  return { cwd: workFolder("repo"), env, log };
}

describe("the app state at start-up", () => {
  test("loads the working directory's project", async () => {
    const { cwd, env, log } = place();
    const { project } = await createProject({ cwd, env, name: "demo" });
    const app = await openAppState({ cwd, env }, log);
    const loaded = app.getState().project;
    await loaded?.handle.close();
    expect(loaded?.handle.id).toBe(project.id);
    expect(loaded?.name).toBe("demo");
    expect(app.getState().notice).toBeNull();
  });

  test("with no project for the working directory, holds none and shows no notice", async () => {
    const { cwd, env, log } = place();
    const app = await openAppState({ cwd, env }, log);
    expect(app.getState()).toMatchObject({ project: null, notice: null, readOnly: false });
  });

  test("a project whose database will not open shows the error's message", async () => {
    const { cwd, env, log } = place();
    const { project } = await createProject({ cwd, env, name: "demo" });
    stampDatabase(projectDatabasePath(project.id, env), SCHEMA_VERSION - 1);
    const app = await openAppState({ cwd, env }, log);
    expect(app.getState().project).toBeNull();
    expect(app.getState().notice).toContain("recreate the project");
  });
});
