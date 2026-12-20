import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { OpenTarget } from "../../src/core/open-target.ts";
import { createLogger, type Logger } from "../../src/log/logger.ts";
import { createFolder } from "../../src/service/folders.ts";
import { createMilestone } from "../../src/service/milestones.ts";
import { createPage } from "../../src/service/pages.ts";
import { createPlan } from "../../src/service/plans.ts";
import { setProjectSetting } from "../../src/service/project-settings.ts";
import {
  createProject,
  listProjects,
  openProject,
  resolveProject,
} from "../../src/service/projects.ts";
import { createTicket } from "../../src/service/tickets.ts";
import { projectDatabasePath } from "../../src/store/paths.ts";
import { SCHEMA_VERSION } from "../../src/store/sqlite/database.ts";
import { BASELINE_VERSION } from "../../src/store/sqlite/migrations.ts";
import {
  findOrCreateProject,
  openAppState,
  startFailure,
  type TuiPlace,
} from "../../src/tui/main.tsx";
import type { AppStore } from "../../src/tui/state/app-state.ts";
import { catchHacopaError } from "../hacopa-error.ts";
import { freshHome, workFolder } from "../workspace.ts";
import { logLines, screenKinds, stampDatabase } from "./state/helpers.ts";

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

/** What `runTui()` does: the lookup before the renderer, the state after the first frame. */
async function opened(place: TuiPlace, log: Logger) {
  return openAppState(place, await findOrCreateProject(place), log);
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
    const app = await opened({ cwd, env }, log);
    const loaded = app.getState().project;
    expect(loaded?.handle.id).toBe(id);
    expect(loaded?.name).toBe("demo");
    expect(app.getState().notice).toBeNull();
    expect(connectionsOpen(path)).toBe(true);
    await loaded?.handle.close();
    expect(connectionsOpen(path)).toBe(false);
  });

  test("opens on the Docs page, or on Tickets when the startup page is board", async () => {
    const { cwd, env, log } = await place();
    const docs = await opened({ cwd, env }, log);
    expect(screenKinds({ app: docs })).toEqual(["docs"]);
    const handle = docs.getState().project?.handle;
    if (handle === undefined) throw new Error("the project did not load");
    await setProjectSetting(handle, { key: "startupPage", value: "board" }, env);
    await handle.close();
    const board = await opened({ cwd, env }, log);
    expect(screenKinds({ app: board })).toEqual(["tickets"]);
    await board.getState().project?.handle.close();
  });

  test("--project opens the named project from any folder, ignoring case", async () => {
    const { env, log, id } = await place();
    const app = await opened({ cwd: workFolder("elsewhere"), env, project: "DEMO" }, log);
    expect(app.getState().project?.handle.id).toBe(id);
    await app.getState().project?.handle.close();
  });

  test("an unknown --project fails the lookup, listing the names", async () => {
    const { env } = await place();
    const failure = await catchHacopaError(
      findOrCreateProject({ cwd: workFolder("elsewhere"), env, project: "nope" }),
    );
    expect(failure.code).toBe("not-found");
    expect(failure.message).toContain("the projects: demo");
    expect(listProjects(env).map((project) => project.name)).toEqual(["demo"]);
  });

  test("--project from a folder that opens none finds that project and creates nothing", async () => {
    const { env, id } = await place();
    const found = await findOrCreateProject({ cwd: workFolder("elsewhere"), env, project: "DEMO" });
    expect(found.id).toBe(id);
    expect(listProjects(env).map((project) => project.name)).toEqual(["demo"]);
  });

  test("with no project for the working directory, creates one named after the folder and opens it", async () => {
    const env = { HACOPA_HOME: freshHome() };
    const log = createLogger({ folder: mkdtempSync(join(env.HACOPA_HOME, "log-")), front: "tui" });
    const cwd = workFolder("repo");
    const app = await opened({ cwd, env }, log);
    expect(app.getState()).toMatchObject({ notice: null, readOnly: false, start: null });
    expect(app.getState().project?.name).toBe("repo");
    expect(screenKinds({ app: app })).toEqual(["docs"]);
    expect(resolveProject({ cwd, env }).name).toBe("repo");
    await app.getState().project?.handle.close();
  });

  test("a folder named like another project gets a project with a random suffix", async () => {
    const { env, log } = await place();
    const cwd = workFolder("demo");
    const app = await opened({ cwd, env }, log);
    expect(app.getState().project?.name).toMatch(/^demo-[a-z]{3}$/);
    await app.getState().project?.handle.close();
  });

  test("a database below the baseline shows the error's message", async () => {
    const { cwd, env, log, path } = await place();
    stampDatabase(path, BASELINE_VERSION - 1);
    const app = await opened({ cwd, env }, log);
    expect(app.getState().project).toBeNull();
    expect(app.getState().notice).toContain("recreate the project");
  });

  test("a newer database shows the upgrade message and leaves the state writable", async () => {
    const { cwd, env, log, path } = await place();
    stampDatabase(path, SCHEMA_VERSION + 1);
    const app = await opened({ cwd, env }, log);
    expect(app.getState().project).toBeNull();
    expect(app.getState().notice).toContain("upgrade hacopa");
    expect(app.getState().readOnly).toBe(false);
  });

  test("an open that fails is the start-up's failure, with the error's whole message", async () => {
    const { cwd, env, log, path } = await place();
    stampDatabase(path, SCHEMA_VERSION + 1);
    const where = { cwd, env };
    const project = await findOrCreateProject(where);
    const app = await openAppState(where, project, log);
    expect(startFailure(app, project)).toBe(
      `the project database has schema version ${SCHEMA_VERSION + 1} and this hacopa reads version ${SCHEMA_VERSION}; upgrade hacopa to open it, or restart it if it was upgraded`,
    );
  });

  test("an open that loads is no start-up failure", async () => {
    const { cwd, env, log } = await place();
    const project = await findOrCreateProject({ cwd, env });
    const app = await openAppState({ cwd, env }, project, log);
    expect(startFailure(app, project)).toBeNull();
    await app.getState().project?.handle.close();
  });

  test("an open that fails is logged with the project, and the lines after it name none", async () => {
    const { cwd, env, log, id, path } = await place();
    stampDatabase(path, SCHEMA_VERSION + 1);
    await opened({ cwd, env }, log);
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
    const app = await opened({ cwd, env }, log);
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

describe("the app state opened on a ticket, page, plan or milestone", () => {
  async function filled() {
    const where = await place();
    const project = resolveProject({ cwd: where.cwd, env: where.env });
    const handle = await openProject(project, where.env);
    await createTicket(handle, { title: "Parse flags" });
    await createTicket(handle, { title: "Write help" });
    await createPage(handle, { name: "Alpha" });
    await createPage(handle, { name: "Install Guide" });
    await createFolder(handle, "guides");
    await createPage(handle, { name: "Nested", folder: "guides" });
    await createMilestone(handle, "Beta");
    await createPlan(handle, { name: "Rollout" });
    await handle.close();
    return where;
  }

  async function openedOn(open: OpenTarget, startupPage?: "docs") {
    const { cwd, env, log } = await filled();
    if (startupPage !== undefined) {
      const handle = await openProject(resolveProject({ cwd, env }), env);
      await setProjectSetting(handle, { key: "startupPage", value: startupPage }, env);
      await handle.close();
    }
    return opened({ cwd, env, open }, log);
  }

  /** Closes the handle once the reads the pushed screen queued have run. */
  async function closeAfterReads(app: AppStore) {
    await app.actions.refresh();
    await app.getState().project?.handle.close();
  }

  test("a ticket's detail over the startup page, with the ticket selected below it", async () => {
    const app = await openedOn({ kind: "ticket", id: 2 });
    expect(app.getState().screens).toMatchObject([
      { kind: "docs" },
      { kind: "ticket", ticketId: 2 },
    ]);
    expect(app.getState().ticketsPage.selected).toBe(2);
    app.actions.popScreen();
    expect(screenKinds({ app: app })).toEqual(["docs"]);
    await closeAfterReads(app);
  });

  test("a page's view, found by name ignoring case, with the page selected on Docs", async () => {
    const app = await openedOn({ kind: "page", name: "install guide" }, "docs");
    expect(app.getState().screens).toMatchObject([{ kind: "docs" }, { kind: "doc", pageId: 2 }]);
    expect(app.getState().docsPage.selected).toEqual({ kind: "page", id: 2 });
    await closeAfterReads(app);
  });

  test("a ticket by its title, a page by its id or its path", async () => {
    const ticket = await openedOn({ kind: "ticket", name: "write HELP" });
    expect(ticket.getState().screens).toMatchObject([
      { kind: "docs" },
      { kind: "ticket", ticketId: 2 },
    ]);
    await closeAfterReads(ticket);
    for (const open of [
      { kind: "page", id: 3 },
      { kind: "page", name: "GUIDES/nested" },
    ] as const) {
      const app = await openedOn(open);
      expect(app.getState().screens).toMatchObject([{ kind: "docs" }, { kind: "doc", pageId: 3 }]);
      await closeAfterReads(app);
    }
  });

  test("a plan's screen and a milestone's screen", async () => {
    const plan = await openedOn({ kind: "plan", name: "ROLLOUT" });
    expect(plan.getState().screens).toMatchObject([{ kind: "docs" }, { kind: "plan", planId: 1 }]);
    await closeAfterReads(plan);
    const milestone = await openedOn({ kind: "milestone", name: "beta" });
    expect(milestone.getState().screens).toMatchObject([
      { kind: "docs" },
      { kind: "milestone", milestoneId: 1 },
    ]);
    await closeAfterReads(milestone);
  });

  test("a target the project does not have leaves the startup page with the notice", async () => {
    const ticket = await openedOn({ kind: "ticket", id: 9 });
    expect(screenKinds({ app: ticket })).toEqual(["docs"]);
    expect(ticket.getState()).toMatchObject({
      notice: "ticket 9 does not exist",
      noticeKind: "error",
    });
    await closeAfterReads(ticket);
    const plan = await openedOn({ kind: "plan", name: "Nope" });
    expect(screenKinds({ app: plan })).toEqual(["docs"]);
    expect(plan.getState().notice).toBe('no plan is named "Nope"; the plans: Rollout');
    await closeAfterReads(plan);
    const page = await openedOn({ kind: "page", name: "Nested" });
    expect(screenKinds({ app: page })).toEqual(["docs"]);
    expect(page.getState().notice).toBe(
      'no page is at "Nested"; a page of that name is at "guides/Nested"',
    );
    await closeAfterReads(page);
  });

  test("with no project for the working directory, the lookup fails and creates nothing", async () => {
    const env = { HACOPA_HOME: freshHome() };
    const failure = await catchHacopaError(
      findOrCreateProject({ cwd: workFolder("repo"), env, open: { kind: "ticket", id: 1 } }),
    );
    expect(failure.code).toBe("no-project");
    expect(listProjects(env)).toEqual([]);
  });
});
