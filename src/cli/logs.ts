import { HacopaError } from "../core/errors.ts";
import { LEVELS, type Level } from "../log/logger.ts";
import { type LogLine, readLog } from "../service/logs.ts";
import { findProjectIdByName } from "../service/projects.ts";
import type { Call, CommandOutput } from "./registry.ts";

const HEAD = new Set(["time", "level", "pid", "front", "project", "event"]);
const BELOW = new Set(["stack", "text"]);

function levelOf(value: string | undefined): Level {
  if (value === undefined) return "debug";
  const level = LEVELS.find((known) => known === value);
  if (level === undefined) {
    throw new HacopaError("validation", `--level takes one of ${LEVELS.join(", ")}`, {
      rule: "log-level",
      levels: [...LEVELS],
    });
  }
  return level;
}

/** One line per log line; a stack or captured console text follows on indented lines. */
function format(line: LogLine): string {
  const head = [line.time, line.level.padEnd(5), line.front, line.pid, line.project ?? "-"];
  head.push(line.event);
  const below: string[] = [];
  for (const [key, value] of Object.entries(line)) {
    if (HEAD.has(key)) continue;
    if (BELOW.has(key) && typeof value === "string") {
      below.push(...value.split("\n").map((row) => `  ${row}`));
    } else {
      head.push(`${key}=${typeof value === "string" ? value : JSON.stringify(value)}`);
    }
  }
  return [head.join(" "), ...below].join("\n");
}

export function logs(call: Call): CommandOutput {
  const level = levelOf(call.string("level"));
  const name = call.project;
  const project = name === undefined ? {} : { project: findProjectIdByName(name, call.env) };
  const lines = readLog(call.env, { level, ...project });
  return { value: lines, text: lines.map(format).join("\n") };
}
