import { type AvailableCommand, availableCommands } from "../commands/available.ts";
import type { RunContext } from "../commands/registry.ts";
import type { AppStore } from "../state/app-state.ts";
import { BOARD_LAYER } from "../tickets/board-commands.ts";
import { ROWS_LAYER, SELECT_LIST_LAYER, TREE_LAYER } from "../widgets/commands.ts";

/** The command that opens the palette, which the palette never lists. */
export const PALETTE_OPEN = "palette.open";

/**
 * Layers help lists and the palette leaves out: a list's and the board's cursor moves and a tree's
 * open and close do from there what one key press does, and an open select's list closes as the
 * palette takes focus, so its choose and close could never run.
 */
const NOT_IN_PALETTE: ReadonlySet<string> = new Set([
  ROWS_LAYER,
  TREE_LAYER,
  BOARD_LAYER,
  SELECT_LIST_LAYER,
]);

/**
 * The commands each palette and help screen lists, by screen id. The app state holds only data, so
 * they are held here, beside it.
 */
const lists = new WeakMap<AppStore, Map<number, readonly AvailableCommand[]>>();

function heldFor(app: AppStore): Map<number, readonly AvailableCommand[]> {
  let held = lists.get(app);
  if (held === undefined) {
    held = new Map();
    lists.set(app, held);
  }
  return held;
}

/** The commands a palette or help screen lists, read when it opened. */
export function commandListOf(app: AppStore, id: number): readonly AvailableCommand[] | undefined {
  return lists.get(app)?.get(id);
}

/**
 * Pushes the screen with the commands that can run as it opens: once it is on top, the layers
 * under it are no longer active.
 */
function open(app: AppStore, kind: "palette" | "help", commands: readonly AvailableCommand[]) {
  const held = heldFor(app);
  const onStack = new Set(app.getState().screens.map((screen) => screen.id));
  for (const id of held.keys()) if (!onStack.has(id)) held.delete(id);
  const { id } = app.actions.pushScreen(kind);
  held.set(id, commands);
}

/** `palette.open`: the command palette over the screen on top. */
export function openPalette(context: RunContext): boolean {
  const app = context.app();
  if (app === undefined) return false;
  const commands = availableCommands(context).filter(
    ({ spec }) => spec.id !== PALETTE_OPEN && !NOT_IN_PALETTE.has(spec.layer),
  );
  open(app, "palette", commands);
  return true;
}

/** `help.open`: help over the screen on top, or, when help is on top, closes it. */
export function toggleHelp(context: RunContext): boolean {
  const app = context.app();
  if (app === undefined) return false;
  if (app.getState().screens.at(-1)?.kind === "help") app.actions.popScreen();
  else open(app, "help", availableCommands(context));
  return true;
}
