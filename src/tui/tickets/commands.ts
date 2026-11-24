import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";
import type { AppStore } from "../state/app-state.ts";
import { stepView, type TicketView } from "../state/tickets.ts";
import { shownTicket } from "./shown.ts";

export const TICKETS_LAYER = "page:tickets" satisfies LayerId;

/** Opens a ticket: selects it and pushes its detail. */
export function openTicket(app: AppStore, id: number): void {
  app.actions.selectTicket(id);
  app.actions.pushTicket(id);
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
    footer: { place: "view", group: "step", title: "View", order: 2 },
    run: showView((now) => stepView(now, 1)),
  },
  {
    id: "tickets.previous-view",
    title: "Previous view",
    layer: TICKETS_LAYER,
    keys: ["["],
    footer: { place: "view", group: "step", title: "View", order: 1 },
    run: showView((now) => stepView(now, -1)),
  },
  {
    id: "tickets.view-board",
    title: "Board view",
    layer: TICKETS_LAYER,
    keys: ["1"],
    footer: { place: "view", title: "Board", order: 3 },
    run: showView("board"),
  },
  {
    id: "tickets.view-table",
    title: "Table view",
    layer: TICKETS_LAYER,
    keys: ["2"],
    footer: { place: "view", title: "Table", order: 4 },
    run: showView("table"),
  },
  {
    id: "tickets.view-backlog",
    title: "Backlog view",
    layer: TICKETS_LAYER,
    keys: ["3"],
    footer: { place: "view", title: "Backlog", order: 5 },
    run: showView("backlog"),
  },
  {
    id: "tickets.open",
    title: "Open ticket",
    layer: TICKETS_LAYER,
    keys: ["return"],
    footer: {
      title: "Open",
      // The backlog's reorder hint leaves no room for both Open and Delete at 80 columns, so Open
      // comes before Delete there.
      order: (context) => (context.app()?.getState().ticketsPage.view === "backlog" ? 3.5 : 5),
    },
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
