import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CliRenderer } from "@opentui/core";
import type { TestRendererOptions } from "@opentui/core/testing";
import { KeymapProvider } from "@opentui/keymap/react";
import { useRenderer } from "@opentui/react";
import { type ReactNode, useMemo } from "react";
import { createLogger, type Logger } from "../../../src/log/logger.ts";
import { APP_COMMANDS } from "../../../src/tui/commands/app-commands.ts";
import {
  type AppKeymap,
  createKeymap,
  type HostOverrides,
} from "../../../src/tui/commands/keymap.ts";
import { CommandsProvider } from "../../../src/tui/commands/layers.tsx";
import {
  keyBindingNotice,
  logKeyBindingProblems,
  showKeyBindingNotice,
  userKeyBindings,
} from "../../../src/tui/commands/problems.ts";
import {
  type CommandContext,
  type CommandRegistry,
  type CommandSpec,
  createCommandRegistry,
} from "../../../src/tui/commands/registry.ts";
import { EditingKeysProvider } from "../../../src/tui/editing/field.tsx";
import type { EditingFamily } from "../../../src/tui/editing/keys.ts";
import { SelectionClipboard } from "../../../src/tui/editing/selection.tsx";
import { RootFrame } from "../../../src/tui/root-frame.tsx";
import { type AppSlot, AppSlotProvider, createAppSlot } from "../../../src/tui/shell/app-slot.tsx";
import type { ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { type AppStore, createAppStore } from "../../../src/tui/state/app-state.ts";
import { createLookStore, LookProvider } from "../../../src/tui/theme.tsx";
import type { CodeHighlighter } from "../../../src/tui/widgets/markdown/highlighter.ts";
import { HighlighterProvider } from "../../../src/tui/widgets/markdown/highlighter-context.tsx";
import { freshHome } from "../../workspace.ts";
import {
  DARK_LOOK,
  type MemoryClipboard,
  type Mounted,
  memoryClipboard,
  withLook,
} from "../render.ts";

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
  /** Written to `settings.json` in a data folder of the test's own. */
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
  /** Colours the readers' code blocks; they draw plain without one. */
  highlighter?: CodeHighlighter;
  children?: ReactNode;
}

interface Made {
  keymap?: AppKeymap;
  registry?: CommandRegistry;
}

interface Built {
  keymap: AppKeymap;
  registry: CommandRegistry;
  context: CommandContext;
}

function Root({
  build,
  family,
  slot,
  screens,
  highlighter,
  children,
}: {
  build: (renderer: CliRenderer) => Built;
  family: EditingFamily;
  slot: AppSlot;
  screens?: ScreenSet;
  highlighter?: CodeHighlighter | undefined;
  children?: ReactNode;
}) {
  const renderer = useRenderer();
  const { keymap, registry, context } = useMemo(() => build(renderer), [build, renderer]);
  return (
    <KeymapProvider keymap={keymap}>
      <AppSlotProvider slot={slot}>
        <CommandsProvider registry={registry} context={context}>
          <EditingKeysProvider family={family}>
            <HighlighterProvider highlighter={highlighter}>
              <SelectionClipboard />
              {children}
              <RootFrame {...(screens === undefined ? {} : { screens })} />
            </HighlighterProvider>
          </EditingKeysProvider>
        </CommandsProvider>
      </AppSlotProvider>
    </KeymapProvider>
  );
}

/** The keymap and the app's commands with their default keys, for a test that draws the root frame. */
export function WithCommands({ children }: { children?: ReactNode }) {
  const renderer = useRenderer();
  const built = useMemo(() => {
    const keymap = createKeymap(renderer);
    const registry = createCommandRegistry({ commands: APP_COMMANDS, keyBindings: {}, keymap });
    const context: CommandContext = {
      renderer,
      app: () => undefined,
      quit: () => {},
      clipboard: memoryClipboard().appClipboard,
    };
    return { keymap, registry, context, slot: createAppSlot() };
  }, [renderer]);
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
  if (options.settings !== undefined) {
    writeFileSync(join(home, "settings.json"), JSON.stringify(options.settings));
  }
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
  const keyBindings = userKeyBindings(env);
  const made: Made = {};
  const build = (renderer: CliRenderer) => {
    const keymap = createKeymap(renderer, options.host);
    const registry = createCommandRegistry({
      commands: options.commands ?? APP_COMMANDS,
      keyBindings,
      keymap,
    });
    logKeyBindingProblems(log, registry.problems);
    const context: CommandContext = {
      renderer,
      app: () => app,
      quit: () => void ran.push("quit"),
      clipboard: clipboard.appClipboard,
    };
    made.keymap = keymap;
    made.registry = registry;
    return { keymap, registry, context };
  };

  const slot = createAppSlot(app);
  const root = (
    <Root
      build={build}
      family={options.editingKeys ?? "mac"}
      slot={slot}
      highlighter={options.highlighter}
      {...(options.screens === undefined ? {} : { screens: options.screens })}
    >
      {options.children}
    </Root>
  );
  const looks = createLookStore(DARK_LOOK, { setBackgroundColor() {} });
  if (options.followLook === true) looks.follow(app);
  const setup = await mount(
    options.followLook === true ? (
      <LookProvider store={looks}>{root}</LookProvider>
    ) : (
      withLook(root)
    ),
    options.renderer,
  );
  // useBindings registers its layer in an effect; this frame shows the hints.
  await setup.renderOnce();
  const { keymap, registry } = made;
  if (keymap === undefined || registry === undefined) throw new Error("the root did not render");
  showKeyBindingNotice(app, keyBindingNotice(registry.problems));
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
