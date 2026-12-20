import type { Env } from "../core/env.ts";
import { HacopaError } from "../core/errors.ts";
import { DEFAULT_LOG_LEVEL, envLogLevel } from "../core/log-levels.ts";
import {
  type CommandName,
  commandName,
  createLogger,
  type Level,
  type Logger,
} from "../log/logger.ts";
import { logFolder } from "../service/paths.ts";
import type { ParsedLine } from "./args.ts";
import type { CliIo } from "./io.ts";
import { asHacopaError } from "./output.ts";

function logLevel(debug: boolean, configured: Level): Level {
  return debug ? "debug" : configured;
}

interface Configured {
  readonly level: Level;
  /** Why the user settings did not read or `HACOPA_LOG_LEVEL` was refused; the command fails. */
  readonly error?: unknown;
}

/**
 * The log level `HACOPA_LOG_LEVEL` gives, after a read of the user settings, so a settings file
 * that does not read fails every command. Both happen only for a call that runs a command, so
 * `--version` and help stay cheap and work with either broken.
 */
export async function configuredLevel(line: ParsedLine | undefined, env: Env): Promise<Configured> {
  if (line?.command === undefined || line.globals.version || line.globals.help) {
    return { level: DEFAULT_LOG_LEVEL };
  }
  try {
    (await import("../service/user-settings.ts")).userSettings(env);
    return { level: envLogLevel(env) };
  } catch (error) {
    return { level: DEFAULT_LOG_LEVEL, error };
  }
}

const SILENT: Logger = {
  error() {},
  warn() {},
  info() {},
  debug() {},
  logError() {},
  logConsole() {},
  setProject() {},
  file: () => "",
  prune() {},
};

/** A data folder that cannot be resolved leaves the call without a log rather than failing it. */
export function callLogger(io: CliIo, debug: boolean, configured: Level): Logger {
  let folder: string;
  try {
    folder = logFolder(io.env);
  } catch {
    return SILENT;
  }
  const mirror = debug ? { mirror: io.stderr } : {};
  return createLogger({ folder, front: "cli", level: logLevel(debug, configured), ...mirror });
}

/** A word the user typed is never logged. */
export function loggedCommand(command: string | undefined): CommandName | null {
  if (command === undefined) return null;
  if (command === "--version") return commandName("version");
  if (command === "--help") return commandName("help");
  return commandName(command);
}

/** An `unexpected` failure leaves its stack in the log and points the user there. */
export function reported(error: unknown, command: string | undefined, logger: Logger): HacopaError {
  const failure = asHacopaError(error);
  if (failure.code !== "unexpected") return failure;
  logger.logError("cli.unexpected", error, { command: loggedCommand(command) });
  const logFile = logger.file();
  if (logFile === "") return failure;
  return new HacopaError("unexpected", `${failure.message}; see ${logFile}`, {
    ...failure.details,
    logFile,
  });
}
