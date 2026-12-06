import type { BoxRenderable } from "@opentui/core";
import { type ReactNode, useMemo, useRef, useState } from "react";
import type { TicketRecord } from "../../core/ticket.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import type { AppStore } from "../state/app-state.ts";
import { onShow, viewOrder } from "../state/ticket-selection.ts";
import { filterTickets, tableCount } from "../state/ticket-table.ts";
import { cursorTicket, type TicketView, unhiddenTickets } from "../state/tickets.ts";
import { useColours } from "../theme.tsx";
import type { Step } from "../widgets/commands.ts";
import { useControl, useLatest } from "../widgets/controls.ts";
import { lineWidth } from "../widgets/cut.ts";
import { Line } from "../widgets/text.tsx";
import { TextField } from "../widgets/text-field.tsx";
import { BacklogView } from "./backlog-view.tsx";
import { BoardView } from "./board-view.tsx";
import { openTicket } from "./commands.ts";
import {
  TICKET_FILTER_LAYER,
  TICKET_FILTERS,
  TICKET_VIEW_LAYER,
  type TicketFilterControl,
} from "./table-commands.ts";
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

type Part = "view" | "filter";

const FILTER_LABEL = "Filter";

/** The tickets the view on show lists now, read from the state at the moment a key runs. */
function shownNow(app: AppStore): readonly TicketRecord[] {
  const state = app.getState();
  const project = state.project;
  return project === null
    ? []
    : viewOrder(state.ticketsPage.view, onShow(project), state.ticketTable);
}

/**
 * The Tickets page: the filter, which every view applies, over the view on show, all without the
 * Done tickets the project's `hideDoneBefore` hides. The header holds the view tabs. The view, the
 * filter and the selected ticket are the app state's, so a switch, a refresh or another page in
 * between keeps them.
 */
export function TicketsPage() {
  return <TicketsPageOf views={TICKET_VIEW_DEFINITIONS} />;
}

/** The Tickets page drawing the views given. */
export function TicketsPageOf({ views }: { views: TicketViewDefinitions }) {
  const app = useAppStore();
  const state = useAppState();
  const colours = useColours();
  const { isTop, active } = useScreen();
  const [part, setPart] = useState<Part>("view");
  const pageBox = useRef<BoxRenderable | null>(null);
  const filterBox = useRef<BoxRenderable | null>(null);
  const viewBox = useRef<BoxRenderable | null>(null);
  const latest = useLatest({ part });

  const control = useMemo(
    (): TicketFilterControl => ({
      focusFilter() {
        if (latest.current.part === "filter") return false;
        setPart("filter");
        return true;
      },
      leaveFilter() {
        if (latest.current.part !== "filter") return false;
        setPart("view");
        return true;
      },
      hasFilter: () => app !== undefined && app.getState().ticketTable.filter !== "",
      clearFilter() {
        if (app === undefined || app.getState().ticketTable.filter === "") return false;
        app.actions.filterTicketTable("");
        return true;
      },
      hasRows: () => app !== undefined && shownNow(app).length > 0,
      move(step: Step) {
        if (app === undefined) return false;
        const state = app.getState();
        const shown = shownNow(app);
        if (shown.length === 0 || state.project === null) return false;
        const now = cursorTicket(shown, onShow(state.project).tickets, state.ticketsPage.selected);
        const at = shown.findIndex((ticket) => ticket.id === now);
        const next = shown[Math.max(0, Math.min(shown.length - 1, at + step))];
        if (next !== undefined && next.id !== now) app.actions.selectTicket(next.id);
        return true;
      },
    }),
    [app, latest],
  );
  useControl(TICKET_FILTERS, pageBox, control);
  useCommandLayer(TICKET_VIEW_LAYER, { target: viewBox, within: true, active });
  useCommandLayer(TICKET_FILTER_LAYER, { target: filterBox, within: true, active });

  const project = state?.project ?? null;
  const filter = state?.ticketTable.filter ?? "";
  const tickets =
    project === null ? undefined : unhiddenTickets(project.tickets, project.hideDoneBefore);
  const matching = useMemo(
    () => (tickets === undefined ? [] : filterTickets(tickets, tickets, filter)),
    [tickets, filter],
  );
  if (app === undefined || state === undefined || project === null) return null;
  const { view, selected } = state.ticketsPage;
  const { View } = views[view];
  const table = state.ticketTable;
  const shown = onShow(project);
  const count = tableCount(
    viewOrder(view, shown, table).length,
    viewOrder(view, shown, { ...table, filter: "" }).length,
  );
  return (
    <box ref={pageBox} flexDirection="column" flexGrow={1} flexBasis={0}>
      <box flexDirection="row" height={1} flexShrink={0} columnGap={1}>
        <Line width={lineWidth(FILTER_LABEL)} fg={colours.mutedText}>
          {FILTER_LABEL}
        </Line>
        <box ref={filterBox} flexDirection="column" flexGrow={1} flexBasis={0}>
          <TextField
            value={filter}
            onChange={(text) => app.actions.filterTicketTable(text)}
            placeholder="/ #id, title, tags, milestone, assignee"
            focused={isTop && part === "filter"}
            onFocusRequest={() => setPart("filter")}
            onSubmit={() => setPart("view")}
            active={active}
          />
        </box>
        <Line width={lineWidth(count)} fg={colours.mutedText}>
          {count}
        </Line>
      </box>
      <box ref={viewBox} flexDirection="column" flexGrow={1} flexBasis={0}>
        <View
          key={view}
          tickets={view === "table" ? shown.tickets : matching}
          statuses={project.statuses}
          milestones={project.milestones}
          selected={selected}
          onSelect={app.actions.selectTicket}
          onOpen={(id) => openTicket(app, id)}
          focused={isTop && part === "view"}
          onFocusRequest={() => setPart("view")}
          active={active}
          changedTickets={state.refreshChanges.tickets}
        />
      </box>
    </box>
  );
}
