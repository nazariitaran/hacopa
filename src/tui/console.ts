import { formatWithOptions } from "node:util";
import type { createOpenTuiKeymap } from "@opentui/keymap/opentui";
import { redactedStack } from "../core/errors.ts";
import type { Level, Logger } from "../log/logger.ts";

const METHODS = {
  log: "info",
  info: "info",
  warn: "warn",
  error: "error",
  debug: "debug",
} as const;

type Method = keyof typeof METHODS;

// Objects are shown one level deep: React reports a caught error with the boundary's props and
// fibers, which can hold content.
function formatted(args: unknown[]): string {
  const described = args.map((arg) => (arg instanceof Error ? redactedStack(arg) : arg));
  return formatWithOptions({ depth: 0 }, ...described);
}

/** Sends `console.*` to the log, so nothing a dependency prints reaches the screen. */
export function captureConsole(log: Logger): () => void {
  const original = new Map<Method, (...args: unknown[]) => void>();
  for (const [method, level] of Object.entries(METHODS) as [Method, Level][]) {
    original.set(method, console[method]);
    console[method] = (...args: unknown[]) => {
      // A value whose inspection throws loses its line rather than throwing out of console.*.
      try {
        log.logConsole(level, formatted(args));
      } catch {}
    };
  }
  // Process warnings bypass console.* and print to stderr, over the drawn screen.
  const emitWarning = process.emitWarning;
  process.emitWarning = ((warning: string | Error) => {
    try {
      log.logConsole("warn", formatted([warning]));
    } catch {}
  }) as typeof process.emitWarning;
  return () => {
    for (const [method, write] of original) console[method] = write;
    process.emitWarning = emitWarning;
  };
}

type Keymap = Pick<ReturnType<typeof createOpenTuiKeymap>, "on">;

/** The keymap's warnings and errors, as it would print them to the console. */
export function logKeymapDiagnostics(keymap: Keymap, log: Logger): void {
  keymap.on("warning", ({ code, message }) => log.logConsole("warn", `[${code}] ${message}`));
  keymap.on("error", ({ code, message }) => log.logConsole("error", `[${code}] ${message}`));
}
