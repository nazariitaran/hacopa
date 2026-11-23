import type { ReactNode } from "react";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import { isTicketView, TICKET_VIEWS, type TicketView } from "../state/tickets.ts";
import { type Tab, Tabs } from "../widgets/tabs.tsx";
import { BacklogView } from "./backlog-view.tsx";
import { BoardView } from "./board-view.tsx";
import { TableView } from "./table-view.tsx";
import type { TicketViewProps } from "./view.ts";

/** Each view's tab label and what it draws. */
export const TICKET_VIEW_DEFINITIONS: {
  readonly [K in TicketView]: {
    readonly label: string;
    readonly View: (props: TicketViewProps) => ReactNode;
  };
} = {
  board: { label: "Board", View: BoardView },
  table: { label: "Table", View: TableView },
  backlog: { label: "Backlog", View: BacklogView },
};

const TABS: readonly Tab[] = TICKET_VIEWS.map((key) => ({
  key,
  label: TICKET_VIEW_DEFINITIONS[key].label,
}));

// The view is the page's one part that takes focus, so it holds it whenever the page is on top.
const KEEP_FOCUS = () => {};

/**
 * The Tickets page: its views as tabs over the view on show. The view and the selected ticket are
 * the app state's, so a switch, a refresh or another page in between keeps them.
 */
export function TicketsPage() {
  const app = useAppStore();
  const state = useAppState();
  const { isTop, active } = useScreen();
  const project = state?.project ?? null;
  if (app === undefined || state === undefined || project === null) return null;
  const { view, selected } = state.ticketsPage;
  return (
    <Tabs
      tabs={TABS}
      selected={view}
      onSelect={(key) => {
        if (isTicketView(key)) app.actions.showTicketsView(key);
      }}
      body={(key) => {
        const { View } = TICKET_VIEW_DEFINITIONS[isTicketView(key) ? key : view];
        return (
          <View
            tickets={project.tickets}
            statuses={project.statuses}
            selected={selected}
            onSelect={app.actions.selectTicket}
            focused={isTop}
            onFocusRequest={KEEP_FOCUS}
            active={active}
          />
        );
      }}
    />
  );
}
