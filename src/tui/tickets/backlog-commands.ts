import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";
import type { TicketMove } from "../state/ticket-moves.ts";
import { type Controls, createControls } from "../widgets/controls.ts";

/** Active while focus is in the backlog view, below its list's own row keys. */
export const BACKLOG_LAYER = "field:backlog" satisfies LayerId;

/** What the backlog view's commands do to the ticket under its cursor; false when they do nothing. */
export interface BacklogControl {
  /** Whether a ticket is under the cursor to move: one is, and the list is in rank order. */
  canMove(): boolean;
  move(move: TicketMove): boolean;
}

export const BACKLOG_VIEWS: Controls<BacklogControl> = createControls();

function moveBy(move: TicketMove) {
  return (context: CommandContext): boolean | undefined => {
    const view = BACKLOG_VIEWS.nearest(context.renderer);
    if (view === undefined) return false;
    return view.move(move) ? undefined : false;
  };
}

function canMove(context: CommandContext): boolean {
  return BACKLOG_VIEWS.nearest(context.renderer)?.canMove() === true;
}

export const BACKLOG_COMMANDS: readonly CommandSpec[] = [
  {
    id: "backlog.move-up",
    title: "Move ticket up",
    layer: BACKLOG_LAYER,
    keys: ["shift+up"],
    footer: { group: "reorder", title: "Reorder" },
    available: canMove,
    run: moveBy("up"),
  },
  {
    id: "backlog.move-down",
    title: "Move ticket down",
    layer: BACKLOG_LAYER,
    keys: ["shift+down"],
    footer: { group: "reorder", title: "Reorder" },
    available: canMove,
    run: moveBy("down"),
  },
  {
    id: "backlog.move-top",
    title: "Move ticket to the top",
    layer: BACKLOG_LAYER,
    keys: ["shift+home"],
    footer: "hide",
    available: canMove,
    run: moveBy("top"),
  },
  {
    id: "backlog.move-bottom",
    title: "Move ticket to the bottom",
    layer: BACKLOG_LAYER,
    keys: ["shift+end"],
    footer: "hide",
    available: canMove,
    run: moveBy("bottom"),
  },
];
