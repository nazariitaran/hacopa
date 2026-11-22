import { HacopaError } from "../../../src/core/errors.ts";
import type { ProjectRecord, Store } from "../../../src/store/store.ts";
import type { StoreFactory } from "./index.ts";

export function newProject(name = "demo"): ProjectRecord {
  return { id: Bun.randomUUIDv7(), name };
}

export async function rejectionOf(promise: Promise<unknown>): Promise<HacopaError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HacopaError) return error;
    throw error;
  }
  throw new Error("expected a HacopaError");
}

/** Runs `use` on a store for a new project and closes the store after. */
export async function withNewStore<T>(
  factory: StoreFactory,
  use: (store: Store, project: ProjectRecord) => Promise<T>,
  project: ProjectRecord = newProject(),
): Promise<T> {
  const store = await factory.create(project);
  try {
    return await use(store, project);
  } finally {
    await store.close();
  }
}

/** Runs `use` on a store opened again for an existing project and closes the store after. */
export async function withOpenedStore<T>(
  factory: StoreFactory,
  id: string,
  use: (store: Store) => Promise<T>,
): Promise<T> {
  const store = await factory.open(id);
  try {
    return await use(store);
  } finally {
    await store.close();
  }
}
