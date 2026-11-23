import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";
import type { AppStore } from "../state/app-state.ts";
import { cursorTicket, stepView, type TicketView, viewTickets } from "../state/tickets.ts";

export const TICKETS_LAYER = "page:tickets" satisfies LayerId;

/** The ticket the view on show has under its cursor, which is the selection once the user moves. */
export function shownTicket(app: AppStore): number | undefined {
  const { project, ticketsPage } = app.getState();
  if (project === null) return undefined;
  const list = viewTickets(ticketsPage.view, project.tickets);
  return cursorTicket(list, project.tickets, ticketsPage.selected);
}

/** Opens a ticket: selects it and says the detail is not there yet. */
export function openTicket(app: AppStore, id: number): void {
  app.actions.selectTicket(id);
  app.actions.showNotice(`ticket ${id} is selected; the ticket detail is not available yet`);
}

function withProject(context: CommandContext): AppStore | undefined {
  const app = context.app();
  return app === undefined || app.getState().project === null ? undefined : app;
}

function showView(view: TicketView | ((now: TicketView) => TicketView)) {
  return (context: CommandContext): boolean => {
    const app = withProject(context);
    if (app === undefined) return false;
    const now = app.getState().ticketsPage.view;
    app.actions.showTicketsView(typeof view === "function" ? view(now) : view);
    return true;
  };
}

export const TICKETS_COMMANDS: readonly CommandSpec[] = [
  {
    id: "tickets.next-view",
    title: "Next view",
    layer: TICKETS_LAYER,
    keys: ["]"],
    run: showView((now) => stepView(now, 1)),
  },
  {
    id: "tickets.previous-view",
    title: "Previous view",
    layer: TICKETS_LAYER,
    keys: ["["],
    run: showView((now) => stepView(now, -1)),
  },
  {
    id: "tickets.view-board",
    title: "Board view",
    layer: TICKETS_LAYER,
    keys: ["1"],
    run: showView("board"),
  },
  {
    id: "tickets.view-table",
    title: "Table view",
    layer: TICKETS_LAYER,
    keys: ["2"],
    run: showView("table"),
  },
  {
    id: "tickets.view-backlog",
    title: "Backlog view",
    layer: TICKETS_LAYER,
    keys: ["3"],
    run: showView("backlog"),
  },
  {
    id: "tickets.open",
    title: "Open ticket",
    layer: TICKETS_LAYER,
    keys: ["return"],
    available(context) {
      const app = context.app();
      return app !== undefined && shownTicket(app) !== undefined;
    },
    run(context) {
      const app = context.app();
      const id = app === undefined ? undefined : shownTicket(app);
      if (app === undefined || id === undefined) return false;
      openTicket(app, id);
    },
  },
];
