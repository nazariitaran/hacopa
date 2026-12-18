import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CliRenderer } from "@opentui/core";
import type { TestRendererOptions } from "@opentui/core/testing";
import { KeymapProvider } from "@opentui/keymap/react";
import { useRenderer } from "@opentui/react";
import { type ReactNode, useMemo } from "react";
import { ICONS } from "../../../src/core/icons.ts";
import type { KeyBindings } from "../../../src/core/settings.ts";
import { HACOPA } from "../../../src/core/themes/hacopa.ts";
import { createLogger, type Logger } from "../../../src/log/logger.ts";
import { AppProviders, type AppWiring, createAppWiring } from "../../../src/tui/app-wiring.tsx";
import { APP_COMMANDS } from "../../../src/tui/commands/app-commands.ts";
import {
  type AppKeymap,
  createKeymap,
  type HostOverrides,
} from "../../../src/tui/commands/keymap.ts";
import { CommandsProvider } from "../../../src/tui/commands/layers.tsx";
import {
  type CommandContext,
  type CommandRegistry,
  type CommandSpec,
  createCommandRegistry,
} from "../../../src/tui/commands/registry.ts";
import type { EditingFamily } from "../../../src/tui/editing/keys.ts";
import { RootFrame } from "../../../src/tui/root-frame.tsx";
import { type AppSlot, AppSlotProvider, createAppSlot } from "../../../src/tui/shell/app-slot.tsx";
import type { ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { type AppStore, createAppStore } from "../../../src/tui/state/app-state.ts";
import { freshHome } from "../../workspace.ts";
import { type MemoryClipboard, type Mounted, memoryClipboard, step } from "../render.ts";

export interface Harness {
  setup: Mounted;
  keymap: AppKeymap;
  registry: CommandRegistry;
  app: AppStore;
  /** What the app's commands did, in order: `quit`, `refresh`. */
  ran: string[];
  /** The clipboard the commands were given. */
  clipboard: MemoryClipboard;
  log: Logger;
  logLines(): Record<string, unknown>[];
}

export interface HarnessOptions {
  host?: HostOverrides;
  /** Written to `settings.json` in a data folder of the test's own, over `icons: "unicode"`. */
  settings?: Record<string, unknown>;
  commands?: readonly CommandSpec[];
  /** What the screen stack draws for each kind; the app's own screens by default. */
  screens?: ScreenSet;
  /** The app state to draw, such as one with a project loaded; a new empty one by default. */
  app?: AppStore;
  renderer?: TestRendererOptions;
  /** An in-memory clipboard, local unless given. */
  clipboard?: MemoryClipboard;
  /** The text fields' editing keys; mac unless given. */
  editingKeys?: EditingFamily;
  /** The look follows the app state, as in the app; the dark look stays otherwise. */
  followLook?: boolean;
  children?: ReactNode;
}

interface Made {
  wiring?: AppWiring;
}

function Root({
  build,
  family,
  slot,
  screens,
  children,
}: {
  build: (renderer: CliRenderer) => AppWiring;
  family: EditingFamily;
  slot: AppSlot;
  screens?: ScreenSet;
  children?: ReactNode;
}) {
  const renderer = useRenderer();
  const wiring = useMemo(() => build(renderer), [build, renderer]);
  return (
    <AppProviders wiring={wiring} slot={slot} family={family}>
      {children}
      <RootFrame {...(screens === undefined ? {} : { screens })} />
    </AppProviders>
  );
}

const EMPTY_KEY_BINDINGS: KeyBindings = {};

/** The keymap and the app's commands with their default keys (or overrides), for widget tests. */
export function WithCommands({
  children,
  keyBindings = EMPTY_KEY_BINDINGS,
}: {
  children?: ReactNode;
  keyBindings?: KeyBindings;
}) {
  const renderer = useRenderer();
  const built = useMemo(() => {
    const keymap = createKeymap(renderer);
    const registry = createCommandRegistry({ commands: APP_COMMANDS, keyBindings, keymap });
    const context: CommandContext = {
      renderer,
      app: () => undefined,
      quit: () => {},
      clipboard: memoryClipboard().appClipboard,
    };
    return { keymap, registry, context, slot: createAppSlot() };
  }, [renderer, keyBindings]);
  return (
    <KeymapProvider keymap={built.keymap}>
      <AppSlotProvider slot={built.slot}>
        <CommandsProvider registry={built.registry} context={built.context}>
          {children}
        </CommandsProvider>
      </AppSlotProvider>
    </KeymapProvider>
  );
}

type Mount = (node: ReactNode, options?: TestRendererOptions) => Promise<Mounted>;

/** The app's keymap, registry and root frame as `runTui` wires them, with spies for quit and refresh. */
export async function mountApp(mount: Mount, options: HarnessOptions = {}): Promise<Harness> {
  const home = freshHome();
  writeFileSync(
    join(home, "settings.json"),
    JSON.stringify({ icons: "unicode", ...options.settings }),
  );
  const env = { ...process.env, HACOPA_HOME: home };
  const log = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "tui" });
  const ran: string[] = [];
  const clipboard = options.clipboard ?? memoryClipboard();
  const store = options.app ?? createAppStore({ log, env });
  const app: AppStore = {
    ...store,
    actions: {
      ...store.actions,
      refresh() {
        ran.push("refresh");
        return store.actions.refresh();
      },
    },
  };
  const slot = createAppSlot(app);
  const made: Made = {};
  const build = (renderer: CliRenderer) => {
    const wiring = createAppWiring({
      renderer,
      env,
      log,
      slot,
      look: { theme: HACOPA, icons: ICONS.unicode },
      clipboard: clipboard.appClipboard,
      quit: () => void ran.push("quit"),
      commands: options.commands,
      host: options.host,
      setBackgroundColor() {},
      followLook: options.followLook === true,
    });
    made.wiring = wiring;
    return wiring;
  };

  const setup = await mount(
    <Root
      build={build}
      family={options.editingKeys ?? "mac"}
      slot={slot}
      {...(options.screens === undefined ? {} : { screens: options.screens })}
    >
      {options.children}
    </Root>,
    options.renderer,
  );
  const { wiring } = made;
  if (wiring === undefined) throw new Error("the root did not render");
  // Attaching follows the look (when requested), posts any key-binding notice, and flushes effects
  // such as `useBindings` before drawing the frame.
  await step(setup, () => wiring.attach(app));
  const { keymap, registry } = wiring;
  const logLines = () =>
    existsSync(log.file())
      ? readFileSync(log.file(), "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line))
      : [];
  return { setup, keymap, registry, app, ran, clipboard, log, logLines };
}

/** The footer: the frame's last line with text, or the line above a bordered harness's bottom. */
export function footerOf(frame: string): string {
  const lines = frame.split("\n").filter((line) => line.trim() !== "");
  const last = lines.at(-1) ?? "";
  const footer = last.trimStart().startsWith("└") ? (lines.at(-2) ?? "") : last;
  return footer.replace(/│/g, "").trim();
}
