import { writeSync } from "node:fs";
import { type CliRenderer, createCliRenderer } from "@opentui/core";
import { KeymapProvider } from "@opentui/keymap/react";
import { createRoot } from "@opentui/react";
import { HacopaError } from "../core/errors.ts";
import { createLogger, type Logger, type SignalName } from "../log/logger.ts";
import { logFolder } from "../service/logs.ts";
import type { Project, ProjectHandle } from "../service/projects.ts";
import { APP_COMMANDS } from "./commands/app-commands.ts";
import { createKeymap } from "./commands/keymap.ts";
import { CommandsProvider } from "./commands/layers.tsx";
import {
  keyBindingNotice,
  logKeyBindingProblems,
  showKeyBindingNotice,
  userKeyBindings,
} from "./commands/problems.ts";
import { createCommandRegistry } from "./commands/registry.ts";
import { captureConsole, logKeymapDiagnostics } from "./console.ts";
import { type AppClipboard, systemClipboard } from "./editing/clipboard.ts";
import { EditingKeysProvider } from "./editing/field.tsx";
import { userEditingFamily } from "./editing/keys.ts";
import { SelectionClipboard } from "./editing/selection.tsx";
import { ErrorBoundary } from "./error-boundary.tsx";
import { RootFrame } from "./root-frame.tsx";
import { AppSlotProvider, createAppSlot } from "./shell/app-slot.tsx";
import type { AppStore } from "./state/app-state.ts";
import { TestCrash, testCrashMode } from "./test-crash.tsx";
import { createLookStore, LookProvider, rendererColours, startLook } from "./theme.tsx";

type Env = Readonly<Record<string, string | undefined>>;

const SIGNAL_NUMBERS: Record<SignalName, number> = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 };

// OpenTUI writes its terminal queries before it enters the alternate screen, and a terminal that does
// not understand one prints it; entering first keeps them off the main screen. OpenTUI empties the
// title on exit, so the title waits on the terminal's title stack.
const SAVE_TITLE = "\x1b[22;0t";
const RESTORE_TITLE = "\x1b[23;0t";
const ENTER_ALTERNATE = "\x1b[?1049h";
const LEAVE_ALTERNATE = "\x1b[?1049l";

type Ending = { kind: "quit" } | { kind: "signal"; signal: SignalName } | { kind: "crash" };
const QUIT: Ending = { kind: "quit" };
const CRASH: Ending = { kind: "crash" };

function write(fd: 1 | 2, text: string): void {
  try {
    writeSync(fd, text);
  } catch {}
}

function exitCodeOf(ending: Ending): number {
  if (ending.kind === "signal") return 128 + SIGNAL_NUMBERS[ending.signal];
  return ending.kind === "crash" ? 1 : 0;
}

function tuiLogger(env: Env): Logger {
  try {
    return createLogger({ folder: logFolder(env), front: "tui" });
  } catch (error) {
    const message = error instanceof HacopaError ? error.message : "the data folder is unusable";
    write(2, `hacopa: ${message}\n`);
    process.exit(1);
  }
}

/**
 * The app state, with the working directory's project loaded when one resolves. It imports the state
 * and the project service itself, so they stay out of the start-up when it runs after the first frame.
 */
export async function openAppState(
  place: { readonly cwd: string; readonly env: Env },
  log: Logger,
): Promise<AppStore> {
  const [{ createAppStore }, { openProject, resolveProject }] = await Promise.all([
    import("./state/app-state.ts"),
    import("../service/projects.ts"),
  ]);
  const app = createAppStore({ log, env: place.env });
  let project: Project;
  try {
    project = resolveProject(place);
  } catch (error) {
    if (!(error instanceof HacopaError && error.code === "no-project")) {
      app.actions.showError(error);
    }
    return app;
  }
  log.setProject(project.id);
  let handle: ProjectHandle;
  try {
    handle = await openProject(project, place.env);
  } catch (error) {
    app.actions.showError(error);
    log.setProject(null);
    return app;
  }
  if (!(await app.actions.load(handle))) await handle.close();
  return app;
}

/** Closes the open project's handle; a failure to close is left to the process exit. */
async function closeProject(app: AppStore | undefined): Promise<void> {
  try {
    await app?.getState().project?.handle.close();
  } catch {}
}

/** Stops the host clipboard service when a copy or paste started it; a failure is left to the exit. */
async function closeClipboard(clipboard: AppClipboard | undefined): Promise<void> {
  try {
    await clipboard?.dispose();
  } catch {}
}

/** Runs the TUI until it quits, is signalled or crashes; each way ends the process. */
export async function runTui(env: Env = process.env): Promise<void> {
  const started = performance.now();
  const log = tuiLogger(env);
  log.info("tui.start");
  captureConsole(log);

  let renderer: CliRenderer | undefined;
  let ending: Ending | undefined;
  let exiting = false;
  let clipboard: AppClipboard | undefined;
  const slot = createAppSlot();

  function exit(final: Ending): never {
    const exitCode = exitCodeOf(final);
    if (!exiting) {
      exiting = true;
      write(1, RESTORE_TITLE);
      log.info("tui.exit", {
        durationMs: Math.round((performance.now() - started) * 100) / 100,
        exitCode,
        ...(final.kind === "signal" ? { signal: final.signal } : {}),
      });
      if (final.kind === "crash") {
        write(2, `hacopa: an unexpected error stopped the app; see ${log.file()}\n`);
      }
    }
    process.exit(exitCode);
  }

  // With no renderer to restore the terminal, hacopa undoes what it wrote itself.
  function exitWithoutRenderer(final: Ending): never {
    write(1, LEAVE_ALTERNATE);
    exit(final);
  }

  function stop(active: CliRenderer): void {
    try {
      active.destroy();
    } catch (error) {
      log.logError("tui.crash", error);
      exitWithoutRenderer(CRASH);
    }
  }

  // An ending while the renderer starts waits for it, so OpenTUI restores what it set up; a second
  // one does not wait.
  function end(next: Ending): void {
    if (ending === undefined) {
      ending = next;
      if (renderer !== undefined) stop(renderer);
    } else if (renderer === undefined) {
      exitWithoutRenderer(ending);
    }
  }

  function crash(error: unknown): void {
    log.logError("tui.crash", error);
    end(CRASH);
  }

  // OpenTUI also listens for these signals and restores the terminal; hacopa sets the exit code.
  for (const signal of Object.keys(SIGNAL_NUMBERS) as SignalName[]) {
    process.on(signal, () => end({ kind: "signal", signal }));
  }
  process.on("uncaughtException", crash);
  process.on("unhandledRejection", crash);

  const look = startLook(env);
  write(1, SAVE_TITLE + ENTER_ALTERNATE);
  try {
    renderer = await createCliRenderer({
      exitOnCtrlC: false,
      consoleMode: "disabled",
      openConsoleOnError: false,
      autoFocus: false,
      useMouse: true,
      ...rendererColours(look),
    });
  } catch (error) {
    log.logError("tui.crash", error);
    exitWithoutRenderer(ending ?? CRASH);
  }

  renderer.closed.then(
    () =>
      Promise.all([closeProject(slot.get()), closeClipboard(clipboard)]).then(() =>
        exit(ending ?? QUIT),
      ),
    (error: unknown) => {
      log.logError("tui.crash", error);
      exitWithoutRenderer(CRASH);
    },
  );

  if (ending !== undefined) {
    stop(renderer);
    return;
  }

  try {
    const active = renderer;
    const looks = createLookStore(look, active);
    const keymap = createKeymap(active);
    logKeymapDiagnostics(keymap, log);
    const keyBindings = userKeyBindings(env);
    const registry = createCommandRegistry({ commands: APP_COMMANDS, keyBindings, keymap });
    logKeyBindingProblems(log, registry.problems);
    clipboard = systemClipboard(active);
    const commandContext = {
      renderer: active,
      app: () => slot.get(),
      quit: () => end(QUIT),
      clipboard,
    };
    const family = userEditingFamily(env);
    active.once("frame", () => {
      log.prune();
      openAppState({ cwd: process.cwd(), env }, log).then(async (opened) => {
        if (ending !== undefined) return closeProject(opened);
        slot.fill(opened);
        looks.follow(opened);
        showKeyBindingNotice(opened, keyBindingNotice(registry.problems));
      }, crash);
    });
    const crashMode = testCrashMode(env);
    createRoot(active).render(
      <ErrorBoundary onError={crash}>
        <KeymapProvider keymap={keymap}>
          <LookProvider store={looks}>
            <AppSlotProvider slot={slot}>
              <CommandsProvider registry={registry} context={commandContext}>
                <EditingKeysProvider family={family}>
                  <SelectionClipboard />
                  <RootFrame />
                </EditingKeysProvider>
                {crashMode === undefined ? null : <TestCrash mode={crashMode} />}
              </CommandsProvider>
            </AppSlotProvider>
          </LookProvider>
        </KeymapProvider>
      </ErrorBoundary>,
    );
  } catch (error) {
    crash(error);
  }
}
