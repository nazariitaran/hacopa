import type { TicketPlace } from "../../core/rank.ts";
import type { TicketRecord } from "../../core/ticket.ts";

// Moves within a list of tickets, such as the backlog, which is a part of the project's rank order:
// each is a place next to another ticket of the list, so tickets outside it keep their places.

/** Where a ticket moves within its list: one up or down, or to the list's top or bottom. */
export type TicketMove = "up" | "down" | "top" | "bottom";

/**
 * The place that makes the move within `list`, which is in rank order: before the ticket above it
 * or the list's first, after the ticket below it or the list's last. Undefined when the ticket is
 * already at that end, or the list does not hold it.
 */
export function placeInList(
  list: readonly TicketRecord[],
  id: number,
  move: TicketMove,
): TicketPlace | undefined {
  const at = list.findIndex((ticket) => ticket.id === id);
  if (at < 0) return undefined;
  const up = move === "up" || move === "top";
  if (up ? at === 0 : at === list.length - 1) return undefined;
  const anchor = list[move === "up" ? at - 1 : move === "down" ? at + 1 : up ? 0 : list.length - 1];
  if (anchor === undefined) return undefined;
  return up ? { before: anchor.id } : { after: anchor.id };
}

/**
 * The tickets in rank order once `moved` is at `place`, as the store put it: the moved ticket's
 * record replaced and taken to its new place, every other ticket where it was.
 */
export function placeTicket(
  tickets: readonly TicketRecord[],
  moved: TicketRecord,
  place: TicketPlace,
): TicketRecord[] {
  const rest = tickets.filter((ticket) => ticket.id !== moved.id);
  if (place === "top") return [moved, ...rest];
  if (place === "bottom") return [...rest, moved];
  const anchor = "before" in place ? place.before : place.after;
  const at = rest.findIndex((ticket) => ticket.id === anchor);
  if (at < 0) return [...rest, moved];
  const index = "before" in place ? at : at + 1;
  return [...rest.slice(0, index), moved, ...rest.slice(index)];
}
