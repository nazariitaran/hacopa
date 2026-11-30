import { HacopaError } from "./errors.ts";

/** Most severe first: a level keeps itself and the ones before it. */
export const LOG_LEVELS = ["error", "warn", "info", "debug"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export const DEFAULT_LOG_LEVEL: LogLevel = "info";

/** The level `HACOPA_LOG_LEVEL` names; an empty one counts as unset, as `HACOPA_HOME` does. */
export function envLogLevel(env: Readonly<Record<string, string | undefined>>): LogLevel {
  const value = env.HACOPA_LOG_LEVEL;
  if (value === undefined || value === "") return DEFAULT_LOG_LEVEL;
  const level = LOG_LEVELS.find((known) => known === value);
  if (level !== undefined) return level;
  throw new HacopaError("validation", `HACOPA_LOG_LEVEL is one of ${LOG_LEVELS.join(", ")}`, {
    rule: "log-level",
    levels: [...LOG_LEVELS],
  });
}
