import { useKeymap } from "@opentui/keymap/react";
import { useLayoutEffect } from "react";
import type { AppStore } from "../state/app-state.ts";

/**
 * Clears the notice on every key press, before the key runs anything, so a notice the key's own
 * command shows stays.
 */
export function useNoticeClearedByKeys(app: AppStore | undefined): void {
  const keymap = useKeymap();
  useLayoutEffect(() => {
    if (app === undefined) return;
    return keymap.intercept("key", () => app.actions.clearNotice());
  }, [keymap, app]);
}
