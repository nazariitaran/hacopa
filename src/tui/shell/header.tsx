import type { PlainScreenKind, ScreenKind } from "../state/app-state.ts";
import { useColours } from "../theme.tsx";
import { oneLine } from "../widgets/cut.ts";
import { Line } from "../widgets/text.tsx";
import { useAppState, useAppStore } from "./app-slot.tsx";
import { isOverlay, type ScreenSet } from "./screens.tsx";

/**
 * The open project's name and a tab per page; the page on show is selected, and a click opens one.
 * With no project open there is no page to open, so there are no tabs.
 */
export function Header({ screens }: { screens: ScreenSet }) {
  const colours = useColours();
  const app = useAppStore();
  const state = useAppState();
  const name = state?.project?.name;
  const showing = state?.screens.findLast((screen) => !isOverlay(screens[screen.kind]))?.kind;
  const tabs =
    name === undefined
      ? []
      : (Object.keys(screens) as ScreenKind[]).filter(
          (kind): kind is PlainScreenKind =>
            kind !== "ticket" && kind !== "milestone" && screens[kind].tab === true,
        );
  return (
    <box flexDirection="row" flexShrink={0} height={1} gap={1} overflow="hidden">
      {name === undefined ? null : (
        // A name too long for the row gives up its cells to the tabs and ends in an ellipsis.
        <Line fg={colours.accent} width={Bun.stringWidth(oneLine(name))} shrink>
          {name}
        </Line>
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
            <Line
              fg={selected ? colours.text : colours.mutedText}
              width={Bun.stringWidth(screens[kind].title) + 2}
            >
              {` ${screens[kind].title} `}
            </Line>
          </box>
        );
      })}
    </box>
  );
}
