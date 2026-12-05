// The shell frame over demo screens, for checking the screen stack by hand: `p` pushes a page of 100
// rows, `o` an overlay in the middle of the page area, `escape` closes the top one, `q` quits.
// It runs against a new temporary data folder.
// Usage: bun scripts/screen-stack-demo.tsx
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCliRenderer } from "@opentui/core";
import { KeymapProvider } from "@opentui/keymap/react";
import { createRoot } from "@opentui/react";
import { createLogger } from "../src/log/logger.ts";
import { APP_COMMANDS } from "../src/tui/commands/app-commands.ts";
import { createKeymap } from "../src/tui/commands/keymap.ts";
import { CommandsProvider } from "../src/tui/commands/layers.tsx";
import { type CommandSpec, createCommandRegistry } from "../src/tui/commands/registry.ts";
import { systemClipboard } from "../src/tui/editing/clipboard.ts";
import { RootFrame } from "../src/tui/root-frame.tsx";
import { AppSlotProvider, createAppSlot } from "../src/tui/shell/app-slot.tsx";
import { useScreen } from "../src/tui/shell/screen-place.tsx";
import { APP_SCREENS, type ScreenSet } from "../src/tui/shell/screens.tsx";
import { createAppStore } from "../src/tui/state/app-state.ts";
import {
  createLookStore,
  LookProvider,
  rendererColours,
  startLook,
  useColours,
} from "../src/tui/theme.tsx";

const home = mkdtempSync(join(tmpdir(), "hacopa-demo-"));
const env = { HACOPA_HOME: home };
const log = createLogger({ folder: join(home, "logs"), front: "tui" });
const app = createAppStore({ log, env });
app.actions.pushScreen("tickets");

function RowsPage() {
  const colours = useColours();
  const { screen } = useScreen();
  return (
    <scrollbox flexGrow={1} flexBasis={0}>
      {Array.from({ length: 100 }, (_, row) => (
        <text
          // biome-ignore lint/suspicious/noArrayIndexKey: the rows are fixed.
          key={row}
          fg={colours.text}
          content={`page ${screen.id}, row ${row + 1} ${"·".repeat(60)}`}
        />
      ))}
    </scrollbox>
  );
}

function MiddleOverlay() {
  const colours = useColours();
  const { screen } = useScreen();
  return (
    <box
      position="absolute"
      top="25%"
      left="25%"
      width="50%"
      height="50%"
      border
      borderColor={colours.focus}
      backgroundColor={colours.surface}
    >
      <text fg={colours.text} content={`overlay ${screen.id}: escape closes it`} />
    </box>
  );
}

const SCREENS: ScreenSet = {
  tickets: { title: "Page", layer: "page:demo", tab: true, Component: RowsPage },
  docs: { title: "Overlay", layer: "overlay:demo", Component: MiddleOverlay },
  inbox: { ...APP_SCREENS.inbox, tab: false },
  milestones: { ...APP_SCREENS.milestones, tab: false },
  milestone: APP_SCREENS.milestone,
  plans: { ...APP_SCREENS.plans, tab: false },
  plan: APP_SCREENS.plan,
  "plan-form": APP_SCREENS["plan-form"],
  description: APP_SCREENS.description,
  diagram: APP_SCREENS.diagram,
  "diagram-source": APP_SCREENS["diagram-source"],
  start: APP_SCREENS.start,
  dialog: APP_SCREENS.dialog,
  palette: APP_SCREENS.palette,
  help: APP_SCREENS.help,
  settings: APP_SCREENS.settings,
  ticket: APP_SCREENS.ticket,
  "ticket-form": APP_SCREENS["ticket-form"],
  doc: APP_SCREENS.doc,
  "doc-editor": APP_SCREENS["doc-editor"],
  syntax: APP_SCREENS.syntax,
};

const renderer = await createCliRenderer({
  exitOnCtrlC: false,
  consoleMode: "disabled",
  openConsoleOnError: false,
  autoFocus: false,
  useMouse: true,
  ...rendererColours(startLook(env)),
});

const COMMANDS: readonly CommandSpec[] = [
  ...APP_COMMANDS,
  {
    id: "demo.page",
    title: "Page",
    layer: "global",
    keys: ["p"],
    run: () => app.actions.pushScreen("tickets"),
  },
  {
    id: "demo.overlay",
    title: "Overlay",
    layer: "global",
    keys: ["o"],
    run: () => app.actions.pushScreen("docs"),
  },
];

const keymap = createKeymap(renderer);
const registry = createCommandRegistry({ commands: COMMANDS, keyBindings: {}, keymap });
const slot = createAppSlot(app);
const looks = createLookStore(startLook(env), renderer);
const context = {
  renderer,
  app: () => app,
  quit: () => {
    renderer.destroy();
  },
  clipboard: systemClipboard(renderer),
};
void renderer.closed.then(() => process.exit(0));

createRoot(renderer).render(
  <KeymapProvider keymap={keymap}>
    <LookProvider store={looks}>
      <AppSlotProvider slot={slot}>
        <CommandsProvider registry={registry} context={context}>
          <RootFrame screens={SCREENS} />
        </CommandsProvider>
      </AppSlotProvider>
    </LookProvider>
  </KeymapProvider>,
);
