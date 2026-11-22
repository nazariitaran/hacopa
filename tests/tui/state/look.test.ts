import { afterEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { ICONS } from "../../../src/core/icons.ts";
import { DARK } from "../../../src/core/themes/dark.ts";
import { LIGHT } from "../../../src/core/themes/light.ts";
import { setProjectSetting } from "../../../src/service/settings.ts";
import { setUserSetting } from "../../../src/service/user-settings.ts";
import { settingsPath } from "../../../src/store/paths.ts";
import { closeHandles, loadedApp, logLines } from "./helpers.ts";

afterEach(closeHandles);

describe("the theme and icons in the app state", () => {
  test("come from the user settings", async () => {
    const { app } = await loadedApp(0, (_, env) => {
      setUserSetting(env, "theme", "light");
      setUserSetting(env, "icons", "nerd-font");
    });
    expect(app.getState().theme).toBe(LIGHT);
    expect(app.getState().icons).toBe(ICONS["nerd-font"]);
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
    expect(app.getState().theme).toBe(DARK);
    setUserSetting(fixture.env, "theme", "light");
    await app.actions.refresh();
    expect(app.getState().theme).toBe(LIGHT);
  });

  test("a theme name no theme has draws the default theme and shows a notice once", async () => {
    const { app } = await loadedApp(0, (_, env) => {
      writeFileSync(settingsPath(env), '{ "theme": "nope" }\n');
    });
    expect(app.getState().theme).toBe(DARK);
    expect(app.getState().notice).toBe(
      'there is no theme "nope"; the themes: dark, light; showing dark',
    );
    app.actions.clearNotice();
    await app.actions.refresh();
    expect(app.getState().notice).toBeNull();
  });

  test("a settings file that does not read gives the defaults and its error as the notice", async () => {
    const { app, logText } = await loadedApp(0, (_, env) => {
      writeFileSync(settingsPath(env), "{ theme: light");
    });
    expect(app.getState().theme).toBe(DARK);
    expect(app.getState().icons).toBe(ICONS.unicode);
    expect(app.getState().notice).toContain("settings.json");
    expect(logLines(logText())).toContainEqual(
      expect.objectContaining({ event: "tui.error", code: "validation" }),
    );
  });
});
