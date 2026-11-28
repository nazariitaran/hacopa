import type { TicketPlace } from "../core/rank.ts";
import type {
  NewTicket,
  TicketChange,
  TicketDeletion,
  TicketFilter,
  TicketRecord,
} from "../core/ticket.ts";
import { type ProjectHandle, storeOf } from "./handle.ts";

// A write's time is the service's clock. The store looks up the starting status, a status name
// (ignoring case) and the last rank in the same transaction as the write.

/** Creates the ticket at the end of the order, in the starting status unless it names another. */
export function createTicket(project: ProjectHandle, ticket: NewTicket): Promise<TicketRecord> {
  return storeOf(project).createTicket(ticket, Date.now());
}

export function getTicket(project: ProjectHandle, id: number): Promise<TicketRecord> {
  return storeOf(project).getTicket(id);
}

/** The tickets that match every filter given, in rank order. */
export function listTickets(
  project: ProjectHandle,
  filter?: TicketFilter,
): Promise<TicketRecord[]> {
  return storeOf(project).listTickets(filter);
}

/**
 * Changes only the fields `change` names. With `ifEtag`, a ticket whose etag is another one is left
 * as it is and the call fails with `conflict`. A change of `dependsOn`, `addDeps` or `removeDeps` is
 * an edit of this ticket; one of `addBlocks` or `removeBlocks` is an edit of the tickets it names.
 * Both are checked for unknown ids, the ticket itself and cycles in the same transaction as the
 * write.
 */
export function updateTicket(
  project: ProjectHandle,
  id: number,
  change: TicketChange,
  ifEtag?: string,
): Promise<TicketRecord> {
  return storeOf(project).updateTicket(id, change, Date.now(), ifEtag);
}

/** Deletes the ticket. Every ticket that depended on it loses that dependency and is listed. */
export function deleteTicket(project: ProjectHandle, id: number): Promise<TicketDeletion> {
  return storeOf(project).deleteTicket(id, Date.now());
}

/**
 * Places the ticket before or after another ticket, or at the top or the bottom, and returns it.
 * A reorder is not an edit: the etag and `updated` stay, so it never conflicts with one.
 */
export function moveTicket(
  project: ProjectHandle,
  id: number,
  place: TicketPlace,
): Promise<TicketRecord> {
  return storeOf(project).moveTicket(id, place);
}
