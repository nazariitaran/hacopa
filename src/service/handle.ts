import { HacopaError } from "../core/errors.ts";
import type { ProjectId } from "../core/ids.ts";
import type { Store } from "../store/store.ts";

/** An open project. Callers outside `src/service/` pass it to service functions. */
export interface ProjectHandle {
  readonly id: ProjectId;
  readonly name: string;
  close(): Promise<void>;
}

const stores = new WeakMap<ProjectHandle, Store>();

export function handleFor(id: ProjectId, name: string, store: Store): ProjectHandle {
  const handle: ProjectHandle = Object.freeze({ id, name, close: () => store.close() });
  stores.set(handle, store);
  return handle;
}

/** The handle's store, for service functions only. */
export function storeOf(handle: ProjectHandle): Store {
  const store = stores.get(handle);
  if (store === undefined) {
    throw new HacopaError("unexpected", `the handle of project ${handle.id} was not opened`);
  }
  return store;
}
