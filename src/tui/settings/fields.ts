import { HacopaError } from "../../core/errors.ts";
import type { IconSet } from "../../core/icons.ts";
import { DEFAULT_STARTUP_PAGE, isStartupPage, type StartupPage } from "../../core/project.ts";
import {
  type EditingKeys,
  projectSettingFromText,
  RESET,
  type UserSettings,
} from "../../core/settings.ts";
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
  /** What the setting does, under the field. */
  readonly hint: string;
  /** Saves a committed value; resolves to the refusal's message, or to undefined once saved. */
  readonly save: (value: string) => Promise<string | undefined>;
}

/** A part of the settings, one entry of the sidebar. */
export type SectionKey = "general" | "statuses" | "appearance" | "profile" | "keys";

export interface Section {
  readonly key: SectionKey;
  readonly label: string;
  /** The keys of its form's fields; none for the statuses. */
  readonly fields?: readonly string[];
}

export const PROJECT_SECTIONS: readonly Section[] = [
  {
    key: "general",
    label: "General",
    fields: [
      "project.name",
      "project.startupPage",
      "project.theme",
      "project.startingStatus",
      "project.hideDoneAfterDays",
    ],
  },
  { key: "statuses", label: "Statuses" },
];

export const GLOBAL_SECTIONS: readonly Section[] = [
  { key: "appearance", label: "Appearance", fields: ["user.theme", "user.icons"] },
  { key: "profile", label: "Profile", fields: ["user.name"] },
  { key: "keys", label: "Keys", fields: ["user.editingKeys"] },
];

export function isProjectSection(key: SectionKey): boolean {
  return PROJECT_SECTIONS.some((section) => section.key === key);
}

function options<T extends string>(labels: { readonly [K in T]: string }): SelectOption[] {
  return Object.entries<string>(labels).map(([value, label]) => ({ value, label }));
}

const THEME_OPTIONS: readonly SelectOption[] = THEME_NAMES.map((name) => ({
  value: name,
  label: name,
}));

/** The project theme's "none" clears the override, so the global theme applies. */
export const NO_THEME: SelectOption = { value: "", label: "None" };

const ICON_OPTIONS = options<IconSet>({ unicode: "Unicode", "nerd-font": "Nerd Font" });
const EDITING_KEY_OPTIONS = options<EditingKeys>({
  platform: "Automatic",
  mac: "mac",
  pc: "pc",
});
const STARTUP_PAGE_OPTIONS = options<StartupPage>({ board: "Board", docs: "Docs" });

function settingOf(project: ProjectState, key: string): string | undefined {
  const value = project.settings.find((entry) => entry.key === key)?.value;
  return typeof value === "string" ? value : undefined;
}

/**
 * The global settings the screen offers. `agentIntegration` is left out, and the key bindings are
 * listed apart. The editing keys are read once at start.
 */
export function userFields(
  user: UserSettings,
  project: ProjectState | null,
  actions: AppActions,
): SettingField[] {
  const select = (
    key: keyof UserSettings,
    label: string,
    choices: readonly SelectOption[],
    hint: string,
  ) => ({
    field: { kind: "select", key: `user.${key}`, label, options: choices } as const,
    value: String(user[key]),
    hint,
    save: (value: string) => actions.setUserSetting(key, value),
  });
  const projectTheme = project === null ? undefined : settingOf(project, "theme");
  return [
    select(
      "theme",
      "Theme",
      THEME_OPTIONS,
      projectTheme === undefined
        ? "Colours for every project."
        : `Colours for every project. This one has its own, ${projectTheme}.`,
    ),
    select("icons", "Icons", ICON_OPTIONS, "Nerd Font needs a patched font in the terminal."),
    {
      field: { kind: "text", key: "user.name", label: "Your name", placeholder: "Not set" },
      value: user.name ?? "",
      hint: "Signs your comments. Empty leaves them unsigned.",
      save: (value) => actions.setUserSetting("name", value === "" ? undefined : value),
    },
    select(
      "editingKeys",
      "Editing keys",
      EDITING_KEY_OPTIONS,
      "Copy, paste and word keys. Applies at the next start.",
    ),
  ];
}

export function projectFields(
  project: ProjectState,
  user: UserSettings,
  actions: AppActions,
): SettingField[] {
  const startupPage = settingOf(project, "startupPage") ?? DEFAULT_STARTUP_PAGE;
  const days = project.settings.find((entry) => entry.key === "hideDoneAfterDays")?.value;
  const hideDoneDays = typeof days === "number" ? days : undefined;
  return [
    {
      field: { kind: "text", key: "project.name", label: "Name" },
      value: project.name,
      hint: "What --project names in the CLI.",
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
      hint: "The page the project opens on.",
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
      hint: `Only in this project. None uses the global theme, ${user.theme}.`,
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
      hint: "The status a new ticket gets.",
      save: (value) => actions.setStartingStatus(value),
    },
    {
      field: {
        kind: "text",
        key: "project.hideDoneAfterDays",
        label: "Hide Done after days",
        placeholder: "Never",
      },
      value: hideDoneDays === undefined ? RESET : String(hideDoneDays),
      hint: "Done tickets unchanged for longer leave the board, the table and the pickers.",
      save: async (value) => {
        let change: ReturnType<typeof projectSettingFromText>;
        try {
          change = projectSettingFromText("hideDoneAfterDays", value.trim());
        } catch (error) {
          if (error instanceof HacopaError) return error.message;
          throw error;
        }
        return actions.setProjectSetting(change);
      },
    },
  ];
}

export interface BindingRow {
  readonly id: string;
  readonly title: string;
  /** Where the command acts, as the key table groups them. */
  readonly area: string;
  /** As the footer and help show them. */
  readonly keys: readonly string[];
}

/** The key table's areas in order, each with the first parts of the command ids it holds. */
export const BINDING_AREAS: readonly (readonly [string, readonly string[]])[] = [
  ["App", ["app", "screen", "page", "help", "start", "selection"]],
  ["Tickets", ["tickets", "board", "backlog", "ticket", "ticket-table", "ticket-filter"]],
  ["Docs", ["docs", "doc", "reader", "page-thread", "diagram"]],
  ["Inbox", ["inbox"]],
  ["Milestones", ["milestones", "milestone"]],
  ["Plans", ["plans", "plan"]],
  ["Settings", ["settings", "statuses"]],
  ["Palette", ["palette"]],
  [
    "Fields",
    [
      "field",
      "rows",
      "chips",
      "tree",
      "checkbox",
      "button",
      "tabs",
      "select",
      "picker",
      "form",
      "dialog",
      "editor",
    ],
  ],
];

export const OTHER_AREA = "Other";

function areaOf(id: string): string {
  const first = id.slice(0, id.indexOf("."));
  return BINDING_AREAS.find(([, firsts]) => firsts.includes(first))?.[0] ?? OTHER_AREA;
}

/** Every command with its current keys, shown by `format`: by area, each in the registry's order. */
export function bindingRows(
  registry: CommandRegistry,
  format: (keys: readonly string[]) => readonly string[],
): BindingRow[] {
  const rows = registry.commands.map((spec) => ({
    id: spec.id,
    title: spec.title,
    area: areaOf(spec.id),
    keys: format(registry.keysOf(spec.id)),
  }));
  const order = [...BINDING_AREAS.map(([area]) => area), OTHER_AREA];
  return order.flatMap((area) => rows.filter((row) => row.area === area));
}

/** The rows whose title, id or keys hold the text, ignoring case. */
export function filterBindings(rows: readonly BindingRow[], text: string): readonly BindingRow[] {
  const wanted = text.trim().toLowerCase();
  if (wanted === "") return rows;
  return rows.filter(
    (row) =>
      row.title.toLowerCase().includes(wanted) ||
      row.id.toLowerCase().includes(wanted) ||
      row.keys.some((key) => key.toLowerCase().includes(wanted)),
  );
}
