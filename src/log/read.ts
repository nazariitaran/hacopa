import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ProjectId } from "../core/ids.ts";
import { type BaseField, LEVELS, type Level, LOG_FILE } from "./logger.ts";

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

const BASE_CHECKS: { readonly [K in BaseField]: (value: unknown) => boolean } = {
  time: (value) => typeof value === "string",
  level: (value) => LEVELS.some((level) => level === value),
  pid: (value) => typeof value === "number",
  front: (value) => typeof value === "string",
  project: (value) => value === null || typeof value === "string",
  event: (value) => typeof value === "string",
};

function parse(text: string): LogLine | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const line = value as Record<string, unknown>;
  const valid = Object.entries(BASE_CHECKS).every(([field, check]) => check(line[field]));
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

/**
 * Every kept line of the folder's day files that passes the filter, oldest first. A line that does
 * not parse is skipped.
 */
export function readLog(folder: string, filter: LogFilter): LogLine[] {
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
