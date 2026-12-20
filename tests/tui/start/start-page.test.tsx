import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { ManualClock } from "@opentui/core/testing";
import { HacopaError } from "../../../src/core/errors.ts";
import { createLogger } from "../../../src/log/logger.ts";
import { setProjectSetting } from "../../../src/service/project-settings.ts";
import {
  createProject,
  defaultNameFor,
  openProject,
  type Project,
  renameProject,
  resolveProject,
} from "../../../src/service/projects.ts";
import { openAppState, type TuiPlace } from "../../../src/tui/main.tsx";
import type { AppStore } from "../../../src/tui/state/app-state.ts";
import {
  freshHome,
  git,
  projectFolders,
  registryOf,
  repoWithWorktree,
  workFolder,
} from "../../workspace.ts";
import { footerOf, mountApp } from "../commands/harness.tsx";
import { until } from "../frame.ts";
import { mountPerTest, step } from "../render.ts";
import { screenKinds } from "../state/helpers.ts";
import { focusedButton } from "../widgets/helpers.tsx";

const mount = mountPerTest();
const apps: AppStore[] = [];

afterEach(async () => {
  for (const app of apps.splice(0)) await app.getState().project?.handle.close();
});

/** The place's project, or null for the start page, which `runTui()` no longer opens. */
function projectOrNone(place: TuiPlace): Project | null {
  try {
    return resolveProject(place);
  } catch (error) {
    if (error instanceof HacopaError && error.code === "no-project") return null;
    throw error;
  }
}

/** Starts as `runTui()` does: the lookup, then the app state, drawn in the root frame. */
async function start(cwd: string, home: string, project?: string) {
  const env = { HACOPA_HOME: home };
  const log = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "tui" });
  const place: TuiPlace = { cwd, env, project };
  const app = await openAppState(place, projectOrNone(place), log);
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
    await until(setup, () => app.getState().project !== null);
    return frame();
  };
  const logText = () => (existsSync(log.file()) ? readFileSync(log.file(), "utf8") : "");
  return { ...harness, app, env, frame, press, pressEscape, untilOpen, logText };
}

/** None of the names or paths is in the log. */
function expectNoneLogged(logText: string, secrets: readonly string[]): void {
  expect(logText).not.toBe("");
  for (const secret of secrets) expect(logText).not.toContain(secret);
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

/** The header of a project open on the Docs page: its name and the page tabs. */
function headerFor(name: string): RegExp {
  return new RegExp(
    `^ ${name} {2}│ {2}Docs {3}Tickets {3}Milestones {3}Plans {3}Inbox +Live {3}Archived $`,
  );
}

/** The top of the board's first column. */
const BOARD = "│ ○ To do";

function pageArea(frame: string): string {
  return frame.split("\n").slice(2, -2).join("\n");
}

function nothingCreated(home: string): void {
  expect(existsSync(join(home, "registry.json"))).toBe(false);
  expect(projectFolders(home)).toEqual([]);
}

describe("in a registered folder", () => {
  test("the frame shows the project's name and the Docs page", async () => {
    const home = freshHome();
    const cwd = workFolder("repo");
    await createProject({ cwd, env: { HACOPA_HOME: home }, name: "demo" });
    const { frame } = await start(cwd, home);
    const lines = (await frame()).split("\n");
    expect(lines[0]).toMatch(headerFor("demo"));
    expect(pageArea(lines.join("\n"))).toContain("Docs");
  });

  test("with the startup page set to board, it shows the Tickets page on Board", async () => {
    const home = freshHome();
    const cwd = workFolder("repo");
    const env = { HACOPA_HOME: home };
    const { project } = await createProject({ cwd, env, name: "demo" });
    const handle = await openProject(project, env);
    await setProjectSetting(handle, { key: "startupPage", value: "board" }, env);
    await handle.close();
    const { frame, app } = await start(cwd, home);
    const shown = await frame();
    expect(screenKinds({ app })).toEqual(["tickets"]);
    expect(pageArea(shown)).toContain(BOARD);
  });

  test("--project opens the named project from a folder that opens none", async () => {
    const home = freshHome();
    await registered(home, "alpha");
    const { frame } = await start(workFolder("elsewhere"), home, "ALPHA");
    expect((await frame()).split("\n")[0]).toMatch(headerFor("alpha"));
  });
});

describe("the start page", () => {
  test("offers the folder's own name and says where the data lives", async () => {
    const home = freshHome();
    const { frame } = await start(workFolder("repo", "my app"), home);
    const shown = await frame();
    expect(shown).toContain("my-app");
    expect(shown).toContain("Nothing is written to this folder: projects live in");
    expect(shown.replace(/[│\s]/g, "")).toContain(home.replace(/\s/g, ""));
  });

  test("offers to create a project under the default name; with none registered, the link part says so", async () => {
    const home = freshHome();
    const cwd = workFolder("repo");
    const { frame, app } = await start(cwd, home);
    const shown = await frame();
    expect(screenKinds({ app })).toEqual(["start"]);
    expect(shown.split("\n")[0]).toMatch(/^ +$/);
    expect(shown.split("\n")[1]).toMatch(/^─+$/);
    expect(shown).toContain("No project opens this folder.");
    expect(shown).toContain("Create a project here");
    expect(shown).toContain(defaultNameFor(cwd).slice(-30));
    expect(shown).toContain("[ Create ]");
    expect(shown).toContain("There are no projects to link to yet.");
    nothingCreated(home);
  });

  test("create: enter creates the project under the default name, and the shell opens on Docs", async () => {
    const home = freshHome();
    const cwd = workFolder("repo");
    const name = defaultNameFor(cwd);
    const { setup, untilOpen } = await start(cwd, home);
    await step(setup, () => setup.mockInput.pressEnter());
    const shown = await untilOpen();
    expect(registryOf(home).projects).toMatchObject([{ name, folders: [realpathSync(cwd)] }]);
    expect(resolveProject({ cwd, env: { HACOPA_HOME: home } }).name).toBe(name);
    expect(shown.split("\n")[0]).toContain(name.slice(0, 20));
    expect(pageArea(shown)).toContain("Docs");
    expect(shown).not.toContain("Create a project here");
  });

  test("create: a second enter before the first create finishes does nothing", async () => {
    const home = freshHome();
    const cwd = workFolder("repo");
    const { setup, app, untilOpen, logText } = await start(cwd, home);
    await step(setup, () => {
      setup.mockInput.pressEnter();
      setup.mockInput.pressEnter();
    });
    await untilOpen();
    // Refreshes queue behind any create, so a second one has finished by now.
    await step(setup, () => app.actions.refresh());
    expect(registryOf(home).projects).toHaveLength(1);
    expect(app.getState().notice).toBeNull();
    expect(logText()).not.toContain('"event":"tui.error"');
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
    expect(shown.split("\n")[0]).toMatch(headerFor("fresh"));
  });

  test("create: a taken name shows the refusal under the field, creates nothing and logs no name or path", async () => {
    const home = freshHome();
    const cwd = workFolder("repo");
    const other = workFolder("other");
    await createProject({ cwd: other, env: { HACOPA_HOME: home }, name: "dup" });
    const before = registryOf(home);
    const { setup, app, logText } = await start(cwd, home);
    await step(setup, () => setup.mockInput.pressKey("u", { ctrl: true }));
    await step(setup, () => setup.mockInput.typeText("DUP"));
    await step(setup, () => setup.mockInput.pressEnter());
    const shown = await until(setup, () => setup.captureCharFrame().includes("exists"));
    expect(shown).toContain('a project named "dup" exists; choose another name');
    expect(registryOf(home)).toEqual(before);
    expect(app.getState().project).toBeNull();
    expect(screenKinds({ app })).toEqual(["start"]);
    expect(logText()).toContain('"code":"name-taken"');
    expectNoneLogged(logText(), ["dup", "DUP", realpathSync(cwd), realpathSync(other)]);
  });

  test("link: a project renamed since the page opened is not found; the notice says so, and the log holds no name or path", async () => {
    const home = freshHome();
    const env = { HACOPA_HOME: home };
    const cwd = workFolder("repo");
    const alpha = await registered(home, "alpha");
    await registered(home, "beta");
    const { setup, app, pressEscape, logText } = await start(cwd, home);
    const handle = await openProject(alpha, env);
    await renameProject(handle, "gamma", env);
    await handle.close();
    await pressEscape();
    await step(setup, () => setup.mockInput.pressEnter());
    await until(setup, () => app.getState().notice !== null);
    expect(app.getState().notice).toStartWith('no project is named "alpha"');
    expect(app.getState().project).toBeNull();
    expect(logText()).toContain('"code":"not-found"');
    const folders = registryOf(home).projects.flatMap((project) => project.folders);
    expectNoneLogged(logText(), ["alpha", "beta", "gamma", realpathSync(cwd), ...folders]);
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
    expect(shown.split("\n")[0]).toMatch(headerFor("beta"));
    expect(pageArea(shown)).toContain("Docs");
  });

  test("link: tab moves from the list to the Link button, which links the project under the cursor", async () => {
    const home = freshHome();
    const cwd = workFolder("repo");
    const alpha = await registered(home, "alpha");
    const { setup, pressEscape, untilOpen } = await start(cwd, home);
    await pressEscape();
    expect(focusedButton(setup)).not.toBe("[ Link ]");
    await step(setup, () => setup.mockInput.pressTab());
    expect(focusedButton(setup)).toBe("[ Link ]");
    // Space presses a button; the list does not take it.
    await step(setup, () => setup.mockInput.pressKey(" "));
    await untilOpen();
    expect(resolveProject({ cwd, env: { HACOPA_HOME: home } }).id).toBe(alpha.id);
  });

  test("the arrows walk the create form, the list and the Link button, past the list's ends", async () => {
    const home = freshHome();
    await registered(home, "alpha");
    const { setup, pressEscape } = await start(workFolder("repo"), home);
    const arrow = (to: "up" | "down") => step(setup, () => setup.mockInput.pressArrow(to));
    // The name field keeps the arrows at its ends, as a text field does.
    await arrow("up");
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();
    await arrow("down");
    expect(focusedButton(setup)).toBe("[ Create ]");
    // A single button has no other to move to.
    expect(footerOf(setup.captureCharFrame())).not.toMatch(/[←→]/);
    await arrow("down");
    expect(focusedButton(setup)).not.toBe("[ Create ]");
    await arrow("down");
    expect(focusedButton(setup)).toBe("[ Link ]");
    await arrow("down");
    expect(focusedButton(setup)).toBe("[ Link ]");
    await arrow("up");
    await arrow("up");
    expect(focusedButton(setup)).toBe("[ Create ]");
    await pressEscape();
    await arrow("down");
    expect(focusedButton(setup)).toBe("[ Link ]");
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

  test("ctrl+c quits once no field has focus: after escape with no projects", async () => {
    const home = freshHome();
    const { pressEscape, ran, setup } = await start(workFolder("repo"), home);
    await pressEscape();
    await step(setup, () => setup.mockInput.pressKey("c", { ctrl: true }));
    expect(ran).toEqual(["quit"]);
    nothingCreated(home);
  });

  test("ctrl+c quits once no field has focus: with the project list focused", async () => {
    const home = freshHome();
    await registered(home, "alpha");
    const before = registryOf(home);
    const { pressEscape, ran, setup, app } = await start(workFolder("repo"), home);
    await pressEscape();
    await step(setup, () => setup.mockInput.pressArrow("down"));
    await step(setup, () => setup.mockInput.pressKey("c", { ctrl: true }));
    expect(ran).toEqual(["quit"]);
    expect(app.getState().project).toBeNull();
    expect(registryOf(home)).toEqual(before);
  });

  test("settings open over the start page with no project, and escape goes back to it", async () => {
    const home = freshHome();
    const { app, press, pressEscape, frame, ran } = await start(workFolder("repo"), home);
    const kinds = () => screenKinds({ app });
    await press(",");
    expect(kinds()).toEqual(["start"]);
    await pressEscape();
    await press(",");
    expect(kinds()).toEqual(["start", "settings"]);
    const settings = await frame();
    expect(settings).not.toContain("Create a project here");
    expect(settings).toContain("Appearance");
    expect(settings).not.toContain("Statuses");
    await pressEscape();
    expect(kinds()).toEqual(["start"]);
    expect(await frame()).toContain("Create a project here");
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
