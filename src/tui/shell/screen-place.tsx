import type { ReactiveMatcher } from "@opentui/keymap";
import { createContext, useContext } from "react";
import type { Screen } from "../state/app-state.ts";

/** Where a screen stands on the stack. */
export interface ScreenPlace {
  readonly screen: Screen;
  /** Whether it is on top, so it takes the keys and may hold focus. */
  readonly isTop: boolean;
  /** True while it is on top, for the `enabled` check of bindings of its own. */
  readonly active: ReactiveMatcher;
}

export const ScreenContext = createContext<ScreenPlace | null>(null);

export function useScreen(): ScreenPlace {
  const place = useContext(ScreenContext);
  if (place === null) throw new Error("useScreen() is called outside a screen of the stack");
  return place;
}
