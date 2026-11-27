import type { TicketRecord } from "../../core/ticket.ts";
import { filterTickets, type TableData, type TicketTableState, tableRows } from "./ticket-table.ts";
import { selectionAfter, type TicketView, ticketsByStatus, viewTickets } from "./tickets.ts";

/** The tickets, statuses and milestones a view is drawn from. */
export type ShownTickets = TableData;

/**
 * A view's tickets in the order it shows them, each matching the filter: the board column by
 * column, each in rank order; the table its rows under the sort; the backlog in rank order.
 */
export function viewOrder(
  view: TicketView,
  shown: ShownTickets,
  table: TicketTableState,
): readonly TicketRecord[] {
  switch (view) {
    case "board":
      return filterTickets(
        ticketsByStatus(
          shown.tickets,
          shown.statuses.filter((status) => status.category !== "backlog"),
        ).flatMap((group) => group.tickets),
        shown.tickets,
        table.filter,
      );
    case "table":
      return tableRows(shown, table);
    case "backlog":
      return filterTickets(viewTickets("backlog", shown.tickets), shown.tickets, table.filter);
  }
}

/**
 * The selection once a ticket the user acted on, `id`, changes or is deleted. It stays on the ticket
 * while the view on show still lists it. When the ticket leaves that view's list, the selection
 * goes to the next ticket of the list as the user saw it, else the previous one, else none. A
 * ticket the view did not list hands on in rank order instead.
 */
export function selectionAfterChange(
  view: TicketView,
  table: TicketTableState,
  before: ShownTickets,
  after: ShownTickets,
  id: number,
): number | null {
  const listed = viewOrder(view, before, table);
  if (listed.some((ticket) => ticket.id === id)) {
    return selectionAfter(listed, viewOrder(view, after, table), id);
  }
  return selectionAfter(before.tickets, after.tickets, id);
}
