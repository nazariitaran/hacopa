import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { ManualClock } from "@opentui/core/testing";
import { createLogger } from "../../../src/log/logger.ts";
import {
  createProject,
  defaultNameFor,
  openProject,
  resolveProject,
} from "../../../src/service/projects.ts";
import { setProjectSetting } from "../../../src/service/settings.ts";
import { lookUpProject, openAppState, type TuiPlace } from "../../../src/tui/main.tsx";
import type { AppStore } from "../../../src/tui/state/app-state.ts";
import {
  freshHome,
  git,
  projectFolders,
  registryOf,
  repoWithWorktree,
  workFolder,
} from "../../workspace.ts";
import { mountApp } from "../commands/harness.tsx";
import { mountPerTest, step } from "../render.ts";

const mount = mountPerTest();
const apps: AppStore[] = [];

afterEach(async () => {
  for (const app of apps.splice(0)) await app.getState().project?.handle.close();
});

/** Starts as `runTui()` does: the lookup, then the app state, drawn in the root frame. */
async function start(cwd: string, home: string, project?: string) {
  const env = { HACOPA_HOME: home };
  const log = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "tui" });
  const place: TuiPlace = { cwd, env, project };
  const app = await openAppState(place, lookUpProject(place), log);
  apps.push(app);
  const clock = new ManualClock();
  const harness = await mountApp(mount, { app, renderer: { clock, width: 80, height: 24 } });
  const { setup } = harness;
  const frame = () => step(setup);
  const press = (key: string) => step(setup, () => setup.mockInput.pressKey(key));
  const pressEscape = async () => {
    await step(setup, () => setup.mockInput.pressEscape());
    return step(setup, () => clock.advance(20));
  };
  /** Draws frames until a create or a link has opened a project. */
  const untilOpen = async () => {
    for (let tries = 0; tries < 400 && app.getState().project === null; tries++) {
      await step(setup, () => Bun.sleep(5));
    }
    return frame();
  };
  return { ...harness, app, env, frame, press, pressEscape, untilOpen };
}

/** A project registered for a folder of its own. */
async function registered(home: string, name: string) {
  const { project } = await createProject({
    cwd: workFolder(name),
    env: { HACOPA_HOME: home },
    name,
  });
  return project;
}

function pageArea(frame: string): string {
  return frame.split("\n").slice(2, -3).join("\n");
}

function nothingCreated(home: string): void {
  expect(existsSync(join(home, "registry.json"))).toBe(false);
  expect(projectFolders(home)).toEqual([]);
}

describe("in a registered folder", () => {
  test("the frame shows the project's name and the Board placeholder", async () => {
    const home = freshHome();
    const cwd = workFolder("repo");
    await createProject({ cwd, env: { HACOPA_HOME: home }, name: "demo" });
    const { frame } = await start(cwd, home);
    const lines = (await frame()).split("\n");
    expect(lines[1]).toMatch(/^│ demo +Tickets +Docs +│$/);
    expect(pageArea(lines.join("\n"))).toContain("Board");
  });

  test("with the startup page set to docs, it shows the Docs placeholder", async () => {
    const home = freshHome();
    const cwd = workFolder("repo");
    const env = { HACOPA_HOME: home };
    const { project } = await createProject({ cwd, env, name: "demo" });
    const handle = await openProject(project, env);
    await setProjectSetting(handle, { key: "startupPage", value: "docs" }, env);
    await handle.close();
    const { frame, app } = await start(cwd, home);
    const shown = await frame();
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["docs"]);
    expect(pageArea(shown)).toContain("Docs");
    expect(pageArea(shown)).not.toContain("Board");
  });

  test("--project opens the named project from a folder that opens none", async () => {
    const home = freshHome();
    await registered(home, "alpha");
    const { frame } = await start(workFolder("elsewhere"), home, "ALPHA");
    expect((await frame()).split("\n")[1]).toMatch(/^│ alpha +Tickets +Docs +│$/);
  });
});

describe("the start page", () => {
  test("offers to create a project under the default name; with none registered, the link part says so", async () => {
    const home = freshHome();
    const cwd = workFolder("repo");
    const { frame, app } = await start(cwd, home);
    const shown = await frame();
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["start"]);
    expect(shown.split("\n")[1]).toMatch(/^│ +│$/);
    expect(shown).toContain("No project opens this folder.");
    expect(shown).toContain("Create a project here");
    expect(shown).toContain(defaultNameFor(cwd).slice(-30));
    expect(shown).toContain("[ Create ]");
    expect(shown).toContain("There are no projects to link to yet.");
    nothingCreated(home);
  });

  test("create: enter creates the project under the default name, and the shell opens on Board", async () => {
    const home = freshHome();
    const cwd = workFolder("repo");
    const name = defaultNameFor(cwd);
    const { setup, untilOpen } = await start(cwd, home);
    await step(setup, () => setup.mockInput.pressEnter());
    const shown = await untilOpen();
    expect(registryOf(home).projects).toMatchObject([{ name, folders: [realpathSync(cwd)] }]);
    expect(resolveProject({ cwd, env: { HACOPA_HOME: home } }).name).toBe(name);
    expect(shown.split("\n")[1]).toContain(name.slice(0, 20));
    expect(pageArea(shown)).toContain("Board");
    expect(shown).not.toContain("Create a project here");
  });

  test("create: a name typed over the default one", async () => {
    const home = freshHome();
    const cwd = workFolder("repo");
    const { setup, untilOpen } = await start(cwd, home);
    await step(setup, () => setup.mockInput.pressKey("u", { ctrl: true }));
    await step(setup, () => setup.mockInput.typeText("fresh"));
    await step(setup, () => setup.mockInput.pressEnter());
    const shown = await untilOpen();
    expect(registryOf(home).projects.map((project) => project.name)).toEqual(["fresh"]);
    expect(shown.split("\n")[1]).toMatch(/^│ fresh +Tickets +Docs +│$/);
  });

  test("create: a taken name shows the refusal under the field and creates nothing", async () => {
    const home = freshHome();
    const cwd = workFolder("repo");
    await createProject({ cwd: workFolder("other"), env: { HACOPA_HOME: home }, name: "dup" });
    const before = registryOf(home);
    const { setup, app } = await start(cwd, home);
    await step(setup, () => setup.mockInput.pressKey("u", { ctrl: true }));
    await step(setup, () => setup.mockInput.typeText("DUP"));
    await step(setup, () => setup.mockInput.pressEnter());
    let shown = "";
    for (let tries = 0; tries < 400 && !shown.includes("exists"); tries++) {
      shown = await step(setup, () => Bun.sleep(5));
    }
    expect(shown).toContain('a project named "dup" exists; choose another name');
    expect(registryOf(home)).toEqual(before);
    expect(app.getState().project).toBeNull();
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["start"]);
  });

  test("link: escape leaves the form for the list; enter on a project links the folder to it, and the shell opens it", async () => {
    const home = freshHome();
    const cwd = workFolder("repo");
    await registered(home, "alpha");
    const beta = await registered(home, "beta");
    const { setup, pressEscape, untilOpen, frame } = await start(cwd, home);
    const offered = await frame();
    expect(offered).toContain("alpha");
    expect(offered).toContain("beta");
    expect(offered).toContain("[ Link ]");
    await pressEscape();
    await step(setup, () => setup.mockInput.pressArrow("down"));
    await step(setup, () => setup.mockInput.pressEnter());
    const shown = await untilOpen();
    const env = { HACOPA_HOME: home };
    expect(resolveProject({ cwd, env }).id).toBe(beta.id);
    expect(registryOf(home).projects.find((project) => project.id === beta.id)?.folders).toContain(
      realpathSync(cwd),
    );
    expect(shown.split("\n")[1]).toMatch(/^│ beta +Tickets +Docs +│$/);
    expect(pageArea(shown)).toContain("Board");
  });

  test("link: tab moves from the list to the Link button, which links the project under the cursor", async () => {
    const home = freshHome();
    const cwd = workFolder("repo");
    const alpha = await registered(home, "alpha");
    const { setup, pressEscape, untilOpen, frame } = await start(cwd, home);
    await pressEscape();
    await step(setup, () => setup.mockInput.pressTab());
    expect(await frame()).toContain("[ Link ]");
    await step(setup, () => setup.mockInput.pressEnter());
    await untilOpen();
    expect(resolveProject({ cwd, env: { HACOPA_HOME: home } }).id).toBe(alpha.id);
  });

  test("in a field, q types and ctrl+c does not quit; after escape, q quits and nothing was created", async () => {
    const home = freshHome();
    const { press, pressEscape, ran, setup } = await start(workFolder("repo"), home);
    await press("q");
    await step(setup, () => setup.mockInput.pressKey("c", { ctrl: true }));
    expect(ran).toEqual([]);
    await pressEscape();
    await press("q");
    expect(ran).toEqual(["quit"]);
    nothingCreated(home);
  });

  test("in a linked worktree's root, create registers the main checkout and changes nothing git sees", async () => {
    const home = freshHome();
    const { main, wt } = repoWithWorktree();
    const { setup, untilOpen } = await start(wt, home);
    await step(setup, () => setup.mockInput.pressEnter());
    await untilOpen();
    expect(registryOf(home).projects).toMatchObject([
      { name: defaultNameFor(main), folders: [main] },
    ]);
    expect(git(wt, "status", "--porcelain")).toBe("");
    expect(git(main, "status", "--porcelain")).toBe("");
  });
});
