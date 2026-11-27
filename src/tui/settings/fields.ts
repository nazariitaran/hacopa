import type { IconSet } from "../../core/icons.ts";
import type { LogLevel } from "../../core/log-levels.ts";
import { DEFAULT_STARTUP_PAGE, isStartupPage, type StartupPage } from "../../core/project.ts";
import type { EditingKeys, UserSettings } from "../../core/settings.ts";
import { THEME_NAMES } from "../../core/themes/registry.ts";
import type { CommandRegistry } from "../commands/registry.ts";
import type { AppActions, ProjectState } from "../state/app-state.ts";
import type { FormField } from "../widgets/form.tsx";
import type { SelectOption } from "../widgets/select.tsx";

/** One setting as a field of the settings form. */
export interface SettingField {
  readonly field: FormField;
  /** The saved value, as the field shows it. */
  readonly value: string;
  /** Saves a committed value; resolves to the refusal's message, or to undefined once saved. */
  readonly save: (value: string) => Promise<string | undefined>;
}

function options<T extends string>(labels: { readonly [K in T]: string }): SelectOption[] {
  return Object.entries<string>(labels).map(([value, label]) => ({ value, label }));
}

const THEME_OPTIONS: readonly SelectOption[] = THEME_NAMES.map((name) => ({
  value: name,
  label: name,
}));

/** The project theme's "none" clears the override, so the user's theme applies. */
export const NO_THEME: SelectOption = { value: "", label: "None" };

const ICON_OPTIONS = options<IconSet>({ unicode: "Unicode", "nerd-font": "Nerd Font" });
const LOG_LEVEL_OPTIONS = options<LogLevel>({
  error: "error",
  warn: "warn",
  info: "info",
  debug: "debug",
});
const EDITING_KEY_OPTIONS = options<EditingKeys>({
  platform: "Automatic",
  mac: "mac",
  pc: "pc",
});
const STARTUP_PAGE_OPTIONS = options<StartupPage>({ board: "Board", docs: "Docs" });

/**
 * The user settings the screen offers. `agentIntegration` is left out, and the key bindings are
 * listed apart. The editing keys are read once at start.
 */
export function userFields(user: UserSettings, actions: AppActions): SettingField[] {
  const select = (key: keyof UserSettings, label: string, choices: readonly SelectOption[]) => ({
    field: { kind: "select", key: `user.${key}`, label, options: choices } as const,
    value: String(user[key]),
    save: (value: string) => actions.setUserSetting(key, value),
  });
  return [
    select("theme", "Theme", THEME_OPTIONS),
    select("icons", "Icons", ICON_OPTIONS),
    {
      field: { kind: "text", key: "user.name", label: "Your name", placeholder: "unset" },
      value: user.name ?? "",
      save: (value) => actions.setUserSetting("name", value === "" ? undefined : value),
    },
    select("logLevel", "Log level", LOG_LEVEL_OPTIONS),
    select("editingKeys", "Editing keys, from the next start", EDITING_KEY_OPTIONS),
  ];
}

function settingOf(project: ProjectState, key: string): string | undefined {
  const value = project.settings.find((entry) => entry.key === key)?.value;
  return typeof value === "string" ? value : undefined;
}

export function projectFields(project: ProjectState, actions: AppActions): SettingField[] {
  const startupPage = settingOf(project, "startupPage") ?? DEFAULT_STARTUP_PAGE;
  return [
    {
      field: { kind: "text", key: "project.name", label: "Name" },
      value: project.name,
      save: (value) => actions.setProjectSetting({ key: "name", value }),
    },
    {
      field: {
        kind: "select",
        key: "project.startupPage",
        label: "Startup page",
        options: STARTUP_PAGE_OPTIONS,
      },
      value: startupPage,
      save: (value) =>
        actions.setProjectSetting({
          key: "startupPage",
          value: isStartupPage(value) ? value : undefined,
        }),
    },
    {
      field: {
        kind: "select",
        key: "project.theme",
        label: "Theme",
        options: [NO_THEME, ...THEME_OPTIONS],
      },
      value: settingOf(project, "theme") ?? NO_THEME.value,
      save: (value) =>
        actions.setProjectSetting({ key: "theme", value: value === "" ? undefined : value }),
    },
    {
      field: {
        kind: "select",
        key: "project.startingStatus",
        label: "New tickets start in",
        options: project.statuses.map((status) => ({ value: status.name, label: status.name })),
      },
      value: project.statuses.find((status) => status.isStarting)?.name ?? "",
      save: (value) => actions.setStartingStatus(value),
    },
  ];
}

export interface BindingRow {
  readonly id: string;
  readonly title: string;
  /** As the footer and help show them. */
  readonly keys: readonly string[];
}

/** Every command with its current keys, shown by `format`, by id. */
export function bindingRows(
  registry: CommandRegistry,
  format: (keys: readonly string[]) => readonly string[],
): BindingRow[] {
  return registry.commands
    .map((spec) => ({ id: spec.id, title: spec.title, keys: format(registry.keysOf(spec.id)) }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
