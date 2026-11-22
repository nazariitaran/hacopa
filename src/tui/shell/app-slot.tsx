import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useSyncExternalStore,
} from "react";
import type { AppState, AppStore } from "../state/app-state.ts";

/** Holds the app state once it opens; the first frame is drawn before it does. */
export interface AppSlot {
  get(): AppStore | undefined;
  fill(app: AppStore): void;
  subscribe(listener: () => void): () => void;
}

export function createAppSlot(app?: AppStore): AppSlot {
  let current = app;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    fill(next) {
      current = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const AppSlotContext = createContext<AppSlot | null>(null);

export function AppSlotProvider({ slot, children }: { slot: AppSlot; children?: ReactNode }) {
  return <AppSlotContext value={slot}>{children}</AppSlotContext>;
}

/** The app state's store, once it has opened. */
export function useAppStore(): AppStore | undefined {
  const slot = useContext(AppSlotContext);
  if (slot === null) throw new Error("no app slot: wrap the tree in <AppSlotProvider>");
  return useSyncExternalStore(slot.subscribe, slot.get);
}

/** The app state, re-read on every change; undefined until it opens. */
export function useAppState(): AppState | undefined {
  const app = useAppStore();
  const subscribe = useCallback(
    (listener: () => void) => app?.subscribe(listener) ?? (() => {}),
    [app],
  );
  const snapshot = useCallback(() => app?.getState(), [app]);
  return useSyncExternalStore(subscribe, snapshot);
}
