import type { CliRenderer } from "@opentui/core";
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
    run: (context) => context.app()?.actions.showPage("tickets"),
  },
  {
    id: "page.docs",
    title: "Docs",
    layer: "global",
    keys: [],
    run: (context) => context.app()?.actions.showPage("docs"),
  },
];
