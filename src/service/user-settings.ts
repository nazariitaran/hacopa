import type { Env } from "../core/env.ts";
import {
  type SettingEntry,
  USER_SETTING_KEYS,
  type UserSettingKey,
  type UserSettings,
  userSettingEntry,
  userSettingsOf,
  withUserSetting,
} from "../core/settings.ts";
import { readUserSettings, writeUserSettings } from "../store/settings-file.ts";

export function userSettings(env: Env): UserSettings {
  return userSettingsOf(readUserSettings(env));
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
