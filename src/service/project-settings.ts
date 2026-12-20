import type { Env } from "../core/env.ts";
import {
  changedProjectSettingEntry,
  PROJECT_SETTING_KEYS,
  type ProjectSettingChange,
  type ProjectSettingKey,
  projectSettingEntry,
  type SettingEntry,
  type StoredProjectSettings,
} from "../core/settings.ts";
import { storeOf } from "./handle.ts";
import { type ProjectHandle, renameProject } from "./projects.ts";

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
      await store.setProjectTheme(change.value);
      return changedProjectSettingEntry(change);
    case "hideDoneAfterDays":
      await store.setHideDoneAfterDays(change.value);
      return changedProjectSettingEntry(change);
  }
}
