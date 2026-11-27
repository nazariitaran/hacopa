import type { CliRenderer } from "@opentui/core";
import { useRenderer } from "@opentui/react";
import { useSyncExternalStore } from "react";

export interface ScreenSize {
  readonly width: number;
  readonly height: number;
}

interface SizeStore {
  subscribe(listener: () => void): () => void;
  get(): ScreenSize;
}

const stores = new WeakMap<CliRenderer, SizeStore>();

// OpenTUI's useTerminalDimensions adds a resize listener per component, and the screen stack keeps
// every pushed screen mounted, so a few ticket-to-ticket hops passed the emitter's limit of 10.
function storeOf(renderer: CliRenderer): SizeStore {
  const known = stores.get(renderer);
  if (known !== undefined) return known;
  const listeners = new Set<() => void>();
  let size: ScreenSize = { width: renderer.width, height: renderer.height };
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const store: SizeStore = {
    subscribe(listener) {
      if (listeners.size === 0) renderer.on("resize", notify);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) renderer.off("resize", notify);
      };
    },
    get() {
      if (size.width !== renderer.width || size.height !== renderer.height) {
        size = { width: renderer.width, height: renderer.height };
      }
      return size;
    },
  };
  stores.set(renderer, store);
  return store;
}

/** The terminal's size, with one resize listener on the renderer however many components ask. */
export function useScreenSize(): ScreenSize {
  const store = storeOf(useRenderer());
  return useSyncExternalStore(store.subscribe, store.get);
}
