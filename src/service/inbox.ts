import type { InboxItem, InboxMarkTarget, InboxStatusFilter } from "../core/entities/inbox.ts";
import { type ProjectHandle, storeOf } from "./handle.ts";

// The Inbox: comments an agent flagged for the user. Only the user marks an item read or unread.

export function listInboxItems(
  project: ProjectHandle,
  status?: InboxStatusFilter,
): Promise<InboxItem[]> {
  return storeOf(project).listInboxItems(status);
}

/** Marks the target's items read, or unread; returns how many changed. */
export function markInboxItems(
  project: ProjectHandle,
  target: InboxMarkTarget,
  read: boolean,
): Promise<number> {
  return storeOf(project).markInboxItems(target, read, Date.now());
}
