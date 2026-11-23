import type { CliRenderer } from "@opentui/core";
import { copySelection, cutSelection, pasteIntoField } from "../editing/clipboard-keys.ts";
import { SETTINGS_COMMANDS } from "../settings/commands.ts";
import { STATUS_COMMANDS } from "../settings/status-commands.ts";
import { START_COMMANDS } from "../start/commands.ts";
import type { ScreenKind } from "../state/app-state.ts";
import { WIDGET_COMMANDS } from "../widgets/commands.ts";
import type { CommandSpec } from "./registry.ts";

/**
 * Writes every cell again. A terminal can clear the screen behind the app (Terminal.app's `cmd+k`),
 * and the next frame writes only what changed; a resize to another size and back redraws it all and
 * stays on the alternate screen.
 */
export function repaintAll(renderer: CliRenderer): void {
  const { width, height } = renderer;
  if (width === 0 || height === 0) return;
  renderer.resize(width, height === 1 ? height + 1 : height - 1);
  renderer.resize(width, height);
}

/** Opens a page of the open project; with none open, as on the start page, there is no page to show. */
function showPage(kind: ScreenKind): CommandSpec["run"] {
  return (context) => {
    const app = context.app();
    if (app === undefined || app.getState().project === null) return false;
    app.actions.showPage(kind);
  };
}

/** Every command of the app; a later one adds its entry here. */
export const APP_COMMANDS: readonly CommandSpec[] = [
  {
    id: "app.quit",
    title: "Quit",
    layer: "global",
    keys: ["q", "ctrl+c"],
    run: (context) => context.quit(),
  },
  {
    id: "app.refresh",
    title: "Refresh",
    layer: "global",
    keys: ["mod+r"],
    run(context) {
      repaintAll(context.renderer);
      void context.app()?.actions.refresh();
    },
  },
  {
    id: "screen.back",
    title: "Back",
    layer: "stack",
    keys: ["escape"],
    run(context) {
      const app = context.app();
      if (app !== undefined && app.getState().screens.length > 1) app.actions.popScreen();
    },
  },
  {
    id: "page.tickets",
    title: "Tickets",
    layer: "global",
    keys: [],
    run: showPage("tickets"),
  },
  {
    id: "page.docs",
    title: "Docs",
    layer: "global",
    keys: [],
    run: showPage("docs"),
  },
  // With a selection on the screen, ctrl+c copies it instead of quitting.
  {
    id: "selection.copy",
    title: "Copy",
    layer: "page:selection",
    keys: ["mod+c"],
    run: copySelection,
  },
  { id: "field.copy", title: "Copy", layer: "field:text", keys: ["mod+c"], run: copySelection },
  { id: "field.cut", title: "Cut", layer: "field:text", keys: ["mod+x"], run: cutSelection },
  { id: "field.paste", title: "Paste", layer: "field:text", keys: ["mod+v"], run: pasteIntoField },
  ...WIDGET_COMMANDS,
  ...START_COMMANDS,
  ...SETTINGS_COMMANDS,
  ...STATUS_COMMANDS,
];
