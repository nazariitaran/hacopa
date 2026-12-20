import type { BoxRenderable } from "@opentui/core";
import { useMemo, useRef } from "react";
import type { TicketRecord } from "../../core/entities/ticket.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import type { AppStore } from "../state/app-state.ts";
import { placeInList } from "../state/ticket-moves.ts";
import { onShow, viewOrder } from "../state/ticket-selection.ts";
import {
  BACKLOG_COLUMNS,
  backlogRows,
  filterTickets,
  isBacklogColumn,
  nextSort,
  reverseSort,
  shortLocalDate,
  sortByColumn,
  TICKET_TABLE_START,
} from "../state/ticket-table.ts";
import { cursorTicket, viewTickets } from "../state/tickets.ts";
import { useControl } from "../widgets/controls.ts";
import { lineWidth } from "../widgets/cut.ts";
import { type Column, Table } from "../widgets/table.tsx";
import { BACKLOG_LAYER, BACKLOG_VIEWS, type BacklogControl } from "./backlog-commands.ts";
import { useShownTicket } from "./shown.ts";
import { TICKET_TABLE_LAYER, TICKET_TABLES, type TicketTableControl } from "./table-commands.ts";
import type { TicketViewProps } from "./view.ts";

const BACKLOG_EMPTY = "No tickets in the backlog";

function backlogOf(tickets: readonly TicketRecord[]): readonly TicketRecord[] {
  return viewTickets("backlog", tickets);
}

/** The backlog's tickets that the page's filter matches, in rank order, as the app state stands now. */
function shownOf(app: AppStore) {
  return (tickets: readonly TicketRecord[]) =>
    filterTickets(backlogOf(tickets), tickets, app.getState().ticketTable.filter);
}

/** The ticket under the cursor as the app state stands now, which a key may have just changed. */
function cursorNow(app: AppStore): { backlog: readonly TicketRecord[]; id: number | undefined } {
  const { project, ticketsPage, ticketTable } = app.getState();
  const data = project === null ? null : onShow(project);
  const tickets = data?.tickets ?? [];
  const backlog = shownOf(app)(tickets);
  const rows = data === null ? backlog : viewOrder("backlog", data, ticketTable);
  return { backlog, id: cursorTicket(rows, tickets, ticketsPage.selected) };
}

/** A column's least width: its header with the sort mark beside it, which takes 2 cells. */
function headerWidth(title: string): number {
  return lineWidth(title) + 2;
}

function isSorted(app: AppStore): boolean {
  return app.getState().ticketTable.backlogSort !== null;
}

function columnsFor(widestId: number): readonly Column<TicketRecord>[] {
  return [
    {
      id: "id",
      title: "#",
      value: (ticket) => String(ticket.id),
      width: Math.max(headerWidth("#"), String(widestId).length),
      align: "right",
    },
    // Each column of stored text gives up cells down to its header and sort mark before Updated is
    // clipped.
    {
      id: "title",
      title: "Title",
      value: (ticket) => ticket.title,
      minWidth: 12,
      shrinkTo: headerWidth("Title"),
    },
    {
      id: "tags",
      title: "Tags",
      value: (ticket) => ticket.tags.join(", "),
      width: 18,
      shrinkTo: headerWidth("Tags"),
    },
    {
      id: "assignee",
      title: "Assignee",
      value: (ticket) => ticket.assignee ?? "",
      width: 12,
      shrinkTo: headerWidth("Assignee"),
    },
    {
      id: "updated",
      title: "Updated",
      value: (ticket) => shortLocalDate(ticket.updated),
      width: 10,
      tone: () => "mutedText",
    },
  ];
}

/**
 * The tickets in the Backlog status that the page's filter matches, in rank order or the backlog's
 * sort. In rank order its commands move the ticket under the cursor within that list, one service
 * call each; other tickets keep their places. A sorted list has no place to move a ticket to.
 */
export function BacklogView(props: TicketViewProps) {
  const { tickets, selected, onSelect, active } = props;
  const app = useAppStore();
  const state = useAppState();
  const table = state?.ticketTable ?? TICKET_TABLE_START;
  const sort = table.backlogSort;
  const box = useRef<BoxRenderable | null>(null);
  const tableBox = useRef<BoxRenderable | null>(null);
  // Every ticket in rank order, so the cursor is the one the keys act on when the filter hides the
  // selection.
  const project = state?.project;
  const all = project === undefined || project === null ? tickets : onShow(project).tickets;
  const list = backlogRows(all, table);
  const cursor = cursorTicket(list, all, selected);
  useShownTicket(() => (app === undefined ? cursor : cursorNow(app).id) ?? null);

  const sortControl = useMemo(
    (): TicketTableControl => ({
      hasSort: () => app !== undefined && isSorted(app),
      nextSort() {
        if (app === undefined) return false;
        app.actions.sortBacklog(nextSort(app.getState().ticketTable.backlogSort, BACKLOG_COLUMNS));
        return true;
      },
      reverseSort() {
        if (app === undefined || !isSorted(app)) return false;
        app.actions.sortBacklog(reverseSort(app.getState().ticketTable.backlogSort));
        return true;
      },
    }),
    [app],
  );
  useControl(TICKET_TABLES, box, sortControl);
  useCommandLayer(TICKET_TABLE_LAYER, { target: tableBox, within: true, active });

  const control = useMemo((): BacklogControl => {
    // Moves sent but not yet done: the order they will leave is not known yet, so a move sent
    // meanwhile is queued and finds its place from the order the ones before it leave.
    let pending = 0;
    return {
      canMove: () => app !== undefined && !isSorted(app) && cursorNow(app).id !== undefined,
      move(move) {
        if (app === undefined || app.getState().project === null || isSorted(app)) return false;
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
      <box ref={tableBox} flexDirection="column" flexGrow={1} flexBasis={0}>
        <Table
          rows={list}
          rowKey={(ticket) => ticket.id}
          columns={columns}
          {...(props.changedTickets === undefined
            ? {}
            : {
                isChanged: (ticket: TicketRecord) => props.changedTickets?.has(ticket.id) === true,
              })}
          {...(sort === null ? {} : { sort })}
          onSortRequest={(column) => {
            if (app !== undefined && isBacklogColumn(column)) {
              app.actions.sortBacklog(sortByColumn(app.getState().ticketTable.backlogSort, column));
            }
          }}
          cursor={cursor}
          onCursorChange={(key) => onSelect(Number(key))}
          empty={BACKLOG_EMPTY}
          focused={props.focused}
          onFocusRequest={props.onFocusRequest}
          active={active}
        />
      </box>
    </box>
  );
}
