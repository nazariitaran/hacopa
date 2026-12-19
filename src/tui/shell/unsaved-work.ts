import { useContext, useLayoutEffect } from "react";
import type { AppStore } from "../state/app-state.ts";
import { useLatest } from "../widgets/controls.ts";
import { useAppStore } from "./app-slot.tsx";
import { ScreenContext } from "./screen-place.tsx";

interface Check {
  readonly holds: { readonly current: () => boolean };
  /** The screen that holds the work. */
  readonly screenId: number | undefined;
}

const checks = new WeakMap<AppStore, Set<Check>>();

/**
 * Tells quit, and whatever closes the screen from outside it, that the calling component holds work
 * it would lose, while `holds()` says so. It is asked only then, so it may read a text the component
 * never reads on a key.
 */
export function useUnsavedWork(holds: () => boolean): void {
  const app = useAppStore();
  const latest = useLatest(holds);
  const screenId = useContext(ScreenContext)?.screen.id;
  useLayoutEffect(() => {
    if (app === undefined) return;
    let held = checks.get(app);
    if (held === undefined) {
      held = new Set();
      checks.set(app, held);
    }
    const mine = held;
    const check = { holds: latest, screenId };
    mine.add(check);
    return () => {
      mine.delete(check);
    };
  }, [app, latest, screenId]);
}

/** Whether any screen holds unsaved work, or any of `screenIds` when they are given. */
export function holdsUnsavedWork(app: AppStore, screenIds?: ReadonlySet<number>): boolean {
  for (const { holds, screenId } of checks.get(app) ?? []) {
    const asked = screenIds === undefined || screenId === undefined || screenIds.has(screenId);
    if (asked && holds.current()) return true;
  }
  return false;
}
