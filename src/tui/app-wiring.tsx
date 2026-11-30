import type { CliRenderer } from "@opentui/core";
import { KeymapProvider } from "@opentui/keymap/react";
import type { ReactNode } from "react";
import type { Logger } from "../log/logger.ts";
import { APP_COMMANDS } from "./commands/app-commands.ts";
import { type AppKeymap, createKeymap, type HostOverrides } from "./commands/keymap.ts";
import { CommandsProvider } from "./commands/layers.tsx";
import {
  keyBindingNotice,
  logKeyBindingProblems,
  showKeyBindingNotice,
  userKeyBindings,
} from "./commands/problems.ts";
import {
  type CommandContext,
  type CommandRegistry,
  type CommandSpec,
  createCommandRegistry,
} from "./commands/registry.ts";
import { logKeymapDiagnostics } from "./console.ts";
import type { AppClipboard } from "./editing/clipboard.ts";
import { EditingKeysProvider } from "./editing/field.tsx";
import type { EditingFamily } from "./editing/keys.ts";
import { SelectionClipboard } from "./editing/selection.tsx";
import { type AppSlot, AppSlotProvider } from "./shell/app-slot.tsx";
import type { AppStore } from "./state/app-state.ts";
import { createLookStore, type Look, LookProvider, type LookStore } from "./theme.tsx";

type Env = Readonly<Record<string, string | undefined>>;

export interface AppWiringOptions {
  readonly renderer: CliRenderer;
  readonly env: Env;
  readonly log: Logger;
  readonly slot: AppSlot;
  readonly look: Look;
  readonly clipboard: AppClipboard;
  readonly quit: () => void;
  readonly commands?: readonly CommandSpec[] | undefined;
  readonly host?: HostOverrides | undefined;
  readonly setBackgroundColor?: ((colour: string) => void) | undefined;
  readonly followLook?: boolean | undefined;
}

export interface AppWiring {
  readonly looks: LookStore;
  readonly keymap: AppKeymap;
  readonly registry: CommandRegistry;
  readonly commandContext: CommandContext;
  /** Fills the slot, follows the app's look (unless disabled), and shows any key-binding notice. */
  attach(app: AppStore): void;
}

/** Wires the look store, keymap, command registry and diagnostics shared by `runTui` and tests. */
export function createAppWiring(options: AppWiringOptions): AppWiring {
  const { renderer, env, log, slot, look, clipboard, quit } = options;
  const looks = createLookStore(look, {
    setBackgroundColor:
      options.setBackgroundColor ?? ((colour) => renderer.setBackgroundColor(colour)),
  });
  const keymap = createKeymap(renderer, options.host);
  logKeymapDiagnostics(keymap, log);
  const keyBindings = userKeyBindings(env);
  const registry = createCommandRegistry({
    commands: options.commands ?? APP_COMMANDS,
    keyBindings,
    keymap,
  });
  logKeyBindingProblems(log, registry.problems);
  const commandContext: CommandContext = {
    renderer,
    app: () => slot.get(),
    quit,
    clipboard,
  };
  return {
    looks,
    keymap,
    registry,
    commandContext,
    attach(app) {
      slot.fill(app);
      if (options.followLook !== false) looks.follow(app);
      showKeyBindingNotice(app, keyBindingNotice(registry.problems));
    },
  };
}

/** The provider stack around the root frame, shared by `runTui` and tests. */
export function AppProviders({
  wiring,
  slot,
  family,
  after,
  children,
}: {
  wiring: AppWiring;
  slot: AppSlot;
  family: EditingFamily;
  after?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <KeymapProvider keymap={wiring.keymap}>
      <LookProvider store={wiring.looks}>
        <AppSlotProvider slot={slot}>
          <CommandsProvider registry={wiring.registry} context={wiring.commandContext}>
            <EditingKeysProvider family={family}>
              <SelectionClipboard />
              {children}
            </EditingKeysProvider>
            {after}
          </CommandsProvider>
        </AppSlotProvider>
      </LookProvider>
    </KeymapProvider>
  );
}
