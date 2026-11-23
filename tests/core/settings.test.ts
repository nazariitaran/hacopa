import { describe, expect, test } from "bun:test";
import { HacopaError } from "../../src/core/errors.ts";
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

function refusal(work: () => unknown): HacopaError {
  try {
    work();
  } catch (error) {
    if (error instanceof HacopaError) return error;
    throw error;
  }
  throw new Error("expected a HacopaError");
}

describe("the effective theme", () => {
  test("is the project's theme when it is set, else the user's, else dark", () => {
    expect(effectiveTheme("light", "monokai")).toBe("light");
    expect(effectiveTheme(undefined, "monokai")).toBe("monokai");
    expect(effectiveTheme(undefined, undefined)).toBe("dark");
    expect(DEFAULT_THEME).toBe("dark");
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
      "logLevel",
      "agentIntegration",
    ]);
    expect(userSettingsOf({})).toEqual({
      theme: "dark",
      icons: "unicode",
      keyBindings: {},
      editingKeys: "platform",
      name: undefined,
      logLevel: "info",
      agentIntegration: false,
    });
    expect(USER_SETTING_DEFAULTS).toEqual(userSettingsOf({}));
  });

  test("values from the command line become typed values", () => {
    expect(userSettingFromText("theme", "light")).toBe("light");
    expect(userSettingFromText("agentIntegration", "true")).toBe(true);
    expect(userSettingFromText("agentIntegration", "false")).toBe(false);
    expect(userSettingFromText("keyBindings", '{"app.quit":["ctrl+q"]}')).toEqual({
      "app.quit": ["ctrl+q"],
    });
    expect(userSettingFromText("name", RESET)).toBeUndefined();
    expect(refusal(() => userSettingFromText("keyBindings", "{")).details).toEqual({
      rule: "key-bindings",
    });
  });

  test("withUserSetting checks the value, keeps the other keys and removes a reset key", () => {
    const stored = withUserSetting({ theme: "light" }, "logLevel", "debug");
    expect(stored).toEqual({ theme: "light", logLevel: "debug" });
    expect(withUserSetting(stored, "theme", undefined)).toEqual({ logLevel: "debug" });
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
      ["logLevel", "loud", "log-level"],
      ["agentIntegration", "yes", "agent-integration"],
    ];
    for (const [key, value, rule] of refusals) {
      const error = refusal(() => withUserSetting(stored, key, value));
      expect([key, error.code, error.details.rule]).toEqual([key, "validation", rule]);
    }
  });

  test("a set checks the new theme against the registry, a kept one only as a name", () => {
    const kept = withUserSetting({ theme: "from-a-newer-hacopa" }, "logLevel", "debug");
    expect(kept).toEqual({ theme: "from-a-newer-hacopa", logLevel: "debug" });
    expect(refusal(() => withUserSetting(kept, "theme", "nope")).details).toEqual({
      rule: "theme-name",
      values: [...THEME_NAMES],
    });
  });

  test("a key binding named __proto__ is kept as an own key", () => {
    const value = userSettingFromText("keyBindings", '{"__proto__":["x"]}');
    const stored = withUserSetting({}, "keyBindings", value);
    expect(Object.keys(stored.keyBindings ?? {})).toEqual(["__proto__"]);
    expect(Object.getPrototypeOf(stored.keyBindings)).toBe(Object.prototype);
  });

  test("the stored file is checked strictly, naming the key at fault", () => {
    expect(checkStoredUserSettings({ theme: "light", agentIntegration: true })).toEqual({
      theme: "light",
      agentIntegration: true,
    });
    expect(refusal(() => checkStoredUserSettings([])).details).toEqual({ rule: "settings-file" });
    const unknown = refusal(() => checkStoredUserSettings({ view: "board" }));
    expect(unknown.details).toEqual({ rule: "settings-file", key: "view" });
    const invalid = refusal(() => checkStoredUserSettings({ logLevel: "loud" }));
    expect(invalid.details).toEqual({ rule: "settings-file", key: "logLevel" });
    expect(invalid.message).toBe('the key "logLevel": logLevel is one of error, warn, info, debug');
    expect(checkStoredUserSettings({ theme: "nope" })).toEqual({ theme: "nope" });
    const blankTheme = refusal(() => checkStoredUserSettings({ theme: " " }));
    expect(blankTheme.details).toEqual({ rule: "settings-file", key: "theme" });
    const unset = refusal(() => checkStoredUserSettings({ name: null }));
    expect(unset.details).toEqual({ rule: "settings-file", key: "name" });
  });

  test("an entry says whether the value is the default", () => {
    expect(userSettingEntry({}, "theme")).toEqual({
      scope: "user",
      key: "theme",
      value: "dark",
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
    const refusals: [Parameters<typeof projectSettingFromText>[0], string, string][] = [
      ["startupPage", "tickets", "startup-page"],
      ["theme", "a\tb", "theme-name"],
      ["theme", "nope", "theme-name"],
      ["name", RESET, "project-name"],
    ];
    for (const [key, text, rule] of refusals) {
      expect(refusal(() => projectSettingFromText(key, text)).details.rule).toBe(rule);
    }
  });

  test("an entry fills in the startup page's default", () => {
    expect(projectSettingEntry({ name: "demo" }, "startupPage")).toEqual({
      scope: "project",
      key: "startupPage",
      value: "board",
      isDefault: true,
    });
    expect(projectSettingEntry({ name: "demo" }, "theme").value).toBeNull();
    expect(projectSettingEntry({ name: "demo" }, "name").isDefault).toBe(false);
  });
});

test("name and theme are in both scopes, the other keys in one", () => {
  expect(scopesOf("name")).toEqual(["user", "project"]);
  expect(scopesOf("theme")).toEqual(["user", "project"]);
  expect(scopesOf("logLevel")).toEqual(["user"]);
  expect(scopesOf("startupPage")).toEqual(["project"]);
  expect(scopesOf("nope")).toEqual([]);
});
