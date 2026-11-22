import * as fs from "node:fs";
import { join } from "node:path";
import { type ErrorCode, HacopaError } from "../core/errors.ts";
import type { ProjectId } from "../core/ids.ts";

export const LEVELS = ["error", "warn", "info", "debug"] as const;
export type Level = (typeof LEVELS)[number];
export type FrontEnd = "cli" | "tui";
export type SignalName = "SIGINT" | "SIGTERM" | "SIGHUP";

declare const commandNameBrand: unique symbol;
/** A command's words, such as `ticket list`; never an argument value. */
export type CommandName = string & { readonly [commandNameBrand]: true };
const COMMAND_NAME = /^[a-z][a-z0-9-]*( [a-z][a-z0-9-]*)*$/;

export function commandName(name: string): CommandName {
  if (!COMMAND_NAME.test(name)) {
    throw new HacopaError("validation", "not a command name", { rule: "command-name" });
  }
  return name as CommandName;
}

/** Plain strings are refused, so content cannot reach the log through a field. */
export type FieldValue = number | boolean | null | ErrorCode | CommandName | ProjectId | SignalName;
type Reserved = "time" | "level" | "pid" | "front" | "project" | "event" | "stack" | "text";
export type Fields = { readonly [key: string]: FieldValue } & { readonly [K in Reserved]?: never };
export type EventName = `${string}.${string}`;

export interface LoggerOptions {
  folder: string;
  front: FrontEnd;
  level?: Level;
  /** Also receives each line, as `--debug` prints them to stderr. */
  mirror?: (line: string) => void;
  clock?: () => Date;
}

export interface Logger {
  error(event: EventName, fields?: Fields): void;
  warn(event: EventName, fields?: Fields): void;
  info(event: EventName, fields?: Fields): void;
  debug(event: EventName, fields?: Fields): void;
  /** Writes the stack. Only a HacopaError keeps its message: any other's may hold content. */
  logError(event: EventName, error: unknown, fields?: Fields): void;
  /** Writes captured `console.*` output, the one way other free text enters the log. */
  logConsole(level: Level, text: string): void;
  setProject(id: ProjectId | null): void;
  /** Today's log file. */
  file(): string;
  /** Prunes the folder if this process created a day's file; the caller runs it after its output. */
  prune(): void;
}

const DAY_MS = 86_400_000;
const KEEP_DAYS = 14;
const MAX_BYTES = 50 * 1024 * 1024;
export const LOG_FILE = /^\d{4}-\d{2}-\d{2}\.jsonl$/;

export function logFileName(date: Date): string {
  return `${date.toISOString().slice(0, 10)}.jsonl`;
}

function quietly(run: () => void): void {
  try {
    run();
  } catch {}
}

/** Deletes days older than the retention, then the oldest days while over the size cap. */
export function pruneLogs(folder: string, now: Date): void {
  const today = logFileName(now);
  const oldestKept = logFileName(new Date(now.getTime() - (KEEP_DAYS - 1) * DAY_MS));
  const kept: { name: string; size: number }[] = [];
  const names = fs.readdirSync(folder).filter((name) => LOG_FILE.test(name));
  for (const name of names.sort()) {
    const path = join(folder, name);
    if (name < oldestKept) quietly(() => fs.unlinkSync(path));
    else quietly(() => kept.push({ name, size: fs.statSync(path).size }));
  }
  let total = kept.reduce((sum, file) => sum + file.size, 0);
  for (const { name, size } of kept) {
    if (total <= MAX_BYTES) break;
    if (name === today) continue;
    quietly(() => fs.unlinkSync(join(folder, name)));
    total -= size;
  }
}

export function createLogger(options: LoggerOptions): Logger {
  const { folder, front, mirror, clock = () => new Date() } = options;
  const threshold = LEVELS.indexOf(options.level ?? "info");
  let project: ProjectId | null = null;
  let openedDay = "";
  let createdDay = false;

  function open(name: string): number {
    const path = join(folder, name);
    if (name === openedDay) return fs.openSync(path, "a", 0o600);
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    let fd: number;
    try {
      fd = fs.openSync(path, "ax", 0o600);
      createdDay = true;
    } catch {
      fd = fs.openSync(path, "a", 0o600);
    }
    openedDay = name;
    return fd;
  }

  function write(level: Level, event: string, fields: object): void {
    if (LEVELS.indexOf(level) > threshold) return;
    quietly(() => {
      const now = clock();
      const base = { time: now.toISOString(), level, pid: process.pid, front, project, event };
      const line = `${JSON.stringify({ ...base, ...fields })}\n`;
      if (mirror) quietly(() => mirror(line));
      const fd = open(logFileName(now));
      try {
        fs.writeSync(fd, line);
      } finally {
        fs.closeSync(fd);
      }
    });
  }

  return {
    error: (event, fields = {}) => write("error", event, fields),
    warn: (event, fields = {}) => write("warn", event, fields),
    info: (event, fields = {}) => write("info", event, fields),
    debug: (event, fields = {}) => write("debug", event, fields),
    logError(event, error, fields = {}) {
      if (!(error instanceof Error)) return write("error", event, { ...fields, stack: null });
      const rows = (error.stack ?? "").replace(`${error.name}: ${error.message}`, "").split("\n");
      const stack = [error.name, ...rows.filter((row) => /^\s+at /.test(row))].join("\n");
      const own = error instanceof HacopaError ? { code: error.code, stack: error.stack } : {};
      write("error", event, { ...fields, stack, ...own });
    },
    logConsole: (level, text) => write(level, "console.output", { text }),
    setProject(id) {
      project = id;
    },
    file: () => join(folder, logFileName(clock())),
    prune() {
      if (!createdDay) return;
      createdDay = false;
      quietly(() => pruneLogs(folder, clock()));
    },
  };
}
