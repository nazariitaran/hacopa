import * as fs from "node:fs";
import { join } from "node:path";
import { type ErrorCode, errorTrace, HacopaError, numberDetails } from "../core/errors.ts";
import type { ProjectId } from "../core/ids.ts";
import { LOG_LEVELS as LEVELS, type LogLevel as Level } from "../core/log-levels.ts";

export { LEVELS, type Level };
export type FrontEnd = "cli" | "tui";
export type SignalName = "SIGINT" | "SIGTERM" | "SIGHUP";

declare const commandNameBrand: unique symbol;
/** A CLI command's words, such as `ticket list`, or a TUI command's id, such as `app.quit`. */
export type CommandName = string & { readonly [commandNameBrand]: true };
const COMMAND_NAME = /^([a-z][a-z0-9-]*( [a-z][a-z0-9-]*)*|[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+)$/;

export function commandName(name: string): CommandName {
  if (!COMMAND_NAME.test(name)) {
    throw new HacopaError("validation", "not a command name", { rule: "command-name" });
  }
  return name as CommandName;
}

/** Plain strings are refused, so content cannot reach the log through a field. */
export type FieldValue = number | boolean | null | ErrorCode | CommandName | ProjectId | SignalName;
/** The fields every line starts with, which an error's details never replace. */
export const BASE_FIELDS = ["time", "level", "pid", "front", "project", "event"] as const;
export type BaseField = (typeof BASE_FIELDS)[number];
type Reserved = BaseField | "stack" | "text";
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
  /** Writes `errorTrace()`, never a message; a HacopaError adds its code and `numberDetails()`. */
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
/** A day's file, or `YYYY-MM-DD.1.jsonl`: the last 25 MiB it filled, moved aside. */
export const LOG_FILE = /^\d{4}-\d{2}-\d{2}(\.1)?\.jsonl$/;

export function logFileName(date: Date): string {
  return `${date.toISOString().slice(0, 10)}.jsonl`;
}

function quietly(run: () => void): void {
  try {
    run();
  } catch {}
}

/** Keeps today's files, then the newest days that fit in the size cap and the retention. */
export function pruneLogs(folder: string, now: Date): void {
  const today = logFileName(now).slice(0, 10);
  const oldestKept = logFileName(new Date(now.getTime() - (KEEP_DAYS - 1) * DAY_MS)).slice(0, 10);
  const names = fs.readdirSync(folder).filter((name) => LOG_FILE.test(name));
  let total = 0;
  for (const name of names.sort().reverse()) {
    const path = join(folder, name);
    quietly(() => {
      total += fs.statSync(path).size;
      if (name < oldestKept || (total > MAX_BYTES && !name.startsWith(today))) fs.unlinkSync(path);
    });
  }
}

const BASE: ReadonlySet<string> = new Set(BASE_FIELDS);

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
    openedDay = name;
    try {
      const fd = fs.openSync(path, "ax", 0o600);
      createdDay = true;
      return fd;
    } catch {
      return fs.openSync(path, "a", 0o600);
    }
  }

  function moveAside(fd: number, now: Date): void {
    const path = join(folder, logFileName(now));
    if (fs.statSync(path).ino !== fs.fstatSync(fd).ino) return; // another process moved it already
    fs.renameSync(path, path.replace(/\.jsonl$/, ".1.jsonl"));
    pruneLogs(folder, now);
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
        if (fs.fstatSync(fd).size >= MAX_BYTES / 2) moveAside(fd, now);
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
      const stack = errorTrace(error);
      if (!(error instanceof HacopaError)) return write("error", event, { ...fields, stack });
      const details = Object.entries(numberDetails(error)).filter(([key]) => !BASE.has(key));
      write("error", event, { ...Object.fromEntries(details), code: error.code, ...fields, stack });
    },
    logConsole: (level, text) => write(level, "console.output", { text }),
    setProject(id) {
      project = id;
    },
    file: () => join(folder, logFileName(clock())),
    prune() {
      if (createdDay) quietly(() => pruneLogs(folder, clock()));
      createdDay = false;
    },
  };
}
