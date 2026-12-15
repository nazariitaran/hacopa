import { describe, expect, test } from "bun:test";
import {
  checkStoredUserSettings,
  projectSettingEntry,
  projectSettingFromText,
  RESET,
  scopesOf,
  USER_SETTING_DEFAULTS,
  USER_SETTING_KEYS,
  userSettingEntry,
  userSettingFromText,
  userSettingsOf,
  withUserSetting,
} from "../../src/core/settings.ts";
import { DEFAULT_THEME, effectiveTheme } from "../../src/core/themes/names.ts";
import { THEME_NAMES } from "../../src/core/themes/registry.ts";
import { expectHacopaError } from "../hacopa-error.ts";

describe("the effective theme", () => {
  test("is the project's theme when it is set, else the user's, else hacopa", () => {
    expect(effectiveTheme("light", "monokai")).toBe("light");
    expect(effectiveTheme(undefined, "monokai")).toBe("monokai");
    expect(effectiveTheme(undefined, undefined)).toBe("hacopa");
    expect(DEFAULT_THEME).toBe("hacopa");
  });
});

describe("user settings", () => {
  test("the keys and their defaults", () => {
    expect(USER_SETTING_KEYS).toEqual([
      "theme",
      "icons",
      "keyBindings",
      "editingKeys",
      "name",
      "agentSkills",
      "updateCheck",
    ]);
    expect(userSettingsOf({})).toEqual({
      theme: "hacopa",
      icons: "nerd-font",
      keyBindings: {},
      editingKeys: "platform",
      name: undefined,
      agentSkills: undefined,
      updateCheck: true,
    });
    expect(USER_SETTING_DEFAULTS).toEqual(userSettingsOf({}));
  });

  test("values from the command line become typed values", () => {
    expect(userSettingFromText("theme", "light")).toBe("light");
    for (const text of ["claude", RESET]) {
      expectHacopaError(() => userSettingFromText("agentSkills", text), {
        code: "validation",
        details: { rule: "agent-skills" },
      });
    }
    expect(userSettingFromText("keyBindings", '{"app.quit":["ctrl+q"]}')).toEqual({
      "app.quit": ["ctrl+q"],
    });
    expect(userSettingFromText("name", RESET)).toBeUndefined();
    expect(userSettingFromText("updateCheck", "false")).toBe(false);
    expect(userSettingFromText("updateCheck", "true")).toBe(true);
    expect(userSettingFromText("updateCheck", RESET)).toBeUndefined();
    expectHacopaError(() => userSettingFromText("keyBindings", "{"), {
      code: "validation",
      details: { rule: "key-bindings" },
    });
  });

  test("withUserSetting checks the value, keeps the other keys and removes a reset key", () => {
    const stored = withUserSetting({ theme: "light" }, "icons", "nerd-font");
    expect(stored).toEqual({ theme: "light", icons: "nerd-font" });
    expect(withUserSetting(stored, "theme", undefined)).toEqual({ icons: "nerd-font" });
    const refusals: [Parameters<typeof withUserSetting>[1], unknown, string][] = [
      ["theme", "", "theme-name"],
      ["theme", "nope", "theme-name"],
      ["icons", "emoji", "icon-set"],
      ["keyBindings", ["ctrl+q"], "key-bindings"],
      ["keyBindings", { "app.quit": "ctrl+q" }, "key-bindings"],
      ["keyBindings", { "app.quit": [""] }, "key-bindings"],
      ["keyBindings", { " ": ["ctrl+q"] }, "key-bindings"],
      ["editingKeys", "windows", "editing-keys"],
      ["name", "a\nb", "user-name"],
      ["name", 7, "user-name"],
      ["agentSkills", "claude", "agent-skills"],
      ["agentSkills", ["claude", "claude"], "agent-skills"],
      ["agentSkills", [""], "agent-skills"],
      ["agentSkills", ["nope"], "unknown-agent"],
      ["updateCheck", "no", "update-check"],
      ["updateCheck", 1, "update-check"],
    ];
    for (const [key, value, rule] of refusals) {
      expectHacopaError(() => withUserSetting(stored, key, value), { code: "validation", rule });
    }
  });

  test("a set checks the new theme against the registry, a kept one only as a name", () => {
    const kept = withUserSetting({ theme: "from-a-newer-hacopa" }, "icons", "nerd-font");
    expect(kept).toEqual({ theme: "from-a-newer-hacopa", icons: "nerd-font" });
    expectHacopaError(() => withUserSetting(kept, "theme", "nope"), {
      code: "validation",
      details: { rule: "theme-name", values: [...THEME_NAMES] },
    });
  });

  test("a key binding named __proto__ is kept as an own key", () => {
    const value = userSettingFromText("keyBindings", '{"__proto__":["x"]}');
    const stored = withUserSetting({}, "keyBindings", value);
    expect(Object.keys(stored.keyBindings ?? {})).toEqual(["__proto__"]);
    expect(Object.getPrototypeOf(stored.keyBindings)).toBe(Object.prototype);
  });

  test("the stored file is checked strictly, naming the key at fault", () => {
    expect(checkStoredUserSettings({ theme: "light", agentSkills: ["claude", "later"] })).toEqual({
      theme: "light",
      agentSkills: ["claude", "later"],
    });
    expectHacopaError(() => checkStoredUserSettings([]), {
      code: "validation",
      details: { rule: "settings-file" },
    });
    expectHacopaError(() => checkStoredUserSettings({ view: "board" }), {
      code: "validation",
      details: { rule: "settings-file", key: "view" },
    });
    expectHacopaError(() => checkStoredUserSettings({ icons: "emoji" }), {
      code: "validation",
      details: { rule: "settings-file", key: "icons" },
    });
    expect(checkStoredUserSettings({ theme: "nope" })).toEqual({ theme: "nope" });
    expectHacopaError(() => checkStoredUserSettings({ theme: " " }), {
      code: "validation",
      details: { rule: "settings-file", key: "theme" },
    });
    expectHacopaError(() => checkStoredUserSettings({ name: null }), {
      code: "validation",
      details: { rule: "settings-file", key: "name" },
    });
  });

  test("an entry says whether the value is the default", () => {
    expect(userSettingEntry({}, "theme")).toEqual({
      scope: "user",
      key: "theme",
      value: "hacopa",
      isDefault: true,
    });
    expect(userSettingEntry({}, "name")).toEqual({
      scope: "user",
      key: "name",
      value: null,
      isDefault: true,
    });
    expect(userSettingEntry({ theme: "dark" }, "theme").isDefault).toBe(false);
  });
});

describe("project settings", () => {
  test("values from the command line are checked", () => {
    expect(projectSettingFromText("startupPage", "docs")).toEqual({
      key: "startupPage",
      value: "docs",
    });
    expect(projectSettingFromText("startupPage", RESET)).toEqual({
      key: "startupPage",
      value: undefined,
    });
    expect(projectSettingFromText("theme", RESET)).toEqual({ key: "theme", value: undefined });
    expect(projectSettingFromText("name", "demo")).toEqual({ key: "name", value: "demo" });
    expect(projectSettingFromText("hideDoneAfterDays", "30")).toEqual({
      key: "hideDoneAfterDays",
      value: 30,
    });
    expect(projectSettingFromText("hideDoneAfterDays", RESET)).toEqual({
      key: "hideDoneAfterDays",
      value: undefined,
    });
    const refusals: [Parameters<typeof projectSettingFromText>[0], string, string][] = [
      ["startupPage", "tickets", "startup-page"],
      ["theme", "a\tb", "theme-name"],
      ["theme", "nope", "theme-name"],
      ["name", RESET, "project-name"],
      ["hideDoneAfterDays", "0", "hide-done-days"],
      ["hideDoneAfterDays", "a week", "hide-done-days"],
    ];
    for (const [key, text, rule] of refusals) {
      expectHacopaError(() => projectSettingFromText(key, text), { code: "validation", rule });
    }
  });

  test("an entry fills in the startup page's default", () => {
    expect(projectSettingEntry({ name: "demo" }, "startupPage")).toEqual({
      scope: "project",
      key: "startupPage",
      value: "docs",
      isDefault: true,
    });
    expect(projectSettingEntry({ name: "demo" }, "theme").value).toBeNull();
    expect(projectSettingEntry({ name: "demo" }, "name").isDefault).toBe(false);
    expect(projectSettingEntry({ name: "demo" }, "hideDoneAfterDays")).toEqual({
      scope: "project",
      key: "hideDoneAfterDays",
      value: null,
      isDefault: true,
    });
    expect(
      projectSettingEntry({ name: "demo", hideDoneAfterDays: 14 }, "hideDoneAfterDays"),
    ).toMatchObject({ value: 14, isDefault: false });
  });
});

test("name and theme are in both scopes, the other keys in one", () => {
  expect(scopesOf("name")).toEqual(["user", "project"]);
  expect(scopesOf("theme")).toEqual(["user", "project"]);
  expect(scopesOf("icons")).toEqual(["user"]);
  expect(scopesOf("startupPage")).toEqual(["project"]);
  expect(scopesOf("hideDoneAfterDays")).toEqual(["project"]);
  expect(scopesOf("nope")).toEqual([]);
});
