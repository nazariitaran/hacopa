import type { ReactNode } from "react";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import { isTicketView, TICKET_VIEWS, type TicketView } from "../state/tickets.ts";
import { type Tab, Tabs } from "../widgets/tabs.tsx";
import { BacklogView } from "./backlog-view.tsx";
import { BoardView } from "./board-view.tsx";
import { openTicket } from "./commands.ts";
import { TableView } from "./table-view.tsx";
import type { TicketViewProps } from "./view.ts";

/** Each view's tab label and what it draws. */
export type TicketViewDefinitions = {
  readonly [K in TicketView]: {
    readonly label: string;
    readonly View: (props: TicketViewProps) => ReactNode;
  };
};

export const TICKET_VIEW_DEFINITIONS: TicketViewDefinitions = {
  board: { label: "Board", View: BoardView },
  table: { label: "Table", View: TableView },
  backlog: { label: "Backlog", View: BacklogView },
};

// The view is the page's one part that takes focus, so it holds it whenever the page is on top.
const KEEP_FOCUS = () => {};

/**
 * The Tickets page: its views as tabs over the view on show. The view and the selected ticket are
 * the app state's, so a switch, a refresh or another page in between keeps them.
 */
export function TicketsPage() {
  return <TicketsPageOf views={TICKET_VIEW_DEFINITIONS} />;
}

/** The Tickets page drawing the views given. */
export function TicketsPageOf({ views }: { views: TicketViewDefinitions }) {
  const app = useAppStore();
  const state = useAppState();
  const { isTop, active } = useScreen();
  const project = state?.project ?? null;
  if (app === undefined || state === undefined || project === null) return null;
  const { view, selected } = state.ticketsPage;
  const tabs: readonly Tab[] = TICKET_VIEWS.map((key) => ({ key, label: views[key].label }));
  return (
    <Tabs
      tabs={tabs}
      selected={view}
      onSelect={(key) => {
        if (isTicketView(key)) app.actions.showTicketsView(key);
      }}
      body={(key) => {
        const { View } = views[isTicketView(key) ? key : view];
        return (
          <View
            tickets={project.tickets}
            statuses={project.statuses}
            milestones={project.milestones}
            selected={selected}
            onSelect={app.actions.selectTicket}
            onOpen={(id) => openTicket(app, id)}
            focused={isTop}
            onFocusRequest={KEEP_FOCUS}
            active={active}
            changedTickets={state.refreshChanges.tickets}
          />
        );
      }}
    />
  );
}
