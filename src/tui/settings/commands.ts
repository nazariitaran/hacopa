import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";
import type { Step } from "../widgets/commands.ts";
import { type Controls, createControls } from "../widgets/controls.ts";

export const SETTINGS_LAYER = "page:settings" satisfies LayerId;

/** The settings page's own actions, tied to its box. */
export const SETTINGS_PAGES: Controls<{ move(step: Step): void }> = createControls();

/** Opens the settings page over the one on show, unless it is on top already. */
function openSettings(context: CommandContext): boolean {
  const app = context.app();
  if (app === undefined || app.getState().screens.at(-1)?.kind === "settings") return false;
  app.actions.pushScreen("settings");
  return true;
}

function movePart(step: Step) {
  return (context: CommandContext): boolean => {
    const page = SETTINGS_PAGES.nearest(context.renderer);
    if (page === undefined) return false;
    page.move(step);
    return true;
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
    run: movePart(1),
  },
  {
    id: "settings.previous",
    title: "Previous part",
    layer: SETTINGS_LAYER,
    footer: { title: "Previous" },
    keys: ["shift+tab"],
    run: movePart(-1),
  },
];
