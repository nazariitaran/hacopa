import { sameStatusName } from "../../core/entities/status.ts";
import type { TicketRecord } from "../../core/entities/ticket.ts";
import { STATUS_ICONS } from "../../core/icons.ts";
import type { CommandContext, CommandSpec } from "../commands/registry.ts";
import { choose, confirm } from "../shell/dialogs.tsx";
import type { AppStore } from "../state/app-state.ts";
import { cut, oneLine } from "../widgets/cut.ts";
import { DIALOG_WIDTH } from "../widgets/dialog.tsx";
import { TICKETS_LAYER } from "./commands.ts";
import { shownTicket } from "./shown.ts";

/** The cells of a dialog's body line: the dialog less its border and padding. */
const BODY_WIDTH = DIALOG_WIDTH - 4;
/** The most dependent tickets the delete dialog names; it counts the rest. */
export const DEPENDENTS_SHOWN = 8;

function ticketOf(app: AppStore, id: number): TicketRecord | undefined {
  return app.getState().project?.tickets.find((ticket) => ticket.id === id);
}

/** `#7 Fix the login`, on one line cut to the dialog's width. */
function ticketLine(ticket: TicketRecord): string {
  return cut(`#${ticket.id} ${oneLine(ticket.title)}`, BODY_WIDTH);
}

/**
 * Asks for the ticket's new status among the statuses in order, the current one under the cursor
 * and marked, and puts the ticket in it.
 */
export async function changeStatus(app: AppStore, id: number): Promise<void> {
  const { project, icons } = app.getState();
  const ticket = ticketOf(app, id);
  if (project === null || ticket === undefined) return;
  const current = project.statuses.find((status) => sameStatusName(status.name, ticket.status));
  const chosen = await choose(app, {
    title: "Change status",
    body: ticketLine(ticket),
    options: project.statuses.map((status) => ({
      value: status.name,
      label: `${icons[STATUS_ICONS[status.category]]} ${status.name}${status === current ? " (current)" : ""}`,
    })),
    initial: current?.name ?? "",
    confirmLabel: "Change",
  });
  if (chosen !== undefined) await app.actions.changeTicketStatus(id, chosen);
}

/**
 * What the delete dialog says: the ticket, its whole title wrapping, then how many tickets lose the
 * dependency on it and which.
 */
export function deleteQuestion(ticket: TicketRecord, tickets: readonly TicketRecord[]): string {
  const question = `Delete #${ticket.id} ${oneLine(ticket.title)}?`;
  const dependents = tickets.filter((each) => each.dependsOn.includes(ticket.id));
  if (dependents.length === 0) return question;
  const shown = dependents.slice(0, DEPENDENTS_SHOWN).map(ticketLine);
  const more = dependents.length - shown.length;
  const lose =
    dependents.length === 1
      ? "1 ticket depends on it and loses the dependency:"
      : `${dependents.length} tickets depend on it and lose the dependency:`;
  return [question, "", lose, ...shown, ...(more > 0 ? [`and ${more} more`] : [])].join("\n");
}

/** Asks to delete the ticket, naming the tickets that depend on it, and deletes it on yes. */
export async function deleteWithConfirm(app: AppStore, id: number): Promise<void> {
  const ticket = ticketOf(app, id);
  const tickets = app.getState().project?.tickets ?? [];
  if (ticket === undefined) return;
  const sure = await confirm(app, {
    title: "Delete ticket",
    body: deleteQuestion(ticket, tickets),
    confirmLabel: "Delete",
  });
  if (sure) await app.actions.deleteTicket(id);
}

/** A command on the ticket `target` names, which it hands to `act`; false when there is none. */
export function onTicket(
  target: (app: AppStore) => number | undefined,
  act: (app: AppStore, id: number) => Promise<void>,
): Pick<CommandSpec, "available" | "run"> {
  const found = (context: CommandContext) => {
    const app = context.app();
    const id = app === undefined ? undefined : target(app);
    return app === undefined || id === undefined || ticketOf(app, id) === undefined
      ? undefined
      : { app, id };
  };
  return {
    available: (context) => found(context) !== undefined,
    run(context) {
      const ticket = found(context);
      if (ticket === undefined) return false;
      void act(ticket.app, ticket.id);
    },
  };
}

/** The views' status change and delete, on the ticket under the view's cursor. */
export const TICKET_ACTION_COMMANDS: readonly CommandSpec[] = [
  {
    id: "tickets.change-status",
    title: "Change status",
    layer: TICKETS_LAYER,
    keys: ["s"],
    footer: { title: "Status", order: 3 },
    ...onTicket(shownTicket, changeStatus),
  },
  {
    id: "tickets.delete",
    title: "Delete ticket",
    layer: TICKETS_LAYER,
    // The delete key of a Mac keyboard sends backspace.
    keys: ["delete", "backspace"],
    footer: { title: "Delete", order: 4 },
    ...onTicket(shownTicket, deleteWithConfirm),
  },
];
