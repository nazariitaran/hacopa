import {
  type CommandContext,
  type CommandSpec,
  FOOTER_MOVE,
  type LayerId,
} from "../commands/registry.ts";
import { FORMS, type Step } from "../widgets/commands.ts";
import { type Controls, createControls } from "../widgets/controls.ts";

export const SETTINGS_LAYER = "page:settings" satisfies LayerId;
/** Active while focus is in a section's form, below the focused field's own keys. */
export const SETTINGS_FORM_LAYER = "field:settings-form" satisfies LayerId;
/** Active while focus is in the key table, below the table's own row keys. */
export const SETTINGS_KEYS_LAYER = "field:settings-keys" satisfies LayerId;
/** Active while focus is in the key table's filter field, over the field's own keys. */
export const SETTINGS_FILTER_LAYER = "field:settings-filter" satisfies LayerId;

/** The settings page's own actions, tied to its box; false when there was nothing to do. */
export interface SettingsControl {
  move(step: Step): boolean;
  /** From the sidebar into the section on show. */
  enter(): boolean;
  /** From the section back to the sidebar. */
  leave(): boolean;
  inSection(): boolean;
  /** Moves focus between a form's fields by `step`, stopping at its ends. */
  stepField(step: Step, move: (step: Step) => void): boolean;
  /** Whether the form on show has more than one field to move between. */
  hasFields(): boolean;
  focusFilter(): boolean;
  leaveFilter(): boolean;
  clearFilter(): boolean;
  hasFilter(): boolean;
  /** Moves the key table's cursor while the filter field has focus. */
  moveKeys(step: Step): boolean;
  /** Whether the filter leaves any command in the key table. */
  hasKeyRows(): boolean;
}

export const SETTINGS_PAGES: Controls<SettingsControl> = createControls();

/** Opens the settings page over the one on show, unless it is on top already. */
function openSettings(context: CommandContext): boolean {
  const app = context.app();
  if (app === undefined || app.getState().screens.at(-1)?.kind === "settings") return false;
  app.actions.pushScreen("settings");
  return true;
}

function onPage(run: (page: SettingsControl, context: CommandContext) => boolean) {
  return (context: CommandContext): boolean | undefined => {
    const page = SETTINGS_PAGES.nearest(context.renderer);
    if (page === undefined) return false;
    return run(page, context) === false ? false : undefined;
  };
}

function has(check: (page: SettingsControl) => boolean) {
  return (context: CommandContext): boolean => {
    const page = SETTINGS_PAGES.nearest(context.renderer);
    return page !== undefined && check(page);
  };
}

function stepField(step: Step) {
  return onPage((page, context) => {
    const form = FORMS.nearest(context.renderer);
    return form !== undefined && page.stepField(step, (by) => form.move(by));
  });
}

export const SETTINGS_COMMANDS: readonly CommandSpec[] = [
  {
    id: "app.settings",
    title: "Settings",
    layer: "global",
    keys: [","],
    footer: { order: 5 },
    run: openSettings,
  },
  {
    id: "settings.next",
    title: "Next part",
    layer: SETTINGS_LAYER,
    footer: { title: "Next" },
    keys: ["tab"],
    run: onPage((page) => page.move(1)),
  },
  {
    id: "settings.previous",
    title: "Previous part",
    layer: SETTINGS_LAYER,
    footer: { title: "Previous" },
    keys: ["shift+tab"],
    run: onPage((page) => page.move(-1)),
  },
  {
    id: "settings.open",
    title: "Open section",
    layer: SETTINGS_LAYER,
    keys: ["right", "return"],
    footer: { title: "Open" },
    available: has((page) => !page.inSection()),
    run: onPage((page) => page.enter()),
  },
  {
    id: "settings.sections",
    title: "Back to the sections",
    layer: SETTINGS_LAYER,
    keys: ["escape"],
    footer: { title: "Back" },
    available: has((page) => page.inSection()),
    run: onPage((page) => page.leave()),
  },
  {
    id: "settings.field-up",
    title: "Previous field",
    layer: SETTINGS_FORM_LAYER,
    keys: ["up"],
    footer: FOOTER_MOVE,
    available: has((page) => page.hasFields()),
    run: stepField(-1),
  },
  {
    id: "settings.field-down",
    title: "Next field",
    layer: SETTINGS_FORM_LAYER,
    keys: ["down"],
    footer: FOOTER_MOVE,
    available: has((page) => page.hasFields()),
    run: stepField(1),
  },
  {
    id: "settings.filter",
    title: "Filter key bindings",
    layer: SETTINGS_KEYS_LAYER,
    keys: ["/"],
    footer: { title: "Filter" },
    run: onPage((page) => page.focusFilter()),
  },
  {
    id: "settings.clear-filter",
    title: "Clear filter",
    layer: SETTINGS_KEYS_LAYER,
    keys: ["escape"],
    available: has((page) => page.hasFilter()),
    run: onPage((page) => page.clearFilter()),
  },
  {
    id: "settings.leave-filter",
    title: "Leave filter",
    layer: SETTINGS_FILTER_LAYER,
    keys: ["escape"],
    run: onPage((page) => page.leaveFilter()),
  },
  {
    id: "settings.filter-up",
    title: "Previous command",
    layer: SETTINGS_FILTER_LAYER,
    keys: ["up"],
    footer: FOOTER_MOVE,
    available: has((page) => page.hasKeyRows()),
    run: onPage((page) => page.moveKeys(-1)),
  },
  {
    id: "settings.filter-down",
    title: "Next command",
    layer: SETTINGS_FILTER_LAYER,
    keys: ["down"],
    footer: FOOTER_MOVE,
    available: has((page) => page.hasKeyRows()),
    run: onPage((page) => page.moveKeys(1)),
  },
  // Every layer but a field's is off while the filter field has focus, so it walks on by itself.
  {
    id: "settings.filter-next",
    title: "Next part",
    layer: SETTINGS_FILTER_LAYER,
    keys: ["tab"],
    footer: { title: "Next" },
    run: onPage((page) => page.move(1)),
  },
  {
    id: "settings.filter-previous",
    title: "Previous part",
    layer: SETTINGS_FILTER_LAYER,
    keys: ["shift+tab"],
    footer: { title: "Previous" },
    run: onPage((page) => page.move(-1)),
  },
];
