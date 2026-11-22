import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ProjectId } from "../core/ids.ts";
import { LEVELS, type Level, LOG_FILE } from "../log/logger.ts";
import { logFolder } from "../store/paths.ts";

export { logFolder } from "../store/paths.ts";

type Env = Readonly<Record<string, string | undefined>>;

/** A parsed log line: the fields every line has, then the event's own. */
export interface LogLine {
  readonly time: string;
  readonly level: Level;
  readonly pid: number;
  readonly front: string;
  readonly project: string | null;
  readonly event: string;
  readonly [field: string]: unknown;
}

export interface LogFilter {
  /** This level and the ones above it. */
  readonly level: Level;
  readonly project?: ProjectId;
}

function parse(text: string): LogLine | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const line = value as Record<string, unknown>;
  const valid =
    typeof line.time === "string" &&
    LEVELS.some((level) => level === line.level) &&
    typeof line.pid === "number" &&
    typeof line.front === "string" &&
    (line.project === null || typeof line.project === "string") &&
    typeof line.event === "string";
  return valid ? (line as LogLine) : undefined;
}

function dayFiles(folder: string): string[] {
  try {
    return readdirSync(folder)
      .filter((name) => LOG_FILE.test(name))
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

/** Every kept line that passes the filter, oldest first. A line that does not parse is skipped. */
export function readLog(env: Env, filter: LogFilter): LogLine[] {
  const folder = logFolder(env);
  const threshold = LEVELS.indexOf(filter.level);
  const lines: LogLine[] = [];
  for (const name of dayFiles(folder)) {
    let text: string;
    try {
      text = readFileSync(join(folder, name), "utf8");
    } catch (error) {
      // Another process may prune a day between the listing and the read.
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
    for (const row of text.split("\n")) {
      const line = row === "" ? undefined : parse(row);
      if (line === undefined || LEVELS.indexOf(line.level) > threshold) continue;
      if (filter.project !== undefined && line.project !== filter.project) continue;
      lines.push(line);
    }
  }
  return lines;
}
