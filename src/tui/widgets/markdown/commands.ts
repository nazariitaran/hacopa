import type { CliRenderer } from "@opentui/core";
import {
  type CommandContext,
  type CommandSpec,
  FOOTER_MOVE,
  type FooterSpec,
  type LayerId,
} from "../../commands/registry.ts";
import type { Step } from "../commands.ts";
import { type Controls, createControls } from "../controls.ts";

/** The reader's keys, active while it has focus; its row keys are `field:rows`. */
export const READER_LAYER = "field:reader" satisfies LayerId;
/** Active while the reader is in keyboard select mode, taking arrows and `escape`. */
export const READER_SELECT_LAYER = "field:reader-select" satisfies LayerId;

export type CaretDirection = "up" | "down" | "left" | "right";

/** What the reader's commands do to the focused reader. */
export interface ReaderControl {
  /** Moves to the next (1) or previous (-1) stop on screen; false past the last, and none has focus. */
  walk(step: Step): boolean;
  canWalk(step: Step): boolean;
  /** Runs the focused stop's action of that name; false when it has none or it did nothing. */
  act(action: string): boolean;
  canAct(action: string): boolean;
  /** Whether the focused stop's actions of those names are one action, as a task's `act` and `toggle`. */
  sameAction(one: string, other: string): boolean;
  /** Enters keyboard select mode on the first visible text; false when unavailable. */
  canSelect(): boolean;
  enterSelect(): boolean;
  /** Comments on the keyboard selection, bare caret word, or mouse selection. */
  canComment(renderer: CliRenderer): boolean;
  comment(renderer: CliRenderer): boolean;
  /** Moves the keyboard caret (extending the selection when `extend` is true). */
  inSelectMode(): boolean;
  moveCaret(direction: CaretDirection, extend: boolean): boolean;
  exitSelect(): boolean;
}

export const READERS: Controls<ReaderControl> = createControls();

export function readerOf(context: CommandContext): ReaderControl | undefined {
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

function caretCommand(
  id: string,
  title: string,
  key: string,
  direction: CaretDirection,
  extend: boolean,
): CommandSpec {
  return {
    id,
    title,
    layer: READER_SELECT_LAYER,
    keys: [key],
    footer: extend ? { place: "move", group: "select", title: "Extend" } : FOOTER_MOVE,
    available: (context) => readerOf(context)?.inSelectMode() === true,
    run(context) {
      const reader = readerOf(context);
      if (reader === undefined || !reader.moveCaret(direction, extend)) return false;
    },
  };
}

export const READER_COMMANDS: readonly CommandSpec[] = [
  walkCommand("reader.next-stop", "Next stop", ["tab"], 1, { title: "Next", order: 1 }),
  walkCommand("reader.previous-stop", "Previous stop", ["shift+tab"], -1, {
    title: "Previous",
    order: 1,
  }),
  stopCommand("reader.act", "Open or toggle", ["return"], "act", {
    title: (context) =>
      readerOf(context)?.sameAction("act", "toggle") === true ? "Toggle" : "Open",
    order: 2,
  }),
  {
    id: "reader.select",
    title: "Select text",
    layer: READER_LAYER,
    keys: ["v"],
    footer: { title: "Select", order: 6 },
    available: (context) => readerOf(context)?.canSelect() === true,
    run(context) {
      const reader = readerOf(context);
      if (reader === undefined || !reader.enterSelect()) return false;
    },
  },
  {
    id: "reader.comment",
    title: "Comment",
    layer: READER_LAYER,
    keys: ["c"],
    footer: { title: "Comment", order: 7 },
    available: (context) => readerOf(context)?.canComment(context.renderer) === true,
    run(context) {
      const reader = readerOf(context);
      if (reader === undefined || !reader.comment(context.renderer)) return false;
    },
  },
  caretCommand("reader.caret-up", "Caret up", "up", "up", false),
  caretCommand("reader.caret-down", "Caret down", "down", "down", false),
  caretCommand("reader.caret-left", "Caret left", "left", "left", false),
  caretCommand("reader.caret-right", "Caret right", "right", "right", false),
  caretCommand("reader.select-up", "Extend selection up", "shift+up", "up", true),
  caretCommand("reader.select-down", "Extend selection down", "shift+down", "down", true),
  caretCommand("reader.select-left", "Extend selection left", "shift+left", "left", true),
  caretCommand("reader.select-right", "Extend selection right", "shift+right", "right", true),
  {
    id: "reader.select-exit",
    title: "Exit select mode",
    layer: READER_SELECT_LAYER,
    keys: ["escape"],
    footer: { title: "Done", order: 8 },
    available: (context) => readerOf(context)?.inSelectMode() === true,
    run(context) {
      const reader = readerOf(context);
      if (reader === undefined || !reader.exitSelect()) return false;
    },
  },
];
