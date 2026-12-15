import { checkAgentSkills } from "./agent-skill.ts";
import { HacopaError, type JsonValue } from "./errors.ts";
import { ICON_SETS, type IconSet } from "./icons.ts";
import { checkName } from "./names.ts";
import {
  checkProjectName,
  checkStartupPage,
  DEFAULT_STARTUP_PAGE,
  hideDoneAfterDaysFromText,
  type StartupPage,
} from "./project.ts";
import { checkStoredThemeName, checkThemeName, DEFAULT_THEME } from "./themes/names.ts";

export const SETTING_SCOPES = ["user", "project"] as const;
export type SettingScope = (typeof SETTING_SCOPES)[number];

/** A command id and the keys bound to it. */
export type KeyBindings = { readonly [command: string]: readonly string[] };

/** Which editing keys the text fields take: the platform's family, or one named. */
export const EDITING_KEYS = ["platform", "mac", "pc"] as const;
export type EditingKeys = (typeof EDITING_KEYS)[number];

/**
 * The user settings with the defaults filled in. Your name has no default, nor `agentSkills`: unset,
 * the TUI has not asked about the skill yet, and an empty list is the answer no.
 */
export interface UserSettings {
  readonly theme: string;
  readonly icons: IconSet;
  readonly keyBindings: KeyBindings;
  readonly editingKeys: EditingKeys;
  readonly name: string | undefined;
  readonly agentSkills: readonly string[] | undefined;
  /** Whether the TUI asks for the latest release, at most once a day. */
  readonly updateCheck: boolean;
}

export type UserSettingKey = keyof UserSettings;

/** What `settings.json` holds: the keys that are set. */
export type StoredUserSettings = { readonly [K in UserSettingKey]?: NonNullable<UserSettings[K]> };

export const USER_SETTING_DEFAULTS: UserSettings = {
  theme: DEFAULT_THEME,
  icons: "nerd-font",
  keyBindings: {},
  editingKeys: "platform",
  name: undefined,
  agentSkills: undefined,
  updateCheck: true,
};

/** What the project database holds: the name always, the others when they are set. */
export interface StoredProjectSettings {
  readonly name: string;
  readonly startupPage?: StartupPage;
  readonly theme?: string;
  /** Unset, no Done ticket is hidden. */
  readonly hideDoneAfterDays?: number;
}

export const PROJECT_SETTING_KEYS = ["name", "startupPage", "theme", "hideDoneAfterDays"] as const;
export type ProjectSettingKey = (typeof PROJECT_SETTING_KEYS)[number];

/** A change to one project setting. `undefined` removes the setting, so its default applies. */
export type ProjectSettingChange =
  | { readonly key: "name"; readonly value: string }
  | { readonly key: "startupPage"; readonly value: StartupPage | undefined }
  | { readonly key: "theme"; readonly value: string | undefined }
  | { readonly key: "hideDoneAfterDays"; readonly value: number | undefined };

/** One setting as the commands show it. An unset setting with no default has the value null. */
export interface SettingEntry {
  readonly scope: SettingScope;
  readonly key: string;
  readonly value: JsonValue;
  readonly isDefault: boolean;
}

/** Given as a value on the command line, it puts the setting back to its default. */
export const RESET = "";

interface Rule<T> {
  /** The command line's text as the JSON value `check` takes. */
  readonly fromText: (text: string) => unknown;
  /** The check of a stored value. */
  readonly check: (value: unknown) => T;
  /** The check of a value being set, when it is stricter than the stored one. */
  readonly checkNew?: (value: unknown) => T;
}

const asText = (text: string): unknown => text;

function oneOf<T extends string>(values: readonly T[], key: string, rule: string) {
  return (value: unknown): T => {
    const found = values.find((known) => known === value);
    if (found !== undefined) return found;
    throw new HacopaError("validation", `${key} is one of ${values.join(", ")}`, {
      rule,
      values: [...values],
    });
  };
}

function text(key: string, rule: string, check: (value: string) => void) {
  return (value: unknown): string => {
    if (typeof value !== "string") {
      throw new HacopaError("validation", `${key} is a string`, { rule });
    }
    check(value);
    return value;
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function checkKeyBindings(value: unknown): KeyBindings {
  const rule = "key-bindings";
  if (!isObject(value)) {
    throw new HacopaError("validation", "keyBindings is an object of command ids", { rule });
  }
  const entries = Object.entries(value).map(([command, keys]): [string, string[]] => {
    checkName(command, "command id", rule);
    if (!Array.isArray(keys) || !keys.every((key) => typeof key === "string")) {
      throw new HacopaError("validation", "keyBindings gives each command a list of keys", {
        rule,
      });
    }
    for (const key of keys) checkName(key, "key", rule);
    return [command, [...keys]];
  });
  // fromEntries defines each key as an own property, `__proto__` included.
  return Object.fromEntries(entries);
}

function bindingsFromText(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    throw new HacopaError("validation", "keyBindings is not valid JSON", { rule: "key-bindings" });
  }
}

/** The skill's files follow `agentSkills`, so only `hacopa skill install` and `remove` change it. */
function agentSkillsFromText(): unknown {
  throw new HacopaError(
    "validation",
    "agentSkills changes with hacopa skill install and hacopa skill remove",
    { rule: "agent-skills" },
  );
}

function checkUpdateCheck(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  throw new HacopaError("validation", "updateCheck is true or false", { rule: "update-check" });
}

function booleanFromText(text: string): unknown {
  return text === "true" ? true : text === "false" ? false : text;
}

const USER_RULES: { readonly [K in UserSettingKey]: Rule<NonNullable<UserSettings[K]>> } = {
  theme: {
    fromText: asText,
    check: text("theme", "theme-name", checkStoredThemeName),
    checkNew: text("theme", "theme-name", checkThemeName),
  },
  icons: { fromText: asText, check: oneOf(ICON_SETS, "icons", "icon-set") },
  keyBindings: { fromText: bindingsFromText, check: checkKeyBindings },
  editingKeys: { fromText: asText, check: oneOf(EDITING_KEYS, "editingKeys", "editing-keys") },
  name: {
    fromText: asText,
    check: text("name", "user-name", (name) => checkName(name, "user name", "user-name")),
  },
  agentSkills: {
    fromText: agentSkillsFromText,
    check: (value) => checkAgentSkills(value, false),
    checkNew: (value) => checkAgentSkills(value, true),
  },
  updateCheck: { fromText: booleanFromText, check: checkUpdateCheck },
};

/** In the order `settings.json` and the commands list them. */
export const USER_SETTING_KEYS = Object.keys(USER_RULES) as UserSettingKey[];

export function isSettingScope(value: string): value is SettingScope {
  return (SETTING_SCOPES as readonly string[]).includes(value);
}

export function isUserSettingKey(key: string): key is UserSettingKey {
  return (USER_SETTING_KEYS as readonly string[]).includes(key);
}

export function isProjectSettingKey(key: string): key is ProjectSettingKey {
  return (PROJECT_SETTING_KEYS as readonly string[]).includes(key);
}

/** The scopes that have the key, user first. */
export function scopesOf(key: string): SettingScope[] {
  return SETTING_SCOPES.filter((scope) =>
    scope === "user" ? isUserSettingKey(key) : isProjectSettingKey(key),
  );
}

/** The value of a user setting given on the command line; `undefined` for `RESET`. */
export function userSettingFromText(key: UserSettingKey, text: string): unknown {
  if (key === "agentSkills") return agentSkillsFromText();
  return text === RESET ? undefined : USER_RULES[key].fromText(text);
}

/** The settings with one key set to `value`, checked, or removed when `value` is `undefined`. */
export function withUserSetting(
  stored: StoredUserSettings,
  key: UserSettingKey,
  value: unknown,
): StoredUserSettings {
  const next: Record<string, unknown> = {};
  for (const known of USER_SETTING_KEYS) {
    const rule = USER_RULES[known];
    if (known === key) {
      if (value !== undefined) next[known] = (rule.checkNew ?? rule.check)(value);
    } else if (stored[known] !== undefined) {
      next[known] = rule.check(stored[known]);
    }
  }
  return next as StoredUserSettings;
}

/**
 * Checks what `settings.json` holds. A refusal is a `validation` error with the rule
 * `settings-file` and, when one key is at fault, `details.key`.
 */
export function checkStoredUserSettings(value: unknown): StoredUserSettings {
  const rule = "settings-file";
  if (!isObject(value)) throw new HacopaError("validation", "it is not a JSON object", { rule });
  const stored: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!isUserSettingKey(key)) {
      throw new HacopaError("validation", `"${key}" is not a user setting`, { rule, key });
    }
    try {
      stored[key] = USER_RULES[key].check(item);
    } catch (error) {
      if (!(error instanceof HacopaError)) throw error;
      throw new HacopaError("validation", `the key "${key}": ${error.message}`, { rule, key });
    }
  }
  return stored as StoredUserSettings;
}

export function userSettingsOf(stored: StoredUserSettings): UserSettings {
  const d = USER_SETTING_DEFAULTS;
  return {
    theme: stored.theme ?? d.theme,
    icons: stored.icons ?? d.icons,
    keyBindings: stored.keyBindings ?? d.keyBindings,
    editingKeys: stored.editingKeys ?? d.editingKeys,
    name: stored.name ?? d.name,
    agentSkills: stored.agentSkills ?? d.agentSkills,
    updateCheck: stored.updateCheck ?? d.updateCheck,
  };
}

export function userSettingEntry(stored: StoredUserSettings, key: UserSettingKey): SettingEntry {
  const value = userSettingsOf(stored)[key];
  return { scope: "user", key, value: value ?? null, isDefault: stored[key] === undefined };
}

/** A project setting given on the command line, checked. */
export function projectSettingFromText(key: ProjectSettingKey, text: string): ProjectSettingChange {
  switch (key) {
    case "name":
      checkProjectName(text);
      return { key, value: text };
    case "startupPage":
      return { key, value: text === RESET ? undefined : checkStartupPage(text) };
    case "theme":
      if (text !== RESET) checkThemeName(text);
      return { key, value: text === RESET ? undefined : text };
    case "hideDoneAfterDays":
      return { key, value: text === RESET ? undefined : hideDoneAfterDaysFromText(text) };
  }
}

const PROJECT_DEFAULTS: { readonly [K in ProjectSettingKey]: string | null } = {
  name: null,
  startupPage: DEFAULT_STARTUP_PAGE,
  theme: null,
  hideDoneAfterDays: null,
};

function projectEntry(key: ProjectSettingKey, value: string | number | undefined): SettingEntry {
  return {
    scope: "project",
    key,
    value: value ?? PROJECT_DEFAULTS[key],
    isDefault: value === undefined,
  };
}

export function projectSettingEntry(
  stored: StoredProjectSettings,
  key: ProjectSettingKey,
): SettingEntry {
  return projectEntry(key, stored[key]);
}

/** The entry a change leaves, built from the change alone. */
export function changedProjectSettingEntry(change: ProjectSettingChange): SettingEntry {
  return projectEntry(change.key, change.value);
}
