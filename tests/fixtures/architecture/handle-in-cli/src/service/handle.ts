import type { Store } from "../store/store.ts";

export function storeOf(store: Store): Store {
  return store;
}
