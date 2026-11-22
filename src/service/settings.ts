import type { LogLevel } from "../core/log-levels.ts";
import {
  changedProjectSettingEntry,
  PROJECT_SETTING_KEYS,
  type ProjectSettingChange,
  type ProjectSettingKey,
  projectSettingEntry,
  type SettingEntry,
  type StoredProjectSettings,
  USER_SETTING_DEFAULTS,
  USER_SETTING_KEYS,
  type UserSettingKey,
  type UserSettings,
  userSettingEntry,
  userSettingsOf,
  withUserSetting,
} from "../core/settings.ts";
import { checkThemeName, effectiveTheme as themeOf } from "../core/themes/names.ts";
import { readUserSettings, writeUserSettings } from "../store/settings-file.ts";
import { storeOf } from "./handle.ts";
import { type ProjectHandle, renameProject } from "./projects.ts";

type Env = Readonly<Record<string, string | undefined>>;

export function userSettings(env: Env): UserSettings {
  return userSettingsOf(readUserSettings(env));
}

/** The level the user settings give the log. */
export function userLogLevel(env: Env): LogLevel {
  return readUserSettings(env).logLevel ?? USER_SETTING_DEFAULTS.logLevel;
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

function projectSettings(handle: ProjectHandle): Promise<StoredProjectSettings> {
  return storeOf(handle).getProjectSettings();
}

export async function listProjectSettings(handle: ProjectHandle): Promise<SettingEntry[]> {
  const stored = await projectSettings(handle);
  return PROJECT_SETTING_KEYS.map((key) => projectSettingEntry(stored, key));
}

export async function getProjectSetting(
  handle: ProjectHandle,
  key: ProjectSettingKey,
): Promise<SettingEntry> {
  return projectSettingEntry(await projectSettings(handle), key);
}

/**
 * A new name is written to the project's database and to the registry. The entry comes from the
 * write itself, so another setting's invalid row cannot fail a write that has been made.
 */
export async function setProjectSetting(
  handle: ProjectHandle,
  change: ProjectSettingChange,
  env: Env,
): Promise<SettingEntry> {
  const store = storeOf(handle);
  switch (change.key) {
    case "name": {
      const { name } = await renameProject(handle, change.value, env);
      return changedProjectSettingEntry({ key: "name", value: name });
    }
    case "startupPage":
      await store.setStartupPage(change.value);
      return changedProjectSettingEntry(change);
    case "theme":
      if (change.value !== undefined) checkThemeName(change.value);
      await store.setProjectTheme(change.value);
      return changedProjectSettingEntry(change);
  }
}

/** The project's theme when it has one, else the user's, else the default. */
export async function effectiveTheme(handle: ProjectHandle, env: Env): Promise<string> {
  const project = await projectSettings(handle);
  return themeOf(project.theme, readUserSettings(env).theme);
}
