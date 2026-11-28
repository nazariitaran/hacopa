import { homedir } from "node:os";
import { sep } from "node:path";
import type { LogLevel } from "../core/log-levels.ts";
import {
  type EditingKeys,
  type SettingEntry,
  USER_SETTING_DEFAULTS,
  USER_SETTING_KEYS,
  type UserSettingKey,
  type UserSettings,
  userSettingEntry,
  userSettingsOf,
  withUserSetting,
} from "../core/settings.ts";
import { settingsPath } from "../store/paths.ts";
import { readUserSettings, writeUserSettings } from "../store/settings-file.ts";

type Env = Readonly<Record<string, string | undefined>>;

/** The full path of `settings.json`, which the key bindings are edited in. */
export function userSettingsFile(env: Env): string {
  return settingsPath(env);
}

/** The path with the home folder written `~`, as it is shown to a person. */
export function shortPath(path: string): string {
  const home = homedir();
  if (home === "" || (path !== home && !path.startsWith(home + sep))) return path;
  return `~${path.slice(home.length)}`;
}

export function userSettings(env: Env): UserSettings {
  return userSettingsOf(readUserSettings(env));
}

/** The level the user settings give the log. */
export function userLogLevel(env: Env): LogLevel {
  return readUserSettings(env).logLevel ?? USER_SETTING_DEFAULTS.logLevel;
}

/** The editing key family the user settings name, or `platform`. */
export function userEditingKeys(env: Env): EditingKeys {
  return readUserSettings(env).editingKeys ?? USER_SETTING_DEFAULTS.editingKeys;
}

export function listUserSettings(env: Env): SettingEntry[] {
  const stored = readUserSettings(env);
  return USER_SETTING_KEYS.map((key) => userSettingEntry(stored, key));
}

export function getUserSetting(env: Env, key: UserSettingKey): SettingEntry {
  return userSettingEntry(readUserSettings(env), key);
}

/**
 * Checks the value, then rewrites `settings.json`. `undefined` removes the key, so its default
 * applies. A file that does not read is never written over.
 */
export function setUserSetting(env: Env, key: UserSettingKey, value: unknown): SettingEntry {
  const next = withUserSetting(readUserSettings(env), key, value);
  writeUserSettings(env, next);
  return userSettingEntry(next, key);
}
