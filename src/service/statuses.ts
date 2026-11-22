import {
  type StatusPlace,
  type StatusRecord,
  type StatusRemoval,
  sameStatusName,
  statusNotFound,
  unknownStatus,
} from "../core/status.ts";
import type { Store } from "../store/store.ts";

// Statuses are addressed by name, compared ignoring case. The status a call acts on is `not-found`
// when missing; a status given as a value, such as a move target, is a `validation` error.

function find(statuses: readonly StatusRecord[], name: string): StatusRecord | undefined {
  return statuses.find((s) => sameStatusName(s.name, name));
}

function idOf(statuses: readonly StatusRecord[], name: string): number {
  const status = find(statuses, name);
  if (status === undefined) throw statusNotFound(name, statuses);
  return status.id;
}

function valueIdOf(statuses: readonly StatusRecord[], name: string): number {
  const status = find(statuses, name);
  if (status === undefined) throw unknownStatus(name, statuses);
  return status.id;
}

export function listStatuses(store: Store): Promise<StatusRecord[]> {
  return store.listStatuses();
}

export function addStatus(store: Store, name: string, category: string): Promise<StatusRecord> {
  return store.addStatus(name, category);
}

export async function renameStatus(
  store: Store,
  name: string,
  newName: string,
): Promise<StatusRecord> {
  const statuses = await store.listStatuses();
  return store.renameStatus(idOf(statuses, name), newName);
}

export async function moveStatus(
  store: Store,
  name: string,
  place: StatusPlace,
  anchor: string,
): Promise<StatusRecord[]> {
  const statuses = await store.listStatuses();
  return store.moveStatus(idOf(statuses, name), place, valueIdOf(statuses, anchor));
}

/** Moves the status's tickets to `moveTo`, or to Backlog when it is not given. */
export async function removeStatus(
  store: Store,
  name: string,
  moveTo?: string,
): Promise<StatusRemoval> {
  const statuses = await store.listStatuses();
  const id = idOf(statuses, name);
  return store.removeStatus(id, moveTo === undefined ? undefined : valueIdOf(statuses, moveTo));
}

export async function setStartingStatus(store: Store, name: string): Promise<StatusRecord> {
  const statuses = await store.listStatuses();
  return store.setStartingStatus(idOf(statuses, name));
}
