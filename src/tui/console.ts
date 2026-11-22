import { formatWithOptions } from "node:util";
import type { Level, Logger } from "../log/logger.ts";

const METHODS = {
  log: "info",
  info: "info",
  warn: "warn",
  error: "error",
  debug: "debug",
} as const;

type Method = keyof typeof METHODS;

// An error keeps its name and frames, never its message, as in the logger. Objects are shown one level
// deep: React reports a caught error with the boundary's props and fibers, which can hold content.
function described(value: unknown): unknown {
  if (!(value instanceof Error)) return value;
  const frames = (value.stack ?? "").split("\n").filter((row) => /^\s+at /.test(row));
  return [value.name, ...frames].join("\n");
}

/** Sends `console.*` to the log, so nothing a dependency prints reaches the screen. */
export function captureConsole(log: Logger): () => void {
  const original = new Map<Method, (...args: unknown[]) => void>();
  for (const [method, level] of Object.entries(METHODS) as [Method, Level][]) {
    original.set(method, console[method]);
    console[method] = (...args: unknown[]) =>
      log.logConsole(level, formatWithOptions({ depth: 0 }, ...args.map(described)));
  }
  return () => {
    for (const [method, write] of original) console[method] = write;
  };
}
