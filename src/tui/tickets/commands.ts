import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";
import type { AppStore } from "../state/app-state.ts";
import { stepView } from "../state/tickets.ts";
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

function stepViewBy(step: 1 | -1) {
  return (context: CommandContext): boolean => {
    const app = withProject(context);
    if (app === undefined) return false;
    app.actions.showTicketsView(stepView(app.getState().ticketsPage.view, step));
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
    run: stepViewBy(1),
  },
  {
    id: "tickets.previous-view",
    title: "Previous view",
    layer: TICKETS_LAYER,
    keys: ["["],
    footer: { place: "view", group: "step", title: "View", order: 1 },
    run: stepViewBy(-1),
  },
  {
    id: "tickets.open",
    title: "Open ticket",
    layer: TICKETS_LAYER,
    keys: ["return"],
    footer: { title: "Open" },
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
