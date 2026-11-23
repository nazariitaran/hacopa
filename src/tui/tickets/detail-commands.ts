import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";
import type { AppStore } from "../state/app-state.ts";
import { type Controls, createControls } from "../widgets/controls.ts";

export const TICKET_LAYER = "page:ticket" satisfies LayerId;

/** What the detail's own commands do, tied to its box. */
export interface TicketDetailControl {
  /** Moves focus between the description and the dependencies; false with no dependencies. */
  nextPart(): boolean;
  /** Opens the dependency under the cursor; false unless the list has focus and it is a ticket. */
  openDependency(): boolean;
}

export const TICKET_DETAILS: Controls<TicketDetailControl> = createControls();

/** The ticket the screen on top shows, when it is a ticket's detail. */
export function detailTicket(app: AppStore): number | undefined {
  const top = app.getState().screens.at(-1);
  return top?.kind === "ticket" ? top.ticketId : undefined;
}

function onDetail(run: (control: TicketDetailControl) => boolean) {
  return (context: CommandContext): boolean => {
    const detail = TICKET_DETAILS.nearest(context.renderer);
    return detail === undefined ? false : run(detail);
  };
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
    run: onDetail((detail) => detail.nextPart()),
  },
  {
    id: "ticket.open-dependency",
    title: "Open dependency",
    layer: TICKET_LAYER,
    keys: ["return"],
    run: onDetail((detail) => detail.openDependency()),
  },
  { id: "ticket.edit", title: "Edit", layer: TICKET_LAYER, keys: ["e"], run: notYet("editing") },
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
    keys: ["delete"],
    run: notYet("deleting"),
  },
];
