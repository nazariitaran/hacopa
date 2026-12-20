import {
  STATUS_CATEGORIES,
  type StatusCategory,
  type StatusRecord,
} from "../../core/entities/status.ts";
import type { TicketRecord } from "../../core/entities/ticket.ts";
import { foldName } from "../../core/names.ts";

// Pure selectors over the open project's tickets, which the state holds in rank order, and its
// statuses. Every list they give keeps rank order.

/** The Tickets page's views, in the order of its tabs. */
export const TICKET_VIEWS = ["board", "table", "backlog"] as const;
export type TicketView = (typeof TICKET_VIEWS)[number];

export function isTicketView(value: string): value is TicketView {
  return (TICKET_VIEWS as readonly string[]).includes(value);
}

/** What the Tickets page shares between its views. */
export interface TicketsPageState {
  readonly view: TicketView;
  /** The selected ticket's id, shared by every view. */
  readonly selected: number | null;
}

export const TICKETS_PAGE_START: TicketsPageState = { view: "board", selected: null };

/** The view `step` places away from `view`, wrapping at either end. */
export function stepView(view: TicketView, step: 1 | -1): TicketView {
  const at = TICKET_VIEWS.indexOf(view);
  const count = TICKET_VIEWS.length;
  return TICKET_VIEWS[(at + step + count) % count] ?? view;
}

export function ticketsOfStatus(
  tickets: readonly TicketRecord[],
  status: string,
): readonly TicketRecord[] {
  const name = foldName(status);
  return tickets.filter((ticket) => foldName(ticket.status) === name);
}

export function ticketsOfCategory(
  tickets: readonly TicketRecord[],
  category: StatusCategory,
): readonly TicketRecord[] {
  return tickets.filter((ticket) => ticket.category === category);
}

export interface StatusGroup {
  readonly status: StatusRecord;
  readonly tickets: readonly TicketRecord[];
}

/** One group per status, in status order, each holding its tickets: a board's columns. */
export function ticketsByStatus(
  tickets: readonly TicketRecord[],
  statuses: readonly StatusRecord[],
): readonly StatusGroup[] {
  const groups = new Map<string, TicketRecord[]>();
  for (const status of statuses) groups.set(foldName(status.name), []);
  for (const ticket of tickets) groups.get(foldName(ticket.status))?.push(ticket);
  return statuses.map((status) => ({ status, tickets: groups.get(foldName(status.name)) ?? [] }));
}

/** The number of tickets in each status, by status id; a status with none counts 0. */
export function countsByStatus(
  tickets: readonly TicketRecord[],
  statuses: readonly StatusRecord[],
): ReadonlyMap<number, number> {
  const ids = new Map(statuses.map((status) => [foldName(status.name), status.id]));
  const counts = new Map(statuses.map((status) => [status.id, 0]));
  for (const ticket of tickets) {
    const id = ids.get(foldName(ticket.status));
    if (id !== undefined) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

export function countsByCategory(
  tickets: readonly TicketRecord[],
): Readonly<Record<StatusCategory, number>> {
  const counts = Object.fromEntries(STATUS_CATEGORIES.map((category) => [category, 0])) as Record<
    StatusCategory,
    number
  >;
  for (const ticket of tickets) counts[ticket.category] += 1;
  return counts;
}

/** A Done ticket last changed before `before`, which the Tickets page and the pickers hide. */
export function isHiddenDone(ticket: TicketRecord, before: number | null): boolean {
  return before !== null && ticket.category === "complete" && Date.parse(ticket.updated) < before;
}

// The state replaces the tickets array on every change, so a result kept by array stays right.
const shownLists = new WeakMap<
  readonly TicketRecord[],
  { readonly before: number; readonly list: readonly TicketRecord[] }
>();

/**
 * The tickets but the Done ones last changed before `before`, in rank order; the same array when
 * none is hidden, so what is kept by array stays.
 */
export function unhiddenTickets(
  tickets: readonly TicketRecord[],
  before: number | null,
): readonly TicketRecord[] {
  if (before === null) return tickets;
  const kept = shownLists.get(tickets);
  if (kept !== undefined && kept.before === before) return kept.list;
  const hidden = tickets.some((ticket) => isHiddenDone(ticket, before));
  const list = hidden ? tickets.filter((ticket) => !isHiddenDone(ticket, before)) : tickets;
  shownLists.set(tickets, { before, list });
  return list;
}

const viewLists = new WeakMap<readonly TicketRecord[], Map<TicketView, readonly TicketRecord[]>>();
const positions = new WeakMap<readonly TicketRecord[], ReadonlyMap<number, number>>();

/**
 * The tickets a view lists: the board every ticket outside the backlog, the backlog those in it,
 * the table all of them.
 */
export function viewTickets(
  view: TicketView,
  tickets: readonly TicketRecord[],
): readonly TicketRecord[] {
  let lists = viewLists.get(tickets);
  if (lists === undefined) {
    lists = new Map();
    viewLists.set(tickets, lists);
  }
  let list = lists.get(view);
  if (list === undefined) {
    list =
      view === "table"
        ? tickets
        : tickets.filter((ticket) => (ticket.category === "backlog") === (view === "backlog"));
    lists.set(view, list);
  }
  return list;
}

/** Each ticket's place in rank order, by id. */
export function rankPositions(tickets: readonly TicketRecord[]): ReadonlyMap<number, number> {
  let found = positions.get(tickets);
  if (found === undefined) {
    found = new Map(tickets.map((ticket, index) => [ticket.id, index]));
    positions.set(tickets, found);
  }
  return found;
}

/**
 * The ticket a view's list shows under its cursor: the selected one when the list holds it, in
 * whatever order the list is. Else the fallback reads rank order, not the list's: the list's ticket
 * that comes next at or after the selected one in rank order, else the list's last in rank order.
 * With no selection, or one that is no ticket, the list's first. Undefined for an empty list.
 */
export function cursorTicket(
  list: readonly TicketRecord[],
  tickets: readonly TicketRecord[],
  selected: number | null,
): number | undefined {
  if (selected !== null && list.some((ticket) => ticket.id === selected)) return selected;
  const ranks = rankPositions(tickets);
  const place = selected === null ? undefined : ranks.get(selected);
  if (place === undefined) return list[0]?.id;
  let next: { id: number; rank: number } | undefined;
  let last: { id: number; rank: number } | undefined;
  for (const ticket of list) {
    const rank = ranks.get(ticket.id) ?? -1;
    if (rank >= place && (next === undefined || rank < next.rank)) next = { id: ticket.id, rank };
    if (last === undefined || rank > last.rank) last = { id: ticket.id, rank };
  }
  return (next ?? last)?.id;
}

/**
 * The selection once the tickets change from `before` to `after`: the same ticket while it is
 * there, else the next one in the earlier rank order that is still there, else the previous one,
 * else none.
 */
export function selectionAfter(
  before: readonly TicketRecord[],
  after: readonly TicketRecord[],
  selected: number | null,
): number | null {
  if (selected === null) return null;
  const present = rankPositions(after);
  if (present.has(selected)) return selected;
  const at = before.findIndex((ticket) => ticket.id === selected);
  if (at < 0) return null;
  for (let index = at + 1; index < before.length; index++) {
    const id = before[index]?.id;
    if (id !== undefined && present.has(id)) return id;
  }
  for (let index = at - 1; index >= 0; index--) {
    const id = before[index]?.id;
    if (id !== undefined && present.has(id)) return id;
  }
  return null;
}
