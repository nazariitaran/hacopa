import { useMemo, useState } from "react";
import { type AvailableCommand, byLayer } from "../commands/available.ts";
import { useColours } from "../theme.tsx";
import { lineWidth } from "../widgets/cut.ts";
import { List } from "../widgets/list.tsx";
import type { RowKey } from "../widgets/rows.tsx";
import { Line } from "../widgets/text.tsx";
import { useAppStore } from "./app-slot.tsx";
import { commandListOf } from "./command-lists.ts";
import { useScreen } from "./screen-place.tsx";

export const HELP_WIDTH = 60;

type HelpRow =
  | { readonly key: string; readonly heading: string }
  | { readonly key: string; readonly keys: string; readonly title: string };

/**
 * A heading per layer, the top layer first, then its commands with every key that runs each. A
 * command whose every key a higher layer took is left out: no key runs it from here, and the palette
 * still lists it.
 */
export function helpRows(commands: readonly AvailableCommand[]): HelpRow[] {
  return byLayer(commands.filter((command) => !command.keysTaken)).flatMap((group) => [
    { key: `layer ${group.layer}`, heading: group.title },
    ...group.commands.map(({ spec, keys }) => ({
      key: spec.id,
      // A command with no key runs from the palette.
      keys: keys.length === 0 ? "palette" : keys.join(", "),
      title: spec.title,
    })),
  ]);
}

/** The `help` screen: the keys that worked when it opened, grouped by layer. */
export function HelpScreen() {
  const app = useAppStore();
  const colours = useColours();
  const { screen, isTop, active } = useScreen();
  const commands = app === undefined ? undefined : commandListOf(app, screen.id);
  const rows = useMemo(() => helpRows(commands ?? []), [commands]);
  const keyWidth = useMemo(
    () => Math.max(0, ...rows.map((row) => ("keys" in row ? lineWidth(row.keys) : 0))),
    [rows],
  );
  const [cursor, setCursor] = useState<RowKey | undefined>(undefined);
  if (commands === undefined) return null;
  return (
    <box width="100%" height="100%" alignItems="center" justifyContent="center">
      <box
        width={HELP_WIDTH}
        maxWidth="100%"
        height={Math.max(1, rows.length) + 2}
        maxHeight="100%"
        backgroundColor={colours.surface}
        flexDirection="column"
      >
        <List
          title="Help"
          empty="No keys"
          items={rows}
          itemKey={(row) => row.key}
          cursor={cursor}
          onCursorChange={setCursor}
          focused={isTop}
          active={active}
          renderItem={(row) =>
            "heading" in row ? (
              <Line grow bold fg={colours.accent}>
                {row.heading}
              </Line>
            ) : (
              <>
                <Line width={keyWidth + 2} fg={colours.mutedText}>
                  {row.keys}
                </Line>
                <Line grow>{row.title}</Line>
              </>
            )
          }
        />
      </box>
    </box>
  );
}
