import { useBindings } from "@opentui/keymap/react";
import { useState } from "react";
import { APP_COMMANDS } from "../../../src/tui/commands/app-commands.ts";
import { LAYER_PRIORITY } from "../../../src/tui/commands/layers.tsx";
import type { CommandSpec } from "../../../src/tui/commands/registry.ts";
import { useScreen } from "../../../src/tui/shell/screen-stack.tsx";
import type { ScreenDefinition, ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { useColours } from "../../../src/tui/theme.tsx";

export const LIST_ROWS = 40;

/** What the screens' commands ran, in order. */
export const ran: string[] = [];

/** `m` in the list's layer and `o` in the dialog's, each recording its id. */
export const SCREEN_COMMANDS: readonly CommandSpec[] = [
  ...APP_COMMANDS,
  { id: "test.mark", title: "Mark", layer: "page:list", keys: ["m"], run: () => ran.push("mark") },
  { id: "test.ok", title: "Ok", layer: "overlay:dialog", keys: ["o"], run: () => ran.push("ok") },
];

/** Rows in a scrollbox, with a cursor that `j` moves down while the screen is on top. */
export function ListScreen() {
  const colours = useColours();
  const { active } = useScreen();
  const [cursor, setCursor] = useState(0);
  useBindings(
    () => ({
      priority: LAYER_PRIORITY.page,
      enabled: active,
      bindings: [{ key: "j", cmd: () => setCursor((row) => Math.min(row + 1, LIST_ROWS - 1)) }],
    }),
    [active],
  );
  return (
    <scrollbox id="list" flexGrow={1} flexBasis={0}>
      {Array.from({ length: LIST_ROWS }, (_, row) => (
        <text
          // biome-ignore lint/suspicious/noArrayIndexKey: the rows are fixed.
          key={row}
          fg={colours.text}
          content={`${row === cursor ? ">" : " "} row ${row + 1}`}
        />
      ))}
    </scrollbox>
  );
}

/** A field that has focus only while its screen is on top. */
export function DraftScreen() {
  const colours = useColours();
  const { isTop } = useScreen();
  const [value, setValue] = useState("");
  return (
    <box>
      <input focused={isTop} value={value} onInput={setValue} />
      <text fg={colours.text} content={`draft=${value}`} />
    </box>
  );
}

export function OtherPage() {
  const colours = useColours();
  return <text fg={colours.text} content="other page" />;
}

/** A bordered page that fills the page area, so the frame shows where the area starts and ends. */
export function FillPage() {
  const colours = useColours();
  return <box border borderColor={colours.border} width="100%" height="100%" />;
}

/** A small box over the screen below, placed by its id so two of them both show. */
export function Dialog() {
  const colours = useColours();
  const { screen } = useScreen();
  return (
    <box
      position="absolute"
      top={3 * (screen.id % 3)}
      left={12}
      width={16}
      height={3}
      border
      borderColor={colours.border}
      backgroundColor={colours.surface}
    >
      <text fg={colours.text} content={`dialog ${screen.id}`} />
    </box>
  );
}

function page(Component: () => React.ReactNode, layer: `page:${string}`): ScreenDefinition {
  return { title: "A", layer, tab: true, Component };
}

const DIALOG: ScreenDefinition = { title: "Dialog", layer: "overlay:dialog", Component: Dialog };

/** The stack's two kinds drawn with test screens: `tickets` is the first, `docs` the second. */
export const LIST_THEN_PAGE: ScreenSet = {
  tickets: page(ListScreen, "page:list"),
  docs: { ...page(OtherPage, "page:other"), title: "B" },
};
export const LIST_THEN_DIALOG: ScreenSet = { tickets: page(ListScreen, "page:list"), docs: DIALOG };
export const DRAFT_THEN_PAGE: ScreenSet = {
  tickets: page(DraftScreen, "page:draft"),
  docs: { ...page(OtherPage, "page:other"), title: "B" },
};
export const FILL_THEN_DIALOG: ScreenSet = { tickets: page(FillPage, "page:fill"), docs: DIALOG };
