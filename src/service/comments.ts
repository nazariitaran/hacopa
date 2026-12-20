import type {
  PageThread,
  PageThreadAnchor,
  PageThreadDeletion,
  PageThreadFilter,
  TicketComment,
  TicketCommentDeletion,
} from "../core/entities/comment.ts";
import type { PageAddress } from "../core/entities/page.ts";
import { type ProjectHandle, storeOf } from "./handle.ts";

// Page comment threads and ticket comments. A write's time is the service's clock.

export function listPageThreads(
  project: ProjectHandle,
  filter?: PageThreadFilter,
): Promise<PageThread[]> {
  return storeOf(project).listPageThreads(filter);
}

export function getPageThread(project: ProjectHandle, id: number): Promise<PageThread> {
  return storeOf(project).getPageThread(id);
}

export function createPageThread(
  project: ProjectHandle,
  page: PageAddress,
  anchors: readonly PageThreadAnchor[],
  body: string,
  author: string | null = null,
  inbox = false,
): Promise<PageThread> {
  return storeOf(project).createPageThread(page, anchors, body, author, Date.now(), inbox);
}

export function replyToPageThread(
  project: ProjectHandle,
  id: number,
  body: string,
  author: string | null = null,
  inbox = false,
): Promise<PageThread> {
  return storeOf(project).replyToPageThread(id, body, author, Date.now(), inbox);
}

export function resolvePageThread(project: ProjectHandle, id: number): Promise<PageThread> {
  return storeOf(project).setPageThreadResolved(id, true, Date.now());
}

export function reopenPageThread(project: ProjectHandle, id: number): Promise<PageThread> {
  return storeOf(project).setPageThreadResolved(id, false, Date.now());
}

export function setPageThreadResolved(
  project: ProjectHandle,
  id: number,
  resolved: boolean,
): Promise<PageThread> {
  return storeOf(project).setPageThreadResolved(id, resolved, Date.now());
}

export function deletePageThread(project: ProjectHandle, id: number): Promise<PageThreadDeletion> {
  return storeOf(project).deletePageThread(id);
}

export function countOpenPageThreads(project: ProjectHandle): Promise<Record<number, number>> {
  return storeOf(project).countOpenPageThreads();
}

export function listTicketComments(
  project: ProjectHandle,
  ticketId: number,
): Promise<TicketComment[]> {
  return storeOf(project).listTicketComments(ticketId);
}

export function addTicketComment(
  project: ProjectHandle,
  ticketId: number,
  body: string,
  author: string | null = null,
  inbox = false,
): Promise<TicketComment> {
  return storeOf(project).addTicketComment(ticketId, body, author, Date.now(), inbox);
}

export function deleteTicketComment(
  project: ProjectHandle,
  id: number,
): Promise<TicketCommentDeletion> {
  return storeOf(project).deleteTicketComment(id);
}

export function countTicketComments(project: ProjectHandle, ticketId: number): Promise<number> {
  return storeOf(project).countTicketComments(ticketId);
}

export function lastTicketCommentIds(project: ProjectHandle): Promise<Record<number, number>> {
  return storeOf(project).lastTicketCommentIds();
}
