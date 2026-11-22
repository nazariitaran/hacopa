import { HacopaError, type JsonValue } from "../core/errors.ts";
import {
  isProjectSettingKey,
  isSettingScope,
  isUserSettingKey,
  PROJECT_SETTING_KEYS,
  type ProjectSettingKey,
  projectSettingFromText,
  SETTING_SCOPES,
  type SettingEntry,
  type SettingScope,
  scopesOf,
  USER_SETTING_KEYS,
  type UserSettingKey,
  userSettingFromText,
} from "../core/settings.ts";
import { getProjectSetting, listProjectSettings, setProjectSetting } from "../service/settings.ts";
import { getUserSetting, listUserSettings, setUserSetting } from "../service/user-settings.ts";
import { usageError } from "./args.ts";
import type { Call, CallLine, CommandOutput } from "./registry.ts";

type Addressed =
  | { readonly scope: "user"; readonly key: UserSettingKey }
  | { readonly scope: "project"; readonly key: ProjectSettingKey };

function scopeFlag(call: CallLine): SettingScope | undefined {
  const scope = call.string("scope");
  if (scope === undefined || isSettingScope(scope)) return scope;
  throw new HacopaError("validation", `--scope takes one of ${SETTING_SCOPES.join(", ")}`, {
    rule: "settings-scope",
    scopes: [...SETTING_SCOPES],
  });
}

function addressedIn(scope: SettingScope, key: string): Addressed {
  if (scope === "user" && isUserSettingKey(key)) return { scope, key };
  if (scope === "project" && isProjectSettingKey(key)) return { scope, key };
  const keys = scope === "user" ? [...USER_SETTING_KEYS] : [...PROJECT_SETTING_KEYS];
  throw new HacopaError(
    "not-found",
    `there is no ${scope} setting "${key}"; the ${scope} settings: ${keys.join(", ")}`,
    { key, scope, keys },
  );
}

/** The setting the call names: in `--scope` when given, else in the one scope that has the key. */
function addressed(call: CallLine, command: string): Addressed {
  const key = call.arg("key");
  const scope = scopeFlag(call);
  if (scope !== undefined) return addressedIn(scope, key);
  const scopes = scopesOf(key);
  const [only, other] = scopes;
  if (only === undefined) {
    const keys = { user: [...USER_SETTING_KEYS], project: [...PROJECT_SETTING_KEYS] };
    throw new HacopaError(
      "not-found",
      `there is no setting "${key}"; the user settings: ${keys.user.join(", ")}; ` +
        `the project settings: ${keys.project.join(", ")}`,
      { key, keys },
    );
  }
  if (other !== undefined) {
    throw usageError(
      `"${key}" is a user and a project setting; pass --scope user or --scope project`,
      ["settings", command],
      { key, scopes: [...scopes] },
    );
  }
  return addressedIn(only, key);
}

export function listNeedsProject(call: CallLine): boolean {
  return scopeFlag(call) !== "user";
}

export function getNeedsProject(call: CallLine): boolean {
  return addressed(call, "get").scope === "project";
}

export function setNeedsProject(call: CallLine): boolean {
  return addressed(call, "set").scope === "project";
}

function valueText(value: JsonValue): string {
  if (value === null) return "(not set)";
  return typeof value === "string" ? value : JSON.stringify(value);
}

function row(entry: SettingEntry): string[] {
  const suffix = entry.isDefault && entry.value !== null ? " (default)" : "";
  return [entry.scope, entry.key, `${valueText(entry.value)}${suffix}`];
}

function table(rows: readonly string[][]): string {
  const widths = [0, 1].map((column) =>
    Math.max(...rows.map((cells) => cells[column]?.length ?? 0)),
  );
  return rows
    .map((cells) => cells.map((cell, i) => cell.padEnd(widths[i] ?? 0)).join("  "))
    .join("\n");
}

/** Without `--scope`, the user settings and then the project's. */
export async function settingsList(call: Call): Promise<CommandOutput> {
  const scope = scopeFlag(call);
  const entries = [
    ...(scope === "project" ? [] : listUserSettings(call.env)),
    ...(scope === "user" ? [] : await listProjectSettings(call.resolvedProject())),
  ];
  return { value: entries, text: table(entries.map(row)) };
}

export async function settingsGet(call: Call): Promise<CommandOutput> {
  const setting = addressed(call, "get");
  const entry =
    setting.scope === "user"
      ? getUserSetting(call.env, setting.key)
      : await getProjectSetting(call.resolvedProject(), setting.key);
  return { value: entry, text: valueText(entry.value) };
}

/** An empty value puts the setting back to its default. */
export async function settingsSet(call: Call): Promise<CommandOutput> {
  const setting = addressed(call, "set");
  const text = call.arg("value");
  const entry =
    setting.scope === "user"
      ? setUserSetting(call.env, setting.key, userSettingFromText(setting.key, text))
      : await setProjectSetting(
          call.resolvedProject(),
          projectSettingFromText(setting.key, text),
          call.env,
        );
  return { value: entry, text: table([row(entry)]) };
}
