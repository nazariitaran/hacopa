import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { createLogger } from "../../../src/log/logger.ts";
import { createProject, defaultNameFor, type Project } from "../../../src/service/projects.ts";
import { projectDatabasePath } from "../../../src/store/paths.ts";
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
  const text = () => (existsSync(log.file()) ? readFileSync(log.file(), "utf8") : "");
  const lines = () => logLines(text());
  return { app, env, cwd, home, lines, text };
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

async function registered(home: string, name: string): Promise<Project> {
  const env = { HACOPA_HOME: home };
  return (await createProject({ cwd: workFolder(name), env, name })).project;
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
      dataFolder: home,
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

  test("a folder that already opens a project is refused for the field, and the log holds neither name nor the path", async () => {
    const { app, env, cwd, lines, text } = startState();
    await createProject({ cwd, env, name: "here" });
    expect(await app.actions.createProject("other")).toContain("already opens project");
    expect(registryOf(env.HACOPA_HOME).projects.map((project) => project.name)).toEqual(["here"]);
    expect(lines()).toMatchObject([{ event: "tui.error", code: "project-exists" }]);
    for (const secret of ["here", "other", realpathSync(cwd)]) expect(text()).not.toContain(secret);
  });

  test("once a project is open, the start choices are gone", async () => {
    const { app } = startState();
    app.actions.showStart();
    expect(app.getState().start).not.toBeNull();
    await app.actions.createProject("fresh");
    expect(app.getState().start).toBeNull();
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

describe("open()", () => {
  test("closes the project open before it, once the new one has loaded", async () => {
    const { app, home, env } = startState();
    const alpha = await registered(home, "alpha");
    const beta = await registered(home, "beta");
    expect(await app.actions.open(alpha)).toBe(true);
    expect(connectionsOpen(projectDatabasePath(alpha.id, env))).toBe(true);
    expect(await app.actions.open(beta)).toBe(true);
    expect(app.getState().project?.handle.id).toBe(beta.id);
    expect(connectionsOpen(projectDatabasePath(alpha.id, env))).toBe(false);
    expect(connectionsOpen(projectDatabasePath(beta.id, env))).toBe(true);
  });

  test("waits for the calls queued before it, so their log lines name their own project", async () => {
    const { app, home, lines } = startState();
    const alpha = await registered(home, "alpha");
    const beta = await registered(home, "beta");
    await app.actions.open(alpha);
    const write = app.actions.createTicket({ title: "x", status: "No such status" });
    const opened = app.actions.open(beta);
    expect(await write).toBeUndefined();
    expect(await opened).toBe(true);
    expect(lines()).toMatchObject([{ event: "tui.error", code: "validation", project: alpha.id }]);
  });
});
