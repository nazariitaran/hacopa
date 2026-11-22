import { writeSync } from "node:fs";
import { type CliRenderer, createCliRenderer } from "@opentui/core";
import { createDefaultOpenTuiKeymap } from "@opentui/keymap/opentui";
import { KeymapProvider } from "@opentui/keymap/react";
import { createRoot } from "@opentui/react";
import { HacopaError } from "../core/errors.ts";
import { createLogger, type Logger, type SignalName } from "../log/logger.ts";
import { logFolder } from "../service/logs.ts";
import { captureConsole } from "./console.ts";
import { ErrorBoundary } from "./error-boundary.tsx";
import { RootFrame } from "./root-frame.tsx";
import { TestCrash, testCrashMode } from "./test-crash.tsx";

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

/** Runs the TUI until it quits, is signalled or crashes; each way ends the process. */
export async function runTui(env: Env = process.env): Promise<void> {
  const started = performance.now();
  const log = tuiLogger(env);
  log.info("tui.start");
  captureConsole(log);

  function exit(ending: Ending): never {
    const exitCode = exitCodeOf(ending);
    write(1, RESTORE_TITLE);
    log.info("tui.exit", {
      durationMs: Math.round((performance.now() - started) * 100) / 100,
      exitCode,
      ...(ending.kind === "signal" ? { signal: ending.signal } : {}),
    });
    if (ending.kind === "crash") {
      write(2, `hacopa: an unexpected error stopped the app; see ${log.file()}\n`);
    }
    process.exit(exitCode);
  }

  write(1, SAVE_TITLE + ENTER_ALTERNATE);
  let renderer: CliRenderer;
  try {
    renderer = await createCliRenderer({
      exitOnCtrlC: false,
      consoleMode: "disabled",
      openConsoleOnError: false,
      autoFocus: false,
      useMouse: true,
    });
  } catch (error) {
    log.logError("tui.crash", error);
    write(1, LEAVE_ALTERNATE);
    exit({ kind: "crash" });
  }

  let ending: Ending | undefined;
  const end = (next: Ending) => {
    ending ??= next;
    renderer.destroy();
  };
  const crash = (error: unknown) => {
    log.logError("tui.crash", error);
    end({ kind: "crash" });
  };
  void renderer.closed.then(() => exit(ending ?? { kind: "quit" }));

  // OpenTUI also listens for these signals and restores the terminal; hacopa sets the exit code.
  for (const signal of Object.keys(SIGNAL_NUMBERS) as SignalName[]) {
    process.on(signal, () => end({ kind: "signal", signal }));
  }
  process.on("uncaughtException", crash);
  process.on("unhandledRejection", crash);

  renderer.keyInput.on("keypress", (key) => {
    if (key.ctrl && key.name === "c") end({ kind: "quit" });
  });
  const keymap = createDefaultOpenTuiKeymap(renderer);
  keymap.on("warning", ({ code, message }) => log.logConsole("warn", `[${code}] ${message}`));
  keymap.on("error", ({ code, message }) => log.logConsole("error", `[${code}] ${message}`));
  renderer.once("frame", () => log.prune());

  const crashMode = testCrashMode(env);
  createRoot(renderer).render(
    <ErrorBoundary onError={crash}>
      <KeymapProvider keymap={keymap}>
        <RootFrame />
        {crashMode === undefined ? null : <TestCrash mode={crashMode} />}
      </KeymapProvider>
    </ErrorBoundary>,
  );
}
