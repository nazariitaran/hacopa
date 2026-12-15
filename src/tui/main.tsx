import { writeSync } from "node:fs";
import { type CliRenderer, createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { exitCodeOf, HacopaError } from "../core/errors.ts";
import { envLogLevel } from "../core/log-levels.ts";
import type { OpenTarget } from "../core/open-target.ts";
import { sanitize } from "../core/sanitize.ts";
import { createLogger, type Logger, type SignalName } from "../log/logger.ts";
import { logFolder } from "../service/logs.ts";
import { type Project, resolveOrCreateProject, resolveProject } from "../service/projects.ts";
import { AppProviders, createAppWiring } from "./app-wiring.tsx";
import { captureConsole } from "./console.ts";
import { type AppClipboard, systemClipboard } from "./editing/clipboard.ts";
import { userEditingFamily } from "./editing/keys.ts";
import { ErrorBoundary } from "./error-boundary.tsx";
import { RootFrame } from "./root-frame.tsx";
import { createAppSlot } from "./shell/app-slot.tsx";
import type { AppStore } from "./state/app-state.ts";
import { TestCrash, testCrashMode } from "./test-crash.tsx";
import { rendererColours, startLook } from "./theme.tsx";

type Env = Readonly<Record<string, string | undefined>>;

/** Where the TUI runs, the project `--project` names, if any, and what to open over its page. */
export interface TuiPlace {
  readonly cwd: string;
  readonly env: Env;
  readonly project?: string | undefined;
  readonly open?: OpenTarget | undefined;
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

type Ending =
  | { kind: "quit" }
  | { kind: "signal"; signal: SignalName }
  | { kind: "crash" }
  | { kind: "failed"; message: string };
const QUIT: Ending = { kind: "quit" };
const CRASH: Ending = { kind: "crash" };

function write(fd: 1 | 2, text: string): void {
  try {
    writeSync(fd, text);
  } catch {}
}

function endingExitCode(ending: Ending): number {
  if (ending.kind === "signal") return 128 + SIGNAL_NUMBERS[ending.signal];
  return ending.kind === "quit" ? 0 : 1;
}

function tuiLogger(env: Env): Logger {
  try {
    return createLogger({ folder: logFolder(env), front: "tui", level: envLogLevel(env) });
  } catch (error) {
    const message = error instanceof HacopaError ? error.message : "the data folder is unusable";
    write(2, `hacopa: ${message}\n`);
    process.exit(1);
  }
}

/**
 * The project the TUI opens: the one `--project` names, else the working directory's. A folder that
 * opens none gets a new project named after it. Any other failure throws, and so does `no-project`
 * when the place names something to open.
 */
export async function findOrCreateProject(place: TuiPlace): Promise<Project> {
  if (place.open !== undefined || place.project !== undefined) return resolveProject(place);
  return resolveOrCreateProject(place);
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
  else if ((await app.actions.open(project)) && place.open !== undefined) {
    app.actions.showTarget(place.open);
  }
  return app;
}

/**
 * Why the project found at start-up is not open, from the notice of the open that failed; null when
 * it is open or none was found.
 */
export function startFailure(app: AppStore, project: Project | null): string | null {
  const state = app.getState();
  if (project === null || state.project !== null) return null;
  return state.notice ?? "the project could not be opened";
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

/** Closes the open project's handle after its queued writes; a failure is left to the process exit. */
async function closeProject(app: AppStore | undefined): Promise<void> {
  try {
    await app?.actions.settled();
    await app?.getState().project?.handle.close();
  } catch {}
}

/** Stops the host clipboard service when a copy or paste started it; a failure is left to the exit. */
async function closeClipboard(clipboard: AppClipboard | undefined): Promise<void> {
  try {
    await clipboard?.dispose();
  } catch {}
}

/**
 * Runs the TUI until it quits, is signalled or crashes; each way ends the process. A project that
 * cannot be looked up or created ends it before anything reaches the terminal.
 */
export async function runTui(
  env: Env = process.env,
  options: { readonly project?: string; readonly open?: OpenTarget } = {},
): Promise<void> {
  const started = performance.now();
  const log = tuiLogger(env);
  log.info("tui.start");
  let place: TuiPlace;
  let project: Project;
  try {
    // A working directory that was removed makes process.cwd() throw.
    place = { cwd: process.cwd(), env, project: options.project, open: options.open };
    project = await findOrCreateProject(place);
  } catch (error) {
    lookUpFailed(error, log, started);
  }
  captureConsole(log);

  let renderer: CliRenderer | undefined;
  let ending: Ending | undefined;
  let exiting = false;
  let clipboard: AppClipboard | undefined;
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
      } else if (final.kind === "failed") {
        write(2, `hacopa: ${sanitize(final.message)}\n`);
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
    clipboard = systemClipboard(active);
    const wiring = createAppWiring({
      renderer: active,
      env,
      log,
      slot,
      look,
      clipboard,
      quit: () => end(QUIT),
      setBackgroundColor(colour) {
        active.setBackgroundColor(colour);
        // Written between frames, so it never lands inside one of the renderer's sequences.
        void active.idle().then(() => write(1, terminalBackground(colour)));
      },
    });
    const family = userEditingFamily(env);
    active.once("frame", () => {
      log.prune();
      openAppState(place, project, log).then(async (opened) => {
        if (ending !== undefined) return closeProject(opened);
        // The shell has nothing to show without the project, and a notice there is cut to one line.
        const failure = startFailure(opened, project);
        if (failure !== null) return end({ kind: "failed", message: failure });
        wiring.attach(opened);
        // Not awaited: the agent question below must not wait on the network.
        void import("./update-check.ts")
          .then(({ checkForUpdateAtStart }) => checkForUpdateAtStart(opened, env, log))
          .catch((error: unknown) => log.logError("update.check", error));
        const { offerAgentSkill } = await import("./settings/agent-offer.ts");
        await offerAgentSkill(opened);
      }, crash);
    });
    const crashMode = testCrashMode(env);
    createRoot(active).render(
      <ErrorBoundary onError={crash}>
        <AppProviders
          wiring={wiring}
          slot={slot}
          family={family}
          after={crashMode === undefined ? null : <TestCrash mode={crashMode} />}
        >
          <RootFrame />
        </AppProviders>
      </ErrorBoundary>,
    );
  } catch (error) {
    crash(error);
  }
}
