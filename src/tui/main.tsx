import { writeSync } from "node:fs";
import { type CliRenderer, createCliRenderer } from "@opentui/core";
import { KeymapProvider } from "@opentui/keymap/react";
import { createRoot } from "@opentui/react";
import { exitCodeOf, HacopaError } from "../core/errors.ts";
import { sanitize } from "../core/sanitize.ts";
import { createLogger, type Logger, type SignalName } from "../log/logger.ts";
import { logFolder } from "../service/logs.ts";
import { type Project, resolveProject } from "../service/projects.ts";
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
import { appHighlighter } from "./highlighting.ts";
import { RootFrame } from "./root-frame.tsx";
import { AppSlotProvider, createAppSlot } from "./shell/app-slot.tsx";
import type { AppStore } from "./state/app-state.ts";
import { TestCrash, testCrashMode } from "./test-crash.tsx";
import { createLookStore, LookProvider, rendererColours, startLook } from "./theme.tsx";
import type { CodeHighlighter } from "./widgets/markdown/highlighter.ts";
import { HighlighterProvider } from "./widgets/markdown/highlighter-context.tsx";

type Env = Readonly<Record<string, string | undefined>>;

/** Where the TUI runs, and the project `--project` names, if any. */
export interface TuiPlace {
  readonly cwd: string;
  readonly env: Env;
  readonly project?: string | undefined;
}

const SIGNAL_NUMBERS: Record<SignalName, number> = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 };

// OpenTUI writes its terminal queries before it enters the alternate screen, and a terminal that does
// not understand one prints it; entering first keeps them off the main screen. OpenTUI empties the
// title on exit, so the title waits on the terminal's title stack.
const SAVE_TITLE = "\x1b[22;0t";
const RESTORE_TITLE = "\x1b[23;0t";
const ENTER_ALTERNATE = "\x1b[?1049h";
const LEAVE_ALTERNATE = "\x1b[?1049l";
const RESET_BACKGROUND = "\x1b]111\x07";

/**
 * OSC 11: the terminal's own background. Terminal.app and others paint the margin around the cell
 * grid in it, which no cell the renderer draws reaches.
 */
function terminalBackground(colour: string): string {
  const hex = colour.slice(1);
  return `\x1b]11;rgb:${hex.slice(0, 2)}/${hex.slice(2, 4)}/${hex.slice(4, 6)}\x07`;
}

type Ending = { kind: "quit" } | { kind: "signal"; signal: SignalName } | { kind: "crash" };
const QUIT: Ending = { kind: "quit" };
const CRASH: Ending = { kind: "crash" };

function write(fd: 1 | 2, text: string): void {
  try {
    writeSync(fd, text);
  } catch {}
}

function endingExitCode(ending: Ending): number {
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
 * The project the TUI opens: the one `--project` names, else the working directory's; null when the
 * folder opens none, so the start page offers to create or link one. Any other failure throws.
 */
export function lookUpProject(place: TuiPlace): Project | null {
  try {
    return resolveProject(place);
  } catch (error) {
    if (error instanceof HacopaError && error.code === "no-project") return null;
    throw error;
  }
}

/**
 * The app state, with the looked-up project open on its startup page, or the start page when there
 * is none. It imports the state itself, so the state stays out of the start-up when it runs after
 * the first frame.
 */
export async function openAppState(
  place: TuiPlace,
  project: Project | null,
  log: Logger,
): Promise<AppStore> {
  const { createAppStore } = await import("./state/app-state.ts");
  const app = createAppStore({ log, env: place.env, cwd: place.cwd });
  if (project === null) app.actions.showStart();
  else await app.actions.open(project);
  return app;
}

/**
 * Ends the process with one line on stderr. A `HacopaError`'s message may hold the name the user
 * typed, so only its code is logged.
 */
function lookUpFailed(error: unknown, log: Logger, started: number): never {
  let failure: HacopaError;
  if (error instanceof HacopaError) {
    failure = error;
  } else {
    log.logError("tui.crash", error);
    failure = new HacopaError(
      "unexpected",
      `an unexpected error stopped the app; see ${log.file()}`,
    );
  }
  const exitCode = exitCodeOf(failure.code);
  log.info("tui.exit", {
    durationMs: Math.round((performance.now() - started) * 100) / 100,
    exitCode,
    code: failure.code,
  });
  write(2, `hacopa: ${sanitize(failure.message)}\n`);
  process.exit(exitCode);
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

/** Stops the Tree-sitter client when a code block started it; its own wait has a timeout. */
async function closeHighlighter(highlighter: CodeHighlighter | undefined): Promise<void> {
  try {
    await highlighter?.dispose();
  } catch {}
}

/**
 * Runs the TUI until it quits, is signalled or crashes; each way ends the process. A project that
 * cannot be looked up ends it before anything reaches the terminal.
 */
export async function runTui(
  env: Env = process.env,
  options: { readonly project?: string } = {},
): Promise<void> {
  const started = performance.now();
  const log = tuiLogger(env);
  log.info("tui.start");
  let place: TuiPlace;
  let project: Project | null;
  try {
    // A working directory that was removed makes process.cwd() throw.
    place = { cwd: process.cwd(), env, project: options.project };
    project = lookUpProject(place);
  } catch (error) {
    lookUpFailed(error, log, started);
  }
  captureConsole(log);

  let renderer: CliRenderer | undefined;
  let ending: Ending | undefined;
  let exiting = false;
  let clipboard: AppClipboard | undefined;
  let highlighter: CodeHighlighter | undefined;
  const slot = createAppSlot();

  function exit(final: Ending): never {
    const exitCode = endingExitCode(final);
    if (!exiting) {
      exiting = true;
      write(1, RESET_BACKGROUND + RESTORE_TITLE);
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
  write(1, SAVE_TITLE + ENTER_ALTERNATE + terminalBackground(look.theme.colours.background));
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
      Promise.all([
        closeProject(slot.get()),
        closeClipboard(clipboard),
        closeHighlighter(highlighter),
      ]).then(() => exit(ending ?? QUIT)),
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
    const looks = createLookStore(look, {
      setBackgroundColor(colour) {
        active.setBackgroundColor(colour);
        // Written between frames, so it never lands inside one of the renderer's sequences.
        void active.idle().then(() => write(1, terminalBackground(colour)));
      },
    });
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
    const firstFrame = Promise.withResolvers<void>();
    highlighter = appHighlighter(env, { ready: firstFrame.promise, log });
    active.once("frame", () => {
      firstFrame.resolve();
      log.prune();
      openAppState(place, project, log).then(async (opened) => {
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
                  <HighlighterProvider highlighter={highlighter}>
                    <SelectionClipboard />
                    <RootFrame />
                  </HighlighterProvider>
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
