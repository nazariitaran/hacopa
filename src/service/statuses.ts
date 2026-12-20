import type { StatusRecord, StatusRemoval } from "../core/entities/status.ts";
import type { OrderPlace } from "../core/order.ts";
import { type ProjectHandle, storeOf } from "./handle.ts";

// Statuses are addressed by name, compared ignoring case. The store looks a name up in the same
// transaction as the write.

export function listStatuses(project: ProjectHandle): Promise<StatusRecord[]> {
  return storeOf(project).listStatuses();
}

export function addStatus(
  project: ProjectHandle,
  name: string,
  category: string,
): Promise<StatusRecord> {
  return storeOf(project).addStatus(name, category);
}

export function renameStatus(
  project: ProjectHandle,
  name: string,
  newName: string,
): Promise<StatusRecord> {
  return storeOf(project).renameStatus(name, newName);
}

export function moveStatus(
  project: ProjectHandle,
  name: string,
  place: OrderPlace,
  anchor: string,
): Promise<StatusRecord[]> {
  return storeOf(project).moveStatus(name, place, anchor);
}

/** Moves the status's tickets to `moveTo`, or to Backlog when it is not given. */
export function removeStatus(
  project: ProjectHandle,
  name: string,
  moveTo?: string,
): Promise<StatusRemoval> {
  return storeOf(project).removeStatus(name, Date.now(), moveTo);
}

export function setStartingStatus(project: ProjectHandle, name: string): Promise<StatusRecord> {
  return storeOf(project).setStartingStatus(name);
}
