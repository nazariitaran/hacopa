import {
  type CommandContext,
  type CommandSpec,
  FOOTER_MOVE,
  type LayerId,
} from "../commands/registry.ts";
import { SELECT_LISTS, type Step } from "../widgets/commands.ts";
import { type Controls, createControls } from "../widgets/controls.ts";

export const SETTINGS_LAYER = "page:settings" satisfies LayerId;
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
  /** Moves focus to the part above or below, stopping at the ends; false when there is none. */
  stepPart(step: Step): boolean;
  canStepPart(step: Step): boolean;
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
    // `left` comes here only when the focused part had no use for it.
    keys: ["escape", "left"],
    footer: { title: "Back" },
    // An open select's list keeps both keys.
    available: (context) =>
      has((page) => page.inSection())(context) &&
      SELECT_LISTS.nearest(context.renderer) === undefined,
    run: onPage((page) => page.leave()),
  },
  {
    id: "settings.part-up",
    title: "Previous part",
    layer: SETTINGS_LAYER,
    // `up` and `down` come here only when the focused part had no use for them.
    keys: ["up"],
    footer: FOOTER_MOVE,
    available: has((page) => page.canStepPart(-1)),
    run: onPage((page) => page.stepPart(-1)),
  },
  {
    id: "settings.part-down",
    title: "Next part",
    layer: SETTINGS_LAYER,
    keys: ["down"],
    footer: FOOTER_MOVE,
    available: has((page) => page.canStepPart(1)),
    run: onPage((page) => page.stepPart(1)),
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
