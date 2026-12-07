import { foldName } from "./names.ts";
import type { StatusRecord } from "./status.ts";
import type { TicketRecord } from "./ticket.ts";

/** The ticket table's columns, in the order they draw and sort. */
export const TABLE_COLUMNS = [
  "id",
  "title",
  "status",
  "milestone",
  "tags",
  "assignee",
  "updated",
] as const;

export type TableColumn = (typeof TABLE_COLUMNS)[number];

export function isTableColumn(value: string): value is TableColumn {
  return (TABLE_COLUMNS as readonly string[]).includes(value);
}

export type TableDirection = "ascending" | "descending";

export interface TicketTableSort {
  readonly column: TableColumn;
  readonly direction: TableDirection;
}

/** The direction a column sorts in first: the latest change first, every other column ascending. */
export function firstDirection(column: TableColumn): TableDirection {
  return column === "updated" ? "descending" : "ascending";
}

type SortKey = string | number | null;

/** Where each status and milestone stands in its order, by folded name. */
interface Places {
  readonly statuses: ReadonlyMap<string, number>;
  readonly milestones: ReadonlyMap<string, number>;
}

function sortKey(ticket: TicketRecord, column: TableColumn, places: Places): SortKey {
  switch (column) {
    case "id":
      return ticket.id;
    case "title":
      return foldName(ticket.title);
    case "status":
      return places.statuses.get(foldName(ticket.status)) ?? places.statuses.size;
    case "milestone":
      return ticket.milestone === null
        ? null
        : (places.milestones.get(foldName(ticket.milestone)) ?? places.milestones.size);
    case "tags":
      return ticket.tags.length === 0 ? null : foldName(ticket.tags.join(", "));
    case "assignee":
      return ticket.assignee === null ? null : foldName(ticket.assignee);
    case "updated":
      return Date.parse(ticket.updated);
  }
}

/** Text keys are folded already, so comparing them ignores case as `compareNames` does. */
function compareKeys(a: string | number, b: string | number): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Each name's place in the list, folded. */
function placesOf(list: readonly { readonly name: string }[]): ReadonlyMap<string, number> {
  return new Map(list.map((each, index) => [foldName(each.name), index]));
}

/**
 * The tickets in the sort's order: status and milestone by their orders, id and updated by number
 * and time, text ignoring case. A ticket with no milestone, no tags or no assignee comes last either
 * way round, and ties keep the order given, which is rank order.
 */
export function sortTickets(
  tickets: readonly TicketRecord[],
  statuses: readonly StatusRecord[],
  sort: TicketTableSort | null,
  milestones: readonly { readonly name: string }[] = [],
): readonly TicketRecord[] {
  if (sort === null) return tickets;
  const places = { statuses: placesOf(statuses), milestones: placesOf(milestones) };
  const sign = sort.direction === "ascending" ? 1 : -1;
  const keyed = tickets.map((ticket) => ({ ticket, key: sortKey(ticket, sort.column, places) }));
  keyed.sort((a, b) => {
    if (a.key === null || b.key === null) return a.key === b.key ? 0 : a.key === null ? 1 : -1;
    return sign * compareKeys(a.key, b.key);
  });
  return keyed.map((each) => each.ticket);
}
