import type { ReactiveMatcher } from "@opentui/keymap";
import { reactiveMatcherFromStore } from "@opentui/keymap/react";
import { createContext, useContext, useMemo } from "react";
import { useCommandLayer } from "../commands/layers.tsx";
import type { AppState, AppStore, Screen } from "../state/app-state.ts";
import { useAppState, useAppStore } from "./app-slot.tsx";
import { isOverlay, type ScreenDefinition, type ScreenSet } from "./screens.tsx";

/** Where a screen stands on the stack. */
export interface ScreenPlace {
  readonly screen: Screen;
  /** Whether it is on top, so it takes the keys and may hold focus. */
  readonly isTop: boolean;
  /** True while it is on top, for the `enabled` check of bindings of its own. */
  readonly active: ReactiveMatcher;
}

const ScreenContext = createContext<ScreenPlace | null>(null);

export function useScreen(): ScreenPlace {
  const place = useContext(ScreenContext);
  if (place === null) throw new Error("useScreen() is called outside a screen of the stack");
  return place;
}

function whileState(app: AppStore, test: (state: AppState) => boolean): ReactiveMatcher {
  return reactiveMatcherFromStore(app.subscribe, app.getState, test);
}

/** `screen.back` is bound while there is a screen to go back to. */
function BackLayer({ app }: { app: AppStore }) {
  const active = useMemo(() => whileState(app, (state) => state.screens.length > 1), [app]);
  useCommandLayer("stack", { active });
  return null;
}

function Entry(props: {
  app: AppStore;
  screen: Screen;
  definition: ScreenDefinition;
  depth: number;
  shown: boolean;
  isTop: boolean;
}) {
  const { app, screen, definition, depth, shown, isTop } = props;
  const active = useMemo(
    () => whileState(app, (state) => state.screens.at(-1)?.id === screen.id),
    [app, screen.id],
  );
  useCommandLayer(definition.layer, { active });
  const place = useMemo(() => ({ screen, isTop, active }), [screen, isTop, active]);
  const { Component } = definition;
  return (
    <box
      position="absolute"
      top={0}
      left={0}
      width="100%"
      height="100%"
      zIndex={depth}
      visible={shown}
      overflow="hidden"
    >
      <ScreenContext value={place}>
        <Component />
      </ScreenContext>
    </box>
  );
}

/**
 * The page area: every screen of the stack stays mounted, so a covered one keeps its state. The
 * top page and the overlays over it are drawn; the pages below it are hidden.
 */
export function ScreenStack({ screens }: { screens: ScreenSet }) {
  const app = useAppStore();
  const stack = useAppState()?.screens ?? [];
  const lowestShown = Math.max(
    0,
    stack.findLastIndex((screen) => !isOverlay(screens[screen.kind])),
  );
  return (
    <box flexGrow={1} flexBasis={0} position="relative" overflow="hidden">
      {app === undefined ? null : <BackLayer app={app} />}
      {app === undefined
        ? null
        : stack.map((screen, index) => (
            <Entry
              key={screen.id}
              app={app}
              screen={screen}
              definition={screens[screen.kind]}
              depth={index + 1}
              shown={index >= lowestShown}
              isTop={index === stack.length - 1}
            />
          ))}
    </box>
  );
}
