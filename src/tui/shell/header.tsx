import { sanitize } from "../../core/sanitize.ts";
import type { ScreenKind } from "../state/app-state.ts";
import { useColours } from "../theme.tsx";
import { useAppState, useAppStore } from "./app-slot.tsx";
import { isOverlay, type ScreenSet } from "./screens.tsx";

/** The project's name and a tab per page; the page on show is selected, and a click opens one. */
export function Header({ screens }: { screens: ScreenSet }) {
  const colours = useColours();
  const app = useAppStore();
  const state = useAppState();
  const name = state?.project?.name;
  const showing = state?.screens.findLast((screen) => !isOverlay(screens[screen.kind]))?.kind;
  const tabs = (Object.keys(screens) as ScreenKind[]).filter((kind) => screens[kind].tab);
  return (
    <box flexDirection="row" flexShrink={0} height={1} gap={1} overflow="hidden">
      {name === undefined ? null : (
        <text fg={colours.accent} wrapMode="none" content={sanitize(name)} />
      )}
      {tabs.map((kind) => {
        const selected = kind === showing;
        return (
          <box
            key={kind}
            flexShrink={0}
            backgroundColor={selected ? colours.selection : colours.background}
            onMouseDown={() => app?.actions.showPage(kind)}
          >
            <text
              fg={selected ? colours.text : colours.mutedText}
              wrapMode="none"
              content={` ${screens[kind].title} `}
            />
          </box>
        );
      })}
    </box>
  );
}
