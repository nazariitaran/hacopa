import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createLogger } from "../../src/log/logger.ts";
import { createProject } from "../../src/service/projects.ts";
import { projectDatabasePath } from "../../src/store/paths.ts";
import { SCHEMA_VERSION } from "../../src/store/sqlite/database.ts";
import { openAppState } from "../../src/tui/main.tsx";
import { freshHome, workFolder } from "../workspace.ts";
import { logLines, stampDatabase } from "./state/helpers.ts";

async function place() {
  const home = freshHome();
  const env = { HACOPA_HOME: home };
  const log = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "tui" });
  const cwd = workFolder("repo");
  const { project } = await createProject({ cwd, env, name: "demo" });
  const path = projectDatabasePath(project.id, env);
  const lines = () => logLines(existsSync(log.file()) ? readFileSync(log.file(), "utf8") : "");
  return { cwd, env, log, id: project.id, path, lines };
}

/** A file leaves WAL mode only when no other connection has it open. */
function connectionsOpen(path: string): boolean {
  const db = new Database(path);
  try {
    db.run("PRAGMA busy_timeout = 0");
    const mode = db.query<{ journal_mode: string }, []>("PRAGMA journal_mode = DELETE").get();
    if (mode?.journal_mode === "delete") {
      db.run("PRAGMA journal_mode = WAL");
      return false;
    }
    return true;
  } catch {
    return true;
  } finally {
    db.close();
  }
}

describe("the app state at start-up", () => {
  test("loads the working directory's project and keeps its handle open", async () => {
    const { cwd, env, log, id, path } = await place();
    const app = await openAppState({ cwd, env }, log);
    const loaded = app.getState().project;
    expect(loaded?.handle.id).toBe(id);
    expect(loaded?.name).toBe("demo");
    expect(app.getState().notice).toBeNull();
    expect(connectionsOpen(path)).toBe(true);
    await loaded?.handle.close();
    expect(connectionsOpen(path)).toBe(false);
  });

  test("with no project for the working directory, holds none and shows no notice", async () => {
    const env = { HACOPA_HOME: freshHome() };
    const log = createLogger({ folder: mkdtempSync(join(env.HACOPA_HOME, "log-")), front: "tui" });
    const app = await openAppState({ cwd: workFolder("repo"), env }, log);
    expect(app.getState()).toMatchObject({ project: null, notice: null, readOnly: false });
  });

  test("an older database shows the error's message", async () => {
    const { cwd, env, log, path } = await place();
    stampDatabase(path, SCHEMA_VERSION - 1);
    const app = await openAppState({ cwd, env }, log);
    expect(app.getState().project).toBeNull();
    expect(app.getState().notice).toContain("recreate the project");
  });

  test("a newer database shows the upgrade message and leaves the state writable", async () => {
    const { cwd, env, log, path } = await place();
    stampDatabase(path, SCHEMA_VERSION + 1);
    const app = await openAppState({ cwd, env }, log);
    expect(app.getState().project).toBeNull();
    expect(app.getState().notice).toContain("upgrade hacopa");
    expect(app.getState().readOnly).toBe(false);
  });

  test("an open that fails is logged with the project, and the lines after it name none", async () => {
    const { cwd, env, log, id, path } = await place();
    stampDatabase(path, SCHEMA_VERSION + 1);
    await openAppState({ cwd, env }, log);
    log.info("test.after");
    expect(logLines(readFileSync(log.file(), "utf8"))).toMatchObject([
      { event: "tui.error", project: id, code: "schema-version" },
      { event: "test.after", project: null },
    ]);
  });

  test("a project that opens but does not load has its handle closed", async () => {
    const { cwd, env, log, id, path, lines } = await place();
    const db = new Database(path);
    db.run("INSERT INTO setting (key, value) VALUES ('startup-page', 'nowhere')");
    db.close();
    const app = await openAppState({ cwd, env }, log);
    expect(app.getState().project).toBeNull();
    expect(app.getState().notice).toContain("startupPage");
    expect(connectionsOpen(path)).toBe(false);
    log.info("test.after");
    expect(lines()).toMatchObject([
      { event: "tui.error", project: id, code: "validation" },
      { event: "test.after", project: null },
    ]);
  });
});
