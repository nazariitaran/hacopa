import type { StatusPlace, StatusRecord, StatusRemoval } from "../core/status.ts";
import type { Store } from "../store/store.ts";

// Statuses are addressed by name, compared ignoring case. The store looks a name up in the same
// transaction as the write.

export function listStatuses(store: Store): Promise<StatusRecord[]> {
  return store.listStatuses();
}

export function addStatus(store: Store, name: string, category: string): Promise<StatusRecord> {
  return store.addStatus(name, category);
}

export function renameStatus(store: Store, name: string, newName: string): Promise<StatusRecord> {
  return store.renameStatus(name, newName);
}

export function moveStatus(
  store: Store,
  name: string,
  place: StatusPlace,
  anchor: string,
): Promise<StatusRecord[]> {
  return store.moveStatus(name, place, anchor);
}

/** Moves the status's tickets to `moveTo`, or to Backlog when it is not given. */
export function removeStatus(store: Store, name: string, moveTo?: string): Promise<StatusRemoval> {
  return store.removeStatus(name, moveTo);
}

export function setStartingStatus(store: Store, name: string): Promise<StatusRecord> {
  return store.setStartingStatus(name);
}
