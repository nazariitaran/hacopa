import { queryTerms } from "../../core/match.ts";
import type { MilestoneRecord } from "../../core/milestone.ts";
import { foldName } from "../../core/names.ts";
import type { StatusRecord } from "../../core/status.ts";
import type { TicketRecord } from "../../core/ticket.ts";
import { cursorTicket, rankPositions, viewTickets } from "./tickets.ts";

// The Tickets page's table view: its columns, its sort and its filter, as pure functions over the
// tickets in rank order.

/** The table's columns, in the order it draws them and the sort key steps through them. */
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

/** The backlog view's columns, which it sorts by as the table does. */
export const BACKLOG_COLUMNS: readonly TableColumn[] = [
  "id",
  "title",
  "tags",
  "assignee",
  "updated",
];

export function isBacklogColumn(value: string): value is TableColumn {
  return (BACKLOG_COLUMNS as readonly string[]).includes(value);
}

export type TableDirection = "ascending" | "descending";

export interface TicketTableSort {
  readonly column: TableColumn;
  readonly direction: TableDirection;
}

/** What the table is drawn from. */
export interface TableData {
  /** In rank order. */
  readonly tickets: readonly TicketRecord[];
  /** In status order. */
  readonly statuses: readonly StatusRecord[];
  /** In milestone order. */
  readonly milestones: readonly Pick<MilestoneRecord, "name">[];
}

/** The table's and the backlog's sorts, and the filter. With no sort the rows are in rank order. */
export interface TicketTableState {
  readonly sort: TicketTableSort | null;
  readonly backlogSort: TicketTableSort | null;
  readonly filter: string;
}

export const TICKET_TABLE_START: TicketTableState = { sort: null, backlogSort: null, filter: "" };

/** The direction a column sorts in first: the latest change first, every other column ascending. */
export function firstDirection(column: TableColumn): TableDirection {
  return column === "updated" ? "descending" : "ascending";
}

/** A click on a column's header: the sorted column turns round, another sorts in its first direction. */
export function sortByColumn(sort: TicketTableSort | null, column: TableColumn): TicketTableSort {
  if (sort?.column === column) {
    return { column, direction: sort.direction === "ascending" ? "descending" : "ascending" };
  }
  return { column, direction: firstDirection(column) };
}

/** The next column in turn, each in its first direction; after the last, rank order again. */
export function nextSort(
  sort: TicketTableSort | null,
  columns: readonly TableColumn[] = TABLE_COLUMNS,
): TicketTableSort | null {
  const start = sort === null ? 0 : TABLE_COLUMNS.indexOf(sort.column) + 1;
  const column = TABLE_COLUMNS.slice(start).find((each) => columns.includes(each));
  return column === undefined ? null : { column, direction: firstDirection(column) };
}

/** The same column the other way round; rank order has no other way. */
export function reverseSort(sort: TicketTableSort | null): TicketTableSort | null {
  return sort === null ? null : sortByColumn(sort, sort.column);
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

/** The tickets that a filter's terms match, in rank order, and their ids once a list asks. */
interface Matches {
  readonly terms: string;
  readonly rows: readonly TicketRecord[];
  ids?: ReadonlySet<number>;
}

interface Folded {
  /** Each ticket's haystack, at its place in the tickets array. */
  readonly texts: readonly string[];
  /** The latest matches first; a filter change asks for the old filter's and then the new one's. */
  recent: readonly Matches[];
}

const KEPT_MATCHES = 2;

// What a ticket's filter matches, folded once per tickets array: the id (`#N`), the title, the
// tags, the milestone and the assignee, one per line. A term holds no white space, so it never matches across two of them.
const folded = new WeakMap<readonly TicketRecord[], Folded>();

function foldedOf(tickets: readonly TicketRecord[]): Folded {
  let found = folded.get(tickets);
  if (found === undefined) {
    found = {
      texts: tickets.map((ticket) =>
        foldName(
          [
            `#${ticket.id}`,
            ticket.title,
            ...ticket.tags,
            ticket.milestone ?? "",
            ticket.assignee ?? "",
          ].join("\n"),
        ),
      ),
      recent: [],
    };
    folded.set(tickets, found);
  }
  return found;
}

function matchesOf(tickets: readonly TicketRecord[], terms: readonly string[]): Matches {
  const store = foldedOf(tickets);
  const key = terms.join(" ");
  const kept = store.recent.find((each) => each.terms === key);
  if (kept !== undefined) return kept;
  const { texts } = store;
  const rows: TicketRecord[] = [];
  const [only] = terms;
  if (terms.length === 1 && only !== undefined) {
    for (let index = 0; index < texts.length; index++) {
      if ((texts[index] as string).includes(only)) rows.push(tickets[index] as TicketRecord);
    }
  } else {
    for (let index = 0; index < texts.length; index++) {
      const text = texts[index] as string;
      let all = true;
      for (const term of terms) {
        if (!text.includes(term)) {
          all = false;
          break;
        }
      }
      if (all) rows.push(tickets[index] as TicketRecord);
    }
  }
  const matches: Matches = { terms: key, rows };
  store.recent = [matches, ...store.recent].slice(0, KEPT_MATCHES);
  return matches;
}

/**
 * The tickets of `list` that the filter matches, in the list's order: each word of the filter,
 * ignoring case, is part of the id (`#N`), the title, a tag, the milestone or the assignee. `tickets` is every ticket, which the
 * list is drawn from. An empty filter matches every ticket.
 */
export function filterTickets(
  list: readonly TicketRecord[],
  tickets: readonly TicketRecord[],
  filter: string,
): readonly TicketRecord[] {
  const terms = queryTerms(filter);
  if (terms.length === 0) return list;
  const matches = matchesOf(tickets, terms);
  if (list === tickets) return matches.rows;
  matches.ids ??= new Set(matches.rows.map((ticket) => ticket.id));
  const ids = matches.ids;
  return list.filter((ticket) => ids.has(ticket.id));
}

interface Sorted {
  readonly statuses: readonly StatusRecord[];
  readonly milestones: TableData["milestones"];
  readonly sort: TicketTableSort | null;
  readonly rows: readonly TicketRecord[];
}

interface Filtered {
  readonly sorted: readonly TicketRecord[];
  readonly filter: string;
  readonly rows: readonly TicketRecord[];
}

// The state replaces the tickets array on every change, so the last result for an array stays
// right while its statuses, milestones, sort and filter do.
const sortedRows = new WeakMap<readonly TicketRecord[], Sorted>();
const filteredRows = new WeakMap<readonly TicketRecord[], Filtered>();

/** The rows the table shows: every ticket the filter matches, in the sort's order. */
export function tableRows(data: TableData, table: TicketTableState): readonly TicketRecord[] {
  const { tickets, statuses, milestones } = data;
  let sorted = sortedRows.get(tickets);
  if (
    sorted === undefined ||
    sorted.statuses !== statuses ||
    sorted.milestones !== milestones ||
    !sameSort(sorted.sort, table.sort)
  ) {
    const rows = sortTickets(tickets, statuses, table.sort, milestones);
    sorted = { statuses, milestones, sort: table.sort, rows };
    sortedRows.set(tickets, sorted);
  }
  // The unfiltered rows are asked for beside the filtered ones (the page's count), and keeping
  // them in the one filtered entry would throw the filtered rows away on each frame.
  if (queryTerms(table.filter).length === 0) return sorted.rows;
  let filtered = filteredRows.get(tickets);
  if (
    filtered === undefined ||
    filtered.sorted !== sorted.rows ||
    filtered.filter !== table.filter
  ) {
    const rows = filterTickets(sorted.rows, tickets, table.filter);
    filtered = { sorted: sorted.rows, filter: table.filter, rows };
    filteredRows.set(tickets, filtered);
  }
  return filtered.rows;
}

interface SortedBacklog {
  readonly sort: TicketTableSort | null;
  readonly rows: readonly TicketRecord[];
}

const sortedBacklogs = new WeakMap<readonly TicketRecord[], SortedBacklog>();
const filteredBacklogs = new WeakMap<readonly TicketRecord[], Filtered>();

/** The Backlog tickets the filter matches, in the backlog's sort order; cached as `tableRows()` is. */
export function backlogRows(
  tickets: readonly TicketRecord[],
  table: TicketTableState,
): readonly TicketRecord[] {
  let sorted = sortedBacklogs.get(tickets);
  if (sorted === undefined || !sameSort(sorted.sort, table.backlogSort)) {
    const rows = sortTickets(viewTickets("backlog", tickets), [], table.backlogSort);
    sorted = { sort: table.backlogSort, rows };
    sortedBacklogs.set(tickets, sorted);
  }
  if (queryTerms(table.filter).length === 0) return sorted.rows;
  let filtered = filteredBacklogs.get(tickets);
  if (
    filtered === undefined ||
    filtered.sorted !== sorted.rows ||
    filtered.filter !== table.filter
  ) {
    const rows = filterTickets(sorted.rows, tickets, table.filter);
    filtered = { sorted: sorted.rows, filter: table.filter, rows };
    filteredBacklogs.set(tickets, filtered);
  }
  return filtered.rows;
}

/**
 * The selection once the table's rows change from `before` to `after`, by a new filter or new
 * tickets. When the ticket the cursor was on is still a ticket but no longer a row, the selection
 * moves to the first row shown. Otherwise it stays: a deleted ticket's successor is
 * `selectionAfter()`'s to choose, and with no row shown there is nothing to move to.
 */
export function tableSelection(
  before: { readonly rows: readonly TicketRecord[]; readonly tickets: readonly TicketRecord[] },
  after: { readonly rows: readonly TicketRecord[]; readonly tickets: readonly TicketRecord[] },
  selected: number | null,
): number | null {
  const cursor = cursorTicket(before.rows, before.tickets, selected) ?? selected;
  if (cursor === null || !rankPositions(after.tickets).has(cursor)) return selected;
  if (after.rows.some((ticket) => ticket.id === cursor)) return selected;
  return after.rows[0]?.id ?? selected;
}

function sameSort(a: TicketTableSort | null, b: TicketTableSort | null): boolean {
  return (
    a === b || (a !== null && b !== null && a.column === b.column && a.direction === b.direction)
  );
}

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

/** An ISO time's local date: `2026-11-23`. */
export function shortLocalDate(iso: string): string {
  const time = new Date(iso);
  if (Number.isNaN(time.getTime())) return "";
  return `${time.getFullYear()}-${twoDigits(time.getMonth() + 1)}-${twoDigits(time.getDate())}`;
}

/** An ISO time in local time, to the minute: `2026-11-23 14:05`. */
export function shortLocalTime(iso: string): string {
  const time = new Date(iso);
  if (Number.isNaN(time.getTime())) return "";
  const date = `${time.getFullYear()}-${twoDigits(time.getMonth() + 1)}-${twoDigits(time.getDate())}`;
  return `${date} ${twoDigits(time.getHours())}:${twoDigits(time.getMinutes())}`;
}

/** "12 of 40 tickets" while the filter hides some, else "40 tickets". */
export function tableCount(shown: number, total: number): string {
  const noun = total === 1 ? "ticket" : "tickets";
  return shown === total ? `${total} ${noun}` : `${shown} of ${total} ${noun}`;
}
