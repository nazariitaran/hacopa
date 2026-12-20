import type { TicketRecord } from "../../core/entities/ticket.ts";
import {
  backlogRows,
  filterTickets,
  type TableData,
  type TicketTableState,
  tableRows,
} from "./ticket-table.ts";
import {
  rankPositions,
  selectionAfter,
  type TicketView,
  ticketsByStatus,
  unhiddenTickets,
} from "./tickets.ts";

/** The tickets, statuses and milestones a view is drawn from. */
export type ShownTickets = TableData;

/** The project's tickets, statuses and milestones, with the cut-off that hides old Done ones. */
export type HidingTickets = ShownTickets & { readonly hideDoneBefore: number | null };

/**
 * The project as the Tickets page shows it: its tickets without the Done ones its
 * `hideDoneBefore` hides.
 */
export function onShow(project: HidingTickets): ShownTickets {
  return {
    tickets: unhiddenTickets(project.tickets, project.hideDoneBefore),
    statuses: project.statuses,
    milestones: project.milestones,
  };
}

/**
 * A view's tickets in the order it shows them, each matching the filter: the board column by
 * column, each in rank order; the table and the backlog their rows under their sorts.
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
      return backlogRows(shown.tickets, table);
  }
}

/**
 * The selection `id` as the Tickets page can show it, once the project changes from `before` to
 * `after`: `id` itself unless `after` hides it. A hidden one hands on as a ticket leaving the view
 * does: to the next ticket of the view on show as it listed them, else the previous one; when that
 * view did not list it, to the next shown ticket in rank order, else the previous one. So no view
 * keeps its cursor apart from the selection. A ticket that is gone stays `selectionAfter()`'s.
 */
export function shownSelection(
  view: TicketView,
  table: TicketTableState,
  before: HidingTickets,
  after: HidingTickets,
  id: number,
): number | null {
  const shown = onShow(after);
  if (rankPositions(shown.tickets).has(id) || !rankPositions(after.tickets).has(id)) return id;
  const listed = viewOrder(view, onShow(before), table);
  if (listed.some((ticket) => ticket.id === id)) {
    const next = selectionAfter(listed, viewOrder(view, shown, table), id);
    if (next !== null) return next;
  }
  return selectionAfter(after.tickets, shown.tickets, id);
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
