// A screen for trying the editing keys and the clipboard by hand, wired as the app wires them.
// Usage: bun scripts/try-fields.tsx [mac|pc]   (the family; the platform's when not given)
// It reads no settings and no data folder. It writes to and reads the real system clipboard.
// A click on a field gives it focus; escape leaves the field; q or ctrl+c with no field focused quits.
import { type CliRenderer, type CursorChangeEvent, createCliRenderer } from "@opentui/core";
import { KeymapProvider } from "@opentui/keymap/react";
import { createRoot } from "@opentui/react";
import { useState, useSyncExternalStore } from "react";
import { ICONS } from "../src/core/icons.ts";
import { DARK } from "../src/core/themes/dark.ts";
import { APP_COMMANDS } from "../src/tui/commands/app-commands.ts";
import { Footer } from "../src/tui/commands/footer.tsx";
import { createKeymap } from "../src/tui/commands/keymap.ts";
import { CommandsProvider } from "../src/tui/commands/layers.tsx";
import { type CommandSpec, createCommandRegistry } from "../src/tui/commands/registry.ts";
import { type AppClipboard, systemClipboard } from "../src/tui/editing/clipboard.ts";
import { EditingKeysProvider, useTextField } from "../src/tui/editing/field.tsx";
import { type EditingFamily, editingFamily } from "../src/tui/editing/keys.ts";
import { SelectionClipboard } from "../src/tui/editing/selection.tsx";
import { AppSlotProvider, createAppSlot } from "../src/tui/shell/app-slot.tsx";
import { createLookStore, LookProvider, rendererColours, useColours } from "../src/tui/theme.tsx";

const arg = process.argv[2];
const family: EditingFamily =
  arg === "mac" || arg === "pc" ? arg : editingFamily("platform", process.platform);

type Focus = "input" | "textarea" | null;

/** What the screen shows besides the fields, outside React so commands can change it. */
function createStatus() {
  let state = { focus: "input" as Focus, clipboard: "nothing yet", submits: 0 };
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(change: Partial<typeof state>) {
      state = { ...state, ...change };
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
const status = createStatus();

/** The system clipboard, with each result shown on the screen. */
function shown(clipboard: AppClipboard): AppClipboard {
  return {
    async copy(text) {
      const copied = await clipboard.copy(text);
      status.set({ clipboard: `${copied ? "copied" : "copy failed"}: ${JSON.stringify(text)}` });
      return copied;
    },
    async read() {
      const read = await clipboard.read();
      status.set({
        clipboard: read.status === "text" ? `read: ${JSON.stringify(read.text)}` : read.status,
      });
      return read;
    },
    dispose: () => clipboard.dispose(),
  };
}

const LEAVE: CommandSpec = {
  id: "try.leave",
  title: "Leave field",
  layer: "field:text",
  keys: ["escape"],
  run: () => status.set({ focus: null }),
};

function Screen() {
  const colours = useColours();
  const state = useSyncExternalStore(status.subscribe, status.get);
  const input = useTextField("input");
  const textarea = useTextField("textarea");
  const [cursor, setCursor] = useState("row 0, col 0");
  const onCursor = (event: CursorChangeEvent) =>
    setCursor(`row ${event.line}, col ${event.visualColumn}`);
  return (
    <box flexDirection="column" padding={1} gap={1} flexGrow={1}>
      <text fg={colours.accent} content={`Editing keys: the ${family} family`} />
      <text fg={colours.text} content="Select this line with the mouse: 日本語 and café." />
      <box flexDirection="column">
        <text fg={colours.mutedText} content={`Input (enter submits; submits: ${state.submits})`} />
        <box border borderColor={state.focus === "input" ? colours.focus : colours.border}>
          <input
            ref={input.ref}
            keyBindings={input.keyBindings}
            focused={state.focus === "input"}
            value="one two three"
            textColor={colours.text}
            focusedTextColor={colours.text}
            onSubmit={() => status.set({ submits: status.get().submits + 1 })}
            onMouseDown={() => status.set({ focus: "input" })}
          />
        </box>
      </box>
      <box flexDirection="column">
        <text fg={colours.mutedText} content={`Text area (cursor ${cursor})`} />
        <box border borderColor={state.focus === "textarea" ? colours.focus : colours.border}>
          <textarea
            ref={textarea.ref}
            keyBindings={textarea.keyBindings}
            focused={state.focus === "textarea"}
            initialValue={"first line of the text area\nsecond line, with more words\nthird"}
            height={4}
            textColor={colours.text}
            focusedTextColor={colours.text}
            onCursorChange={onCursor}
            onMouseDown={() => status.set({ focus: "textarea" })}
          />
        </box>
      </box>
      <text fg={colours.text} content={`Clipboard: ${state.clipboard}`} />
      <box flexGrow={1} />
      <Footer />
    </box>
  );
}

function start(renderer: CliRenderer) {
  const look = { theme: DARK, icons: ICONS.unicode };
  const keymap = createKeymap(renderer);
  const registry = createCommandRegistry({
    commands: [...APP_COMMANDS, LEAVE],
    keyBindings: {},
    keymap,
  });
  const clipboard = shown(systemClipboard(renderer));
  const context = {
    renderer,
    app: () => undefined,
    quit: () => renderer.destroy(),
    clipboard,
  };
  renderer.closed.then(() => clipboard.dispose()).finally(() => process.exit(0));
  createRoot(renderer).render(
    <KeymapProvider keymap={keymap}>
      <LookProvider store={createLookStore(look, renderer)}>
        <AppSlotProvider slot={createAppSlot()}>
          <CommandsProvider registry={registry} context={context}>
            <EditingKeysProvider family={family}>
              <SelectionClipboard />
              <Screen />
            </EditingKeysProvider>
          </CommandsProvider>
        </AppSlotProvider>
      </LookProvider>
    </KeymapProvider>,
  );
}

delete process.env.DEV;
process.stdout.write("\x1b[?1049h");
start(
  await createCliRenderer({
    exitOnCtrlC: false,
    consoleMode: "disabled",
    autoFocus: false,
    useMouse: true,
    ...rendererColours({ theme: DARK, icons: ICONS.unicode }),
  }),
);
