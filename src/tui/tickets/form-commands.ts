import type { CommandContext, CommandSpec } from "../commands/registry.ts";
import type { AppStore } from "../state/app-state.ts";
import { TICKETS_LAYER } from "./commands.ts";
import { shownTicket } from "./shown.ts";

/** The layer of the ticket form's page; it binds no key, so every letter types into its fields. */
export const TICKET_FORM_LAYER = "page:ticket-form";

/** Opens the form on a ticket, which becomes the selection, or on a new ticket without an id. */
export function openTicketForm(app: AppStore, id?: number): void {
  if (id !== undefined) app.actions.selectTicket(id);
  app.actions.pushTicketForm(id);
}

function withProject(context: CommandContext): AppStore | undefined {
  const app = context.app();
  return app === undefined || app.getState().project === null ? undefined : app;
}

/** The Tickets page's commands that open the form, in every view. */
export const TICKET_FORM_COMMANDS: readonly CommandSpec[] = [
  {
    id: "tickets.new",
    title: "New ticket",
    layer: TICKETS_LAYER,
    keys: ["n"],
    footer: { title: "New", order: 1 },
    available: (context) => withProject(context) !== undefined,
    run(context) {
      const app = withProject(context);
      if (app === undefined) return false;
      openTicketForm(app);
    },
  },
  {
    id: "tickets.edit",
    title: "Edit ticket",
    layer: TICKETS_LAYER,
    keys: ["e"],
    footer: { title: "Edit", order: 2 },
    available(context) {
      const app = context.app();
      return app !== undefined && shownTicket(app) !== undefined;
    },
    run(context) {
      const app = context.app();
      const id = app === undefined ? undefined : shownTicket(app);
      if (app === undefined || id === undefined) return false;
      openTicketForm(app, id);
    },
  },
];
