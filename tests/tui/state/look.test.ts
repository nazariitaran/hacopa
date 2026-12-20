import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ICONS } from "../../../src/core/icons.ts";
import { DARK } from "../../../src/core/themes/dark.ts";
import { HACOPA } from "../../../src/core/themes/hacopa.ts";
import { LIGHT } from "../../../src/core/themes/light.ts";
import { createLogger } from "../../../src/log/logger.ts";
import { setProjectSetting } from "../../../src/service/project-settings.ts";
import { setUserSetting } from "../../../src/service/user-settings.ts";
import { settingsPath } from "../../../src/store/paths.ts";
import { createAppStore } from "../../../src/tui/state/app-state.ts";
import { freshHome } from "../../workspace.ts";
import { closeHandles, loadedApp, logLines } from "./helpers.ts";

afterEach(closeHandles);

const UNKNOWN_THEME = '{ "theme": "nope" }\n';
const BROKEN = "{ theme: light";

describe("the theme and icons in the app state", () => {
  test("come from the user settings", async () => {
    const { app } = await loadedApp(0, (_, env) => {
      setUserSetting(env, "theme", "light");
      setUserSetting(env, "icons", "unicode");
    });
    expect(app.getState().theme).toBe(LIGHT);
    expect(app.getState().icons).toBe(ICONS.unicode);
  });

  test("a project theme wins over the user's, and an unset one falls back to it", async () => {
    const { app, handle, fixture } = await loadedApp(0, async (handle, env) => {
      setUserSetting(env, "theme", "dark");
      await setProjectSetting(handle, { key: "theme", value: "light" }, env);
    });
    expect(app.getState().theme).toBe(LIGHT);
    await setProjectSetting(handle, { key: "theme", value: undefined }, fixture.env);
    await app.actions.refresh();
    expect(app.getState().theme).toBe(DARK);
  });

  test("a refresh takes a theme changed in settings.json", async () => {
    const { app, fixture } = await loadedApp(0);
    expect(app.getState().theme).toBe(HACOPA);
    setUserSetting(fixture.env, "theme", "light");
    await app.actions.refresh();
    expect(app.getState().theme).toBe(LIGHT);
  });

  test("a theme name no theme has draws the default theme and shows a notice once", async () => {
    const { app } = await loadedApp(0, (_, env) => {
      writeFileSync(settingsPath(env), UNKNOWN_THEME);
    });
    expect(app.getState().theme).toBe(HACOPA);
    expect(app.getState().notice).toBe(
      'there is no theme "nope"; showing hacopa; the themes: catppuccin-frappe, catppuccin-latte, catppuccin-macchiato, catppuccin-mocha, dark, dracula, github-dark, github-light, gruvbox-dark, gruvbox-light, hacopa, high-contrast-dark, high-contrast-light, light, monokai, nord, rose-pine, rose-pine-dawn, solarized-dark, solarized-light, tokyo-night, tokyo-night-day',
    );
    expect(app.getState().noticeKind).toBe("error");
    app.actions.clearNotice();
    await app.actions.refresh();
    expect(app.getState().notice).toBeNull();
  });

  test("the notice clears when a project theme that exists loads", async () => {
    const { app } = await loadedApp(0, async (handle, env) => {
      writeFileSync(settingsPath(env), UNKNOWN_THEME);
      await setProjectSetting(handle, { key: "theme", value: "light" }, env);
    });
    expect(app.getState().theme).toBe(LIGHT);
    expect(app.getState().notice).toBeNull();
  });

  test("the notice clears when settings.json is fixed, but another notice stays", async () => {
    const { app, fixture } = await loadedApp(0, (_, env) => {
      writeFileSync(settingsPath(env), UNKNOWN_THEME);
    });
    expect(app.getState().notice).toStartWith('there is no theme "nope"');
    setUserSetting(fixture.env, "theme", "light");
    await app.actions.refresh();
    expect(app.getState().notice).toBeNull();
    expect(app.getState().theme).toBe(LIGHT);

    writeFileSync(settingsPath(fixture.env), UNKNOWN_THEME);
    await app.actions.refresh();
    app.actions.showNotice("something else");
    setUserSetting(fixture.env, "theme", "light");
    await app.actions.refresh();
    expect(app.getState().notice).toBe("something else");
  });

  test("a settings file that does not read gives the defaults and its error, logged once", async () => {
    const { app, logText } = await loadedApp(0, (_, env) => {
      writeFileSync(settingsPath(env), BROKEN);
    });
    expect(app.getState().theme).toBe(HACOPA);
    expect(app.getState().icons).toBe(ICONS["nerd-font"]);
    expect(app.getState().notice).toContain("settings.json");
    await app.actions.refresh();
    await app.actions.refresh();
    const errors = logLines(logText()).filter((line) => line.event === "tui.error");
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ code: "validation" });
  });

  test("with no project open, a refresh is false when the settings file does not read", async () => {
    const env = { HACOPA_HOME: freshHome() };
    const log = createLogger({ folder: mkdtempSync(join(env.HACOPA_HOME, "log-")), front: "tui" });
    const app = createAppStore({ log, env });
    expect(await app.actions.refresh()).toBe(true);
    writeFileSync(settingsPath(env), BROKEN);
    expect(await app.actions.refresh()).toBe(false);
    expect(app.getState().notice).toContain("settings.json");
  });
});
