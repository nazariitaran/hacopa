import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";
import type { AppStore } from "../state/app-state.ts";
import { type Controls, createControls } from "../widgets/controls.ts";
import { openTicketForm } from "./form-commands.ts";

export const TICKET_LAYER = "page:ticket" satisfies LayerId;

/** What the detail's own commands do, tied to its box. */
export interface TicketDetailControl {
  /** Whether the ticket has dependencies, so focus has a part to move to. */
  hasDependencies(): boolean;
  /** Moves focus between the description and the dependencies. */
  nextPart(): void;
  /** The dependency under the list's cursor while the list has focus, when the state holds it. */
  dependencyToOpen(): number | undefined;
  /** Opens a ticket's detail on top. */
  open(id: number): void;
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

/** A command whose work comes later: it says so for the ticket on show. */
function notYet(what: string) {
  return (context: CommandContext): boolean => {
    const app = context.app();
    const id = app === undefined ? undefined : detailTicket(app);
    if (app === undefined || id === undefined) return false;
    app.actions.showNotice(`${what} ticket ${id} is not available yet`);
    return true;
  };
}

export const TICKET_DETAIL_COMMANDS: readonly CommandSpec[] = [
  {
    id: "ticket.next-part",
    title: "Next part",
    layer: TICKET_LAYER,
    keys: ["tab"],
    available: (context) => detailOf(context)?.hasDependencies() === true,
    run(context) {
      const detail = detailOf(context);
      if (detail === undefined || !detail.hasDependencies()) return false;
      detail.nextPart();
    },
  },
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
    run: notYet("changing the status of"),
  },
  {
    id: "ticket.delete",
    title: "Delete",
    layer: TICKET_LAYER,
    // The delete key of a Mac keyboard sends backspace.
    keys: ["delete", "backspace"],
    run: notYet("deleting"),
  },
];
