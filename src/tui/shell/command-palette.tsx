import type { BoxRenderable } from "@opentui/core";
import { useEffect, useMemo, useRef } from "react";
import type { AvailableCommand } from "../commands/available.ts";
import { useCommandContext } from "../commands/layers.tsx";
import { useColours } from "../theme.tsx";
import { useLatest } from "../widgets/controls.ts";
import { lineWidth } from "../widgets/cut.ts";
import { Palette } from "../widgets/palette.tsx";
import { Line } from "../widgets/text.tsx";
import { useAppStore } from "./app-slot.tsx";
import { commandListOf } from "./command-lists.ts";
import { useScreen } from "./screen-place.tsx";

const texts = (command: AvailableCommand) => [command.spec.title, command.spec.id];
const idOf = (command: AvailableCommand) => command.spec.id;

/**
 * The `palette` screen: the commands that could run when it opened, each with its key. `enter`
 * closes it, then runs the chosen command on the screen that was under it.
 */
export function CommandPaletteScreen() {
  const app = useAppStore();
  const context = useCommandContext();
  const colours = useColours();
  const { screen, isTop, active } = useScreen();
  const commands = app === undefined ? undefined : commandListOf(app, screen.id);
  const keyWidth = useMemo(
    () => Math.max(0, ...(commands ?? []).map((command) => lineWidth(command.keys[0] ?? ""))),
    [commands],
  );
  const area = useRef<BoxRenderable | null>(null);
  const chosen = useRef<AvailableCommand | undefined>(undefined);
  const latestContext = useLatest(context);
  // While the palette's field is mounted it holds focus, which turns off every layer but the field
  // layers: the chosen command runs once the palette has gone and the screen below has focus again.
  useEffect(
    () => () => {
      const command = chosen.current;
      chosen.current = undefined;
      command?.spec.run(latestContext.current);
    },
    [latestContext],
  );
  if (app === undefined || commands === undefined) return null;

  const close = () => {
    if (app.getState().screens.at(-1)?.id !== screen.id) return false;
    // A removed field keeps focus until the renderer destroys it, after the effects have run.
    const { renderer } = latestContext.current;
    for (let at = renderer.currentFocusedRenderable; at !== null; at = at.parent) {
      if (at === area.current) {
        renderer.currentFocusedRenderable?.blur();
        break;
      }
    }
    app.actions.popScreen();
    return true;
  };
  return (
    <box ref={area} width="100%" height="100%" alignItems="center" paddingTop={1}>
      <Palette
        title="Commands"
        placeholder="Type a command"
        empty="No command matches"
        items={commands}
        itemKey={idOf}
        texts={texts}
        renderItem={(command) => (
          <>
            <Line grow>{command.spec.title}</Line>
            <Line width={keyWidth + 1} align="right" fg={colours.mutedText}>
              {command.keys[0] ?? ""}
            </Line>
          </>
        )}
        focused={isTop}
        active={active}
        onChoose={(command) => {
          chosen.current = command;
          if (!close()) chosen.current = undefined;
        }}
        onCancel={close}
      />
    </box>
  );
}
