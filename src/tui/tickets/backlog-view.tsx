import type { BoxRenderable } from "@opentui/core";
import { useMemo, useRef } from "react";
import type { TicketRecord } from "../../core/ticket.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { useAppStore } from "../shell/app-slot.tsx";
import type { AppStore } from "../state/app-state.ts";
import { placeInList } from "../state/ticket-moves.ts";
import { filterTickets } from "../state/ticket-table.ts";
import { cursorTicket, viewTickets } from "../state/tickets.ts";
import { useControl } from "../widgets/controls.ts";
import { type Column, Table } from "../widgets/table.tsx";
import { BACKLOG_LAYER, BACKLOG_VIEWS, type BacklogControl } from "./backlog-commands.ts";
import { useShownTicket } from "./shown.ts";
import type { TicketViewProps } from "./view.ts";

export const BACKLOG_EMPTY = "No tickets in the backlog";

function backlogOf(tickets: readonly TicketRecord[]): readonly TicketRecord[] {
  return viewTickets("backlog", tickets);
}

/** The backlog's tickets that the page's filter matches, as the app state stands now. */
function shownOf(app: AppStore) {
  return (tickets: readonly TicketRecord[]) =>
    filterTickets(backlogOf(tickets), tickets, app.getState().ticketTable.filter);
}

/** The ticket under the cursor as the app state stands now, which a key may have just changed. */
function cursorNow(app: AppStore): { backlog: readonly TicketRecord[]; id: number | undefined } {
  const { project, ticketsPage } = app.getState();
  const tickets = project?.tickets ?? [];
  const backlog = shownOf(app)(tickets);
  return { backlog, id: cursorTicket(backlog, tickets, ticketsPage.selected) };
}

function columnsFor(widestId: number): readonly Column<TicketRecord>[] {
  return [
    {
      id: "id",
      title: "#",
      value: (ticket) => String(ticket.id),
      width: Math.max(2, String(widestId).length),
      align: "right",
    },
    { id: "title", title: "Title", value: (ticket) => ticket.title, minWidth: 12 },
    { id: "tags", title: "Tags", value: (ticket) => ticket.tags.join(", "), width: 18 },
    { id: "assignee", title: "Assignee", value: (ticket) => ticket.assignee ?? "", width: 12 },
  ];
}

/**
 * The tickets in the Backlog status that the page's filter matches, in rank order. Its commands move
 * the ticket under the cursor within that list, one service call each; other tickets keep their
 * places.
 */
export function BacklogView(props: TicketViewProps) {
  const { tickets, selected, onSelect, active } = props;
  const app = useAppStore();
  const box = useRef<BoxRenderable | null>(null);
  const list = backlogOf(tickets);
  const cursor = cursorTicket(list, tickets, selected);
  useShownTicket(() => (app === undefined ? cursor : cursorNow(app).id) ?? null);

  const control = useMemo((): BacklogControl => {
    // Moves sent but not yet done: the order they will leave is not known yet, so a move sent
    // meanwhile is queued and finds its place from the order the ones before it leave.
    let pending = 0;
    return {
      hasTicket: () => app !== undefined && cursorNow(app).id !== undefined,
      move(move) {
        if (app === undefined || app.getState().project === null) return false;
        const { backlog, id } = cursorNow(app);
        if (id === undefined) return false;
        if (pending === 0 && placeInList(backlog, id, move) === undefined) return false;
        pending++;
        // A move steps past the tickets the filter hides, as the user sees the list.
        void app.actions.moveTicket(id, move, shownOf(app)).finally(() => {
          pending--;
        });
        return true;
      },
    };
  }, [app]);
  useControl(BACKLOG_VIEWS, box, control);
  useCommandLayer(BACKLOG_LAYER, { target: box, within: true, active });

  const widestId = list.reduce((widest, ticket) => Math.max(widest, ticket.id), 0);
  const columns = useMemo(() => columnsFor(widestId), [widestId]);

  return (
    <box ref={box} flexDirection="column" flexGrow={1} flexBasis={0}>
      <Table
        rows={list}
        rowKey={(ticket) => ticket.id}
        columns={columns}
        {...(props.changedTickets === undefined
          ? {}
          : { isChanged: (ticket: TicketRecord) => props.changedTickets?.has(ticket.id) === true })}
        cursor={cursor}
        onCursorChange={(key) => onSelect(Number(key))}
        empty={BACKLOG_EMPTY}
        focused={props.focused}
        onFocusRequest={props.onFocusRequest}
        active={active}
      />
    </box>
  );
}
