import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ManualClock } from "@opentui/core/testing";
import { DARK } from "../../../src/core/themes/dark.ts";
import { LIGHT } from "../../../src/core/themes/light.ts";
import { THEME_NAMES } from "../../../src/core/themes/registry.ts";
import { createLogger } from "../../../src/log/logger.ts";
import { createProject } from "../../../src/service/projects.ts";
import { listStatuses } from "../../../src/service/statuses.ts";
import { projectDatabasePath, registryPath } from "../../../src/store/paths.ts";
import { type AppStore, createAppStore } from "../../../src/tui/state/app-state.ts";
import { ALL_COMMANDS, run as runCli } from "../../cli/harness.ts";
import { freshHome, workFolder } from "../../workspace.ts";
import { footerOf, type HarnessOptions, mountApp } from "../commands/harness.tsx";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, databaseHash, type LoadedApp, loadedApp } from "../state/helpers.ts";
import { lines, lineWith, rowOf, strayColours } from "../widgets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

/** The Tickets page with the settings opened over it by `,`. */
async function openSettings(app: AppStore, options: HarnessOptions = {}) {
  const clock = new ManualClock();
  app.actions.showPage("tickets");
  const harness = await mountApp(mount, {
    app,
    followLook: true,
    renderer: { clock, width: 80, height: 40 },
    ...options,
  });
  const { setup } = harness;
  const press = (key: Parameters<typeof setup.mockInput.pressKey>[0]) =>
    step(setup, () => setup.mockInput.pressKey(key));
  const tab = (shift = false) => step(setup, () => setup.mockInput.pressTab({ shift }));
  const enter = () => step(setup, () => setup.mockInput.pressEnter());
  const right = () => step(setup, () => setup.mockInput.pressArrow("right"));
  const pressEscape = async () => {
    await step(setup, () => setup.mockInput.pressEscape());
    return step(setup, () => clock.advance(20));
  };
  /** Draws frames until the check holds: a save runs after the key that commits it. */
  const until = async (check: () => boolean) => {
    for (let tries = 0; tries < 100; tries++) {
      const frame = await step(setup, () => Bun.sleep(2));
      if (check()) return frame;
    }
    throw new Error("the check never held");
  };
  const frame = await press(",");
  return { ...harness, frame, press, tab, enter, right, pressEscape, until };
}

type Settings = Awaited<ReturnType<typeof openSettings>>;

/** The option under the open select's cursor. */
function optionUnderCursor(frame: string): string | undefined {
  return frame.match(/^│ › (\S+)/m)?.[1];
}

/** Every option of the open select, first to last. */
async function optionsOfOpenSelect(settings: Settings): Promise<string[]> {
  let frame = await settings.press("HOME");
  const seen: string[] = [];
  for (let option = optionUnderCursor(frame); option !== undefined; ) {
    if (seen.at(-1) === option) break;
    seen.push(option);
    frame = await settings.press("ARROW_DOWN");
    option = optionUnderCursor(frame);
  }
  return seen;
}

/** From the tab row, the project tab's field at `index`, focused. */
async function projectField(settings: Settings, index: number): Promise<string> {
  await settings.right();
  let frame = await settings.tab();
  for (let at = 0; at < index; at++) frame = await settings.tab();
  return frame;
}

function userSettingsFile(loaded: LoadedApp): Record<string, unknown> {
  const file = join(loaded.fixture.env.HACOPA_HOME, "settings.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
}

function emptyApp(): AppStore {
  const home = freshHome();
  const log = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "tui" });
  return createAppStore({ log, env: { HACOPA_HOME: home } });
}

describe("opening the settings", () => {
  test("`,` pushes the settings page over the one on show, and escape goes back", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    expect(settings.frame).toContain("User");
    expect(settings.frame).toContain("Project");
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets", "settings"]);

    await settings.press(",");
    expect(app.getState().screens).toHaveLength(2);

    await settings.pressEscape();
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
  });

  test("escape in the form goes back too", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    await settings.tab();
    await settings.pressEscape();
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
  });

  test("the footer shows the tab row's keys and the page's", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app, { renderer: { width: 140, height: 40 } });
    expect(footerOf(settings.frame)).toStartWith(
      "left Previous tab  right Next tab  tab Next part  shift+tab Previous part  escape Back",
    );
  });
});

describe("the user tab", () => {
  test("the theme field offers every theme in the registry, nine in all", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    await settings.tab();
    await settings.enter();
    const offered = await optionsOfOpenSelect(settings);
    expect(offered).toEqual([...THEME_NAMES]);
    expect(offered).toHaveLength(9);
  });

  test("a theme change repaints the frame at once, and settings.json holds it", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    expect(strayColours(settings.setup.captureSpans(), DARK)).toEqual([]);

    await settings.tab();
    await settings.enter();
    await settings.press("ARROW_DOWN");
    await settings.enter();
    await settings.until(() => loaded.app.getState().theme === LIGHT);

    expect(strayColours(settings.setup.captureSpans(), LIGHT)).toEqual([]);
    expect(userSettingsFile(loaded)).toEqual({ theme: "light" });
    const frame = settings.setup.captureCharFrame();
    expect(lines(frame)[rowOf(frame, "Theme") + 1]).toContain("light");
  });

  test("an icon change applies at once", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    await settings.tab();
    await settings.tab();
    await settings.enter();
    await settings.press("ARROW_DOWN");
    await settings.enter();
    await settings.until(() => loaded.app.getState().user.icons === "nerd-font");
    expect(userSettingsFile(loaded)).toEqual({ icons: "nerd-font" });
    expect(settings.setup.captureCharFrame()).toContain("Nerd Font");
  });

  test("your name saves when focus leaves it, and an empty one clears it", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    await settings.tab();
    await settings.tab();
    await settings.tab();
    await step(settings.setup, () => settings.setup.mockInput.typeText("Ada"));
    expect(userSettingsFile(loaded)).toEqual({});

    await settings.tab();
    await settings.until(() => loaded.app.getState().user.name === "Ada");
    expect(userSettingsFile(loaded)).toEqual({ name: "Ada" });

    await settings.tab(true);
    for (let typed = 0; typed < 3; typed++) await settings.press("BACKSPACE");
    await settings.enter();
    await settings.until(() => loaded.app.getState().user.name === undefined);
    expect(userSettingsFile(loaded)).toEqual({});
  });

  test("a refused value shows its message under the field, not as the notice, and writes nothing", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    for (let at = 0; at < 3; at++) await settings.tab();
    await settings.press(" ");
    await settings.enter();
    const message = "a user name cannot be blank";
    const shown = await settings.until(() => settings.setup.captureCharFrame().includes(message));
    expect(rowOf(shown, message)).toBe(rowOf(shown, "Your name") + 2);
    expect(userSettingsFile(loaded)).toEqual({});
    expect(loaded.app.getState().notice).toBeNull();
  });

  test("lists every command with its keys, a rebound one included, and names settings.json", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app, {
      settings: { keyBindings: { "app.quit": ["x"] } },
      renderer: { width: 100, height: 60 },
    });
    expect(lineWith(settings.frame, "app.quit")).toMatch(/Quit\s+app\.quit\s+x\s/);
    expect(lineWith(settings.frame, "app.settings")).toMatch(/Settings\s+app\.settings\s+,\s/);
    const path = loaded.app.getState().settingsFile;
    expect(lines(settings.frame).join("").replace(/[│ ]/g, "")).toContain(path.replace(/ /g, ""));
  });

  test("tab walks the tab row, the form and the bindings, and wraps; shift+tab walks back", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    const focusedLayers = () =>
      settings.keymap
        .getCommandEntries({ visibility: "active" })
        .map((entry) => entry.command.name);
    expect(focusedLayers()).toContain("tabs.next");

    await settings.tab();
    expect(focusedLayers()).toContain("select.open");
    for (let at = 0; at < 5; at++) await settings.tab();
    expect(focusedLayers()).toContain("rows.down");
    expect(focusedLayers()).not.toContain("select.open");
    await settings.tab();
    expect(focusedLayers()).toContain("tabs.next");

    await settings.tab(true);
    expect(focusedLayers()).toContain("rows.down");
    await settings.tab(true);
    expect(focusedLayers()).toContain("select.open");
    // Back in on the last field: two steps more reach your name, not the tab row.
    await settings.tab(true);
    await settings.tab(true);
    expect(focusedLayers()).toContain("field.paste");
  });
});

describe("the project tab", () => {
  test("the theme field offers none and every theme in the registry", async () => {
    const { app } = await loadedApp();
    const settings = await openSettings(app);
    await projectField(settings, 2);
    await settings.enter();
    const offered = await optionsOfOpenSelect(settings);
    expect(offered).toEqual(["none", ...THEME_NAMES]);
  });

  test("a startup page chosen here is what `hacopa settings get` prints", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    await projectField(settings, 1);
    await settings.enter();
    await settings.press("ARROW_DOWN");
    await settings.enter();
    await settings.until(
      () =>
        loaded.app
          .getState()
          .project?.settings.some(
            (entry) => entry.key === "startupPage" && entry.value === "docs",
          ) === true,
    );

    const result = await runCli(["settings", "get", "startupPage", "--project", "demo", "--json"], {
      home: loaded.fixture.env.HACOPA_HOME,
      commands: ALL_COMMANDS,
    });
    expect(result.stderr).toBe("");
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      scope: "project",
      key: "startupPage",
      value: "docs",
      isDefault: false,
    });
  });

  test("a rename to a taken name shows the message under the field and writes nothing", async () => {
    const loaded = await loadedApp();
    const { env } = loaded.fixture;
    await createProject({ cwd: workFolder("taken"), env, name: "taken" });
    const database = projectDatabasePath(loaded.fixture.id, env);
    const registry = readFileSync(registryPath(env), "utf8");
    const before = databaseHash(database);

    const settings = await openSettings(loaded.app);
    await projectField(settings, 0);
    for (let typed = 0; typed < 4; typed++) await settings.press("BACKSPACE");
    await step(settings.setup, () => settings.setup.mockInput.typeText("taken"));
    await settings.enter();
    const message = 'a project named "taken" exists';
    const frame = await settings.until(() => settings.setup.captureCharFrame().includes(message));

    expect(rowOf(frame, message)).toBe(rowOf(frame, "Name") + 2);
    expect(lines(frame)[rowOf(frame, "Name") + 1]).toContain("taken");
    expect(loaded.app.getState().project?.name).toBe("demo");
    expect(databaseHash(database)).toBe(before);
    expect(readFileSync(registryPath(env), "utf8")).toBe(registry);
  });

  test("a project theme applies at once, and none gives the user's theme back", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    await projectField(settings, 2);
    await settings.enter();
    await settings.press("ARROW_DOWN");
    await settings.press("ARROW_DOWN");
    await settings.enter();
    await settings.until(() => loaded.app.getState().theme === LIGHT);
    expect(strayColours(settings.setup.captureSpans(), LIGHT)).toEqual([]);

    await settings.enter();
    await settings.press("HOME");
    await settings.enter();
    await settings.until(() => loaded.app.getState().theme === DARK);
    const theme = loaded.app.getState().project?.settings.find((entry) => entry.key === "theme");
    expect(theme?.isDefault).toBe(true);
  });

  test("the starting status moves to the status chosen", async () => {
    const loaded = await loadedApp();
    const settings = await openSettings(loaded.app);
    const frame = await projectField(settings, 3);
    expect(lineWith(frame, "Todo")).toContain("Todo");
    await settings.enter();
    await settings.press("ARROW_DOWN");
    await settings.enter();
    const starting = () =>
      loaded.app.getState().project?.statuses.find((status) => status.isStarting)?.name;
    await settings.until(() => starting() === "In progress");
    const stored = await listStatuses(loaded.handle);
    expect(stored.find((status) => status.isStarting)?.name).toBe("In progress");
  });

  test("with no project open, it says so", async () => {
    const settings = await openSettings(emptyApp());
    const frame = await settings.right();
    expect(frame).toContain("No project is open.");
    expect(frame).not.toContain("Startup page");
  });
});

test("the screen shows no setting that milestone 8 owns", async () => {
  const { app } = await loadedApp();
  const settings = await openSettings(app, { renderer: { width: 80, height: 60 } });
  const user = settings.frame;
  const project = await settings.right();
  for (const frame of [user, project]) {
    expect(frame.toLowerCase()).not.toContain("agent");
    expect(frame.toLowerCase()).not.toContain("integration");
  }
});
