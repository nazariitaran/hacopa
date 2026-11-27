import { useLayoutEffect } from "react";
import type { AppStore } from "../state/app-state.ts";
import { useLatest } from "../widgets/controls.ts";
import { useAppStore } from "./app-slot.tsx";

type Check = { readonly current: () => boolean };

const checks = new WeakMap<AppStore, Set<Check>>();

/**
 * Tells quit that the calling component holds work it would lose, while `holds()` says so. It is
 * asked only at quit, so it may read a text the component never reads on a key.
 */
export function useUnsavedWork(holds: () => boolean): void {
  const app = useAppStore();
  const latest = useLatest(holds);
  useLayoutEffect(() => {
    if (app === undefined) return;
    let held = checks.get(app);
    if (held === undefined) {
      held = new Set();
      checks.set(app, held);
    }
    const mine = held;
    mine.add(latest);
    return () => {
      mine.delete(latest);
    };
  }, [app, latest]);
}

export function holdsUnsavedWork(app: AppStore): boolean {
  for (const check of checks.get(app) ?? []) if (check.current()) return true;
  return false;
}
