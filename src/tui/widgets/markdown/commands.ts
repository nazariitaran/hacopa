import type { CommandContext, CommandSpec, FooterSpec, LayerId } from "../../commands/registry.ts";
import type { Step } from "../commands.ts";
import { type Controls, createControls } from "../controls.ts";

/** The reader's keys, active while it has focus; its row keys are `field:rows`. */
export const READER_LAYER = "field:reader" satisfies LayerId;

/** What the reader's commands do to the focused reader. */
export interface ReaderControl {
  /** Moves to the next (1) or previous (-1) stop on screen; false past the last, and none has focus. */
  walk(step: Step): boolean;
  canWalk(step: Step): boolean;
  /** Runs the focused stop's action of that name; false when it has none or it did nothing. */
  act(action: string): boolean;
  canAct(action: string): boolean;
}

export const READERS: Controls<ReaderControl> = createControls();

function readerOf(context: CommandContext): ReaderControl | undefined {
  return READERS.nearest(context.renderer);
}

function walkCommand(
  id: string,
  title: string,
  keys: readonly string[],
  step: Step,
  footer: FooterSpec,
): CommandSpec {
  return {
    id,
    title,
    layer: READER_LAYER,
    keys,
    footer,
    available: (context) => readerOf(context)?.canWalk(step) === true,
    run(context) {
      const reader = readerOf(context);
      if (reader === undefined || !reader.walk(step)) return false;
    },
  };
}

/**
 * A command that runs the focused stop's action `action`: a stop takes a key by having an action of
 * that name. A block that needs a key of its own adds a command made here to `APP_COMMANDS`.
 */
export function stopCommand(
  id: string,
  title: string,
  keys: readonly string[],
  action: string,
  footer?: FooterSpec,
): CommandSpec {
  return {
    id,
    title,
    layer: READER_LAYER,
    keys,
    ...(footer === undefined ? {} : { footer }),
    available: (context) => readerOf(context)?.canAct(action) === true,
    run(context) {
      const reader = readerOf(context);
      if (reader === undefined || !reader.act(action)) return false;
    },
  };
}

export const READER_COMMANDS: readonly CommandSpec[] = [
  walkCommand("reader.next-stop", "Next stop", ["tab"], 1, { title: "Next", order: 1 }),
  walkCommand("reader.previous-stop", "Previous stop", ["shift+tab"], -1, "hide"),
  stopCommand("reader.act", "Act on the stop", ["return"], "act", { title: "Act", order: 2 }),
];
