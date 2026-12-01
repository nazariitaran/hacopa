import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";
import type { AppStore } from "../state/app-state.ts";
import type { Step } from "../widgets/commands.ts";
import { type Controls, createControls } from "../widgets/controls.ts";
import { openTicketForm } from "./form-commands.ts";
import { WIDE_TICKET_COLUMNS } from "./layout.ts";
import { changeStatus, deleteWithConfirm, onTicket } from "./ticket-actions.ts";

export const TICKET_LAYER = "page:ticket" satisfies LayerId;

/** What the detail's own commands do, tied to its box. */
export interface TicketDetailControl {
  /** Whether focus has another part to move to besides the description. */
  hasNextPart(): boolean;
  /**
   * Moves focus across the focusable sections (description, dependencies, comments); focus that
   * `tab` (1) or `shift+tab` (-1) brings to the description lands on its first or last stop on
   * screen. With `wrap` false, as for the arrows, it stops at the ends and returns false there.
   */
  nextPart(step: Step, wrap?: boolean): boolean;
  /** The dependency under the list's cursor while the list has focus, when the state holds it. */
  dependencyToOpen(): number | undefined;
  /** Opens a ticket's detail on top. */
  open(id: number): void;
  /** Opens the inline comment composer (or focuses it when already open). */
  openCommentComposer(): void;
  /** Whether the inline comment composer is currently open. */
  isComposing(): boolean;
  /** Cancels the open inline comment composer. */
  cancelCommentComposer(): void;
}

export const TICKET_DETAILS: Controls<TicketDetailControl> = createControls();

/** The ticket the screen on top shows, when it is a ticket's detail. */
export function detailTicket(app: AppStore): number | undefined {
  const top = app.getState().screens.at(-1);
  return top?.kind === "ticket" ? top.ticketId : undefined;
}

function detailOf(context: CommandContext): TicketDetailControl | undefined {
  return TICKET_DETAILS.nearest(context.renderer);
}

function partArrow(id: string, title: string, key: string, step: Step): CommandSpec {
  return {
    id,
    title,
    layer: TICKET_LAYER,
    keys: [key],
    footer: "hide",
    available: (context) => detailOf(context)?.hasNextPart() === true,
    run(context) {
      const detail = detailOf(context);
      if (detail === undefined || !detail.nextPart(step, false)) return false;
    },
  };
}

export const TICKET_DETAIL_COMMANDS: readonly CommandSpec[] = [
  {
    id: "ticket.next-part",
    title: "Next part",
    layer: TICKET_LAYER,
    // Without this hint nothing on a narrow screen says how to reach the links and the comments.
    footer: { title: "Next", essential: true },
    keys: ["tab", "shift+tab"],
    available: (context) => detailOf(context)?.hasNextPart() === true,
    run(context, key) {
      const detail = detailOf(context);
      if (detail === undefined || !detail.hasNextPart()) return false;
      detail.nextPart(key?.shift === true ? -1 : 1);
    },
  },
  // The arrows come here only when the focused part had no use for them, as at its first or last row.
  partArrow("ticket.part-up", "Previous part", "up", -1),
  partArrow("ticket.part-down", "Next part", "down", 1),
  {
    id: "ticket.open-dependency",
    title: "Open dependency",
    layer: TICKET_LAYER,
    keys: ["return"],
    available: (context) => detailOf(context)?.dependencyToOpen() !== undefined,
    run(context) {
      const detail = detailOf(context);
      const id = detail?.dependencyToOpen();
      if (detail === undefined || id === undefined) return false;
      detail.open(id);
    },
  },
  {
    id: "ticket.edit",
    title: "Edit",
    layer: TICKET_LAYER,
    keys: ["e"],
    footer: { title: "Edit" },
    run(context) {
      const app = context.app();
      const id = app === undefined ? undefined : detailTicket(app);
      if (app === undefined || id === undefined) return false;
      openTicketForm(app, id);
    },
  },
  {
    id: "ticket.change-status",
    title: "Change status",
    layer: TICKET_LAYER,
    keys: ["s"],
    footer: { title: "Status" },
    ...onTicket(detailTicket, changeStatus),
  },
  {
    id: "ticket.delete",
    title: "Delete",
    layer: TICKET_LAYER,
    // The delete key of a Mac keyboard sends backspace.
    keys: ["delete", "backspace"],
    // A narrow footer has no room for it; help and the palette still list it.
    footer: {
      title: "Delete",
      when: (context) => context.renderer.width >= WIDE_TICKET_COLUMNS,
    },
    ...onTicket(detailTicket, deleteWithConfirm),
  },
];
