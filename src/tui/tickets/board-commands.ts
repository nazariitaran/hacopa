import {
  type CommandContext,
  type CommandSpec,
  FOOTER_MOVE,
  type LayerId,
} from "../commands/registry.ts";
import type { RowMove } from "../widgets/commands.ts";
import { type Controls, createControls } from "../widgets/controls.ts";

/** The board's keys, active while the board has focus. */
export const BOARD_LAYER = "field:board" satisfies LayerId;

/** What the board's commands do; each returns false when there was nothing to do. */
export interface BoardControl {
  /** Moves the cursor within its column. */
  move(to: RowMove): boolean;
  /** Moves the cursor to the next column on the right (1) or the left (-1). */
  side(step: 1 | -1): boolean;
}

export const BOARDS: Controls<BoardControl> = createControls();

function onBoard(act: (board: BoardControl) => boolean) {
  return (context: CommandContext): boolean | undefined => {
    const board = BOARDS.nearest(context.renderer);
    return board !== undefined && act(board) ? undefined : false;
  };
}

function command(id: string, title: string, key: string, act: (board: BoardControl) => boolean) {
  // The arrows share the footer's move hint; a page, the first and the last card show none.
  const arrow = ["up", "down", "left", "right"].includes(key);
  return {
    id,
    title,
    layer: BOARD_LAYER,
    keys: [key],
    footer: arrow ? FOOTER_MOVE : "hide",
    run: onBoard(act),
  } satisfies CommandSpec;
}

export const BOARD_COMMANDS: readonly CommandSpec[] = [
  command("board.up", "Card up", "up", (board) => board.move("up")),
  command("board.down", "Card down", "down", (board) => board.move("down")),
  command("board.left", "Column left", "left", (board) => board.side(-1)),
  command("board.right", "Column right", "right", (board) => board.side(1)),
  command("board.page-up", "Page up", "pageup", (board) => board.move("page-up")),
  command("board.page-down", "Page down", "pagedown", (board) => board.move("page-down")),
  command("board.first", "First card", "home", (board) => board.move("first")),
  command("board.last", "Last card", "end", (board) => board.move("last")),
];
