import pkg from "../../package.json" with { type: "json" };
import { type ErrorCode, exitCodeOf, HacopaError } from "../core/errors.ts";
import { DEFAULT_LOG_LEVEL, envLogLevel } from "../core/log-levels.ts";
import {
  type CommandName,
  commandName,
  createLogger,
  type Level,
  type Logger,
} from "../log/logger.ts";
import { logFolder } from "../service/logs.ts";
import type { ProjectHandle } from "../service/projects.ts";
import { checkComplete, type FlagValue, type ParsedLine, parseLine, usageError } from "./args.ts";
import { helpFor } from "./help.ts";
import { type CliIo, decodeBody, processIo } from "./io.ts";
import { asHacopaError, renderError, renderOutput } from "./output.ts";
import {
  type Call,
  type CommandOutput,
  type CommandSpec,
  createRegistry,
  type FlagKind,
  type Registry,
} from "./registry.ts";

export interface CallOutcome {
  /** The command path, `--help` or `--version`; undefined when the line named no command. */
  readonly command: string | undefined;
  readonly exitCode: 0 | 1 | 2;
  readonly durationMs: number;
}

interface Bodies {
  readonly flags: ReadonlyMap<string, FlagValue>;
  readonly args: readonly string[];
}

function makeCall(
  command: CommandSpec,
  line: ParsedLine,
  { flags, args }: Bodies,
  io: CliIo,
  log: Logger,
  project: ProjectHandle | undefined,
): Call {
  const flag = (name: string, kind: FlagKind): FlagValue | undefined => {
    const spec = command.flags?.find((f) => f.name === name);
    if (spec?.kind !== kind) throw new Error(`"${command.name}" has no ${kind} flag "${name}"`);
    return flags.get(name);
  };
  return {
    cwd: io.cwd,
    env: io.env,
    project: line.globals.project,
    debug: line.globals.debug,
    log,
    arg(name) {
      const index = command.args?.findIndex((arg) => arg.name === name) ?? -1;
      const value = args[index];
      if (value === undefined) throw new Error(`"${command.name}" has no argument "${name}"`);
      return value;
    },
    optionalArg(name) {
      const index = command.args?.findIndex((arg) => arg.name === name) ?? -1;
      if (index === -1) throw new Error(`"${command.name}" has no argument "${name}"`);
      return args[index];
    },
    string: (name) => {
      const value = flag(name, "string");
      return typeof value === "string" ? value : undefined;
    },
    strings: (name) => {
      const value = flag(name, "strings");
      return Array.isArray(value) ? value : [];
    },
    boolean: (name) => flag(name, "boolean") === true,
    resolvedProject() {
      if (project === undefined) throw new Error(`"${command.name}" does not set needsProject`);
      return project;
    },
  };
}

/** Loaded only for a command that needs a project, so other calls stay cheap. */
async function openCallProject(line: ParsedLine, io: CliIo, log: Logger): Promise<ProjectHandle> {
  const projects = await import("../service/projects.ts");
  const place = { cwd: io.cwd, env: io.env, project: line.globals.project };
  const project = projects.resolveProject(place);
  log.setProject(project.id);
  return projects.openProject(project, io.env);
}

/** One body per call: at most one body flag or argument may be given `-`. */
async function readBodies(command: CommandSpec, line: ParsedLine, io: CliIo): Promise<Bodies> {
  const flagsFromStdin = (command.flags ?? []).filter(
    (flag) => flag.body && line.flags.get(flag.name) === "-",
  );
  const argsFromStdin = (command.args ?? []).flatMap((arg, index) =>
    arg.body && line.args[index] === "-" ? [{ name: arg.name, index }] : [],
  );
  const names = [
    ...flagsFromStdin.map((flag) => `--${flag.name}`),
    ...argsFromStdin.map((arg) => `<${arg.name}>`),
  ];
  if (names.length === 0) return { flags: line.flags, args: line.args };
  if (names.length > 1) {
    const message = `only one flag or argument can read stdin, and ${names.join(" and ")} both ask`;
    throw usageError(message, line.path, { flags: names });
  }
  const body = decodeBody(await io.stdin());
  const flags = new Map(line.flags);
  const args = [...line.args];
  const [flag] = flagsFromStdin;
  const [arg] = argsFromStdin;
  if (flag !== undefined) flags.set(flag.name, body);
  if (arg !== undefined) args[arg.index] = body;
  return { flags, args };
}

/** The one place a call's log level is chosen: debug with `--debug`, else `HACOPA_LOG_LEVEL`. */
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
async function configuredLevel(parsed: Parsed, io: CliIo): Promise<Configured> {
  if (!("line" in parsed)) return { level: DEFAULT_LOG_LEVEL };
  const { line } = parsed;
  if (line.globals.version || line.globals.help || line.command === undefined) {
    return { level: DEFAULT_LOG_LEVEL };
  }
  try {
    (await import("../service/user-settings.ts")).userSettings(io.env);
    return { level: envLogLevel(io.env) };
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
function callLogger(io: CliIo, debug: boolean, configured: Level): Logger {
  let folder: string;
  try {
    folder = logFolder(io.env);
  } catch {
    return SILENT;
  }
  const mirror = debug ? { mirror: io.stderr } : {};
  return createLogger({ folder, front: "cli", level: logLevel(debug, configured), ...mirror });
}

/** The words a call logs as its command; a word the user typed is never logged. */
function loggedCommand(command: string | undefined): CommandName | null {
  if (command === undefined) return null;
  if (command === "--version") return commandName("version");
  if (command === "--help") return commandName("help");
  return commandName(command);
}

/** An `unexpected` failure leaves its stack in the log and points the user there. */
function reported(error: unknown, command: string | undefined, logger: Logger): HacopaError {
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

type Parsed = { registry: Registry; line: ParsedLine } | { error: unknown };

function parse(argv: readonly string[], commands: readonly CommandSpec[]): Parsed {
  try {
    const registry = createRegistry(commands);
    return { registry, line: parseLine(argv, registry) };
  } catch (error) {
    return { error };
  }
}

/**
 * Runs one CLI call. Every call starts and ends here, so this is where a call is measured, where
 * its outcome is known and where its log line is written.
 */
export async function runCli(
  argv: readonly string[],
  io: CliIo,
  commands: readonly CommandSpec[],
): Promise<CallOutcome> {
  const started = performance.now();
  const end = argv.indexOf("--");
  const beforeEnd = end === -1 ? argv : argv.slice(0, end);
  const parsed = parse(argv, commands);
  // A line that fails to parse still gets its error and its log in the form it asked for.
  const json = "line" in parsed ? parsed.line.globals.json : beforeEnd.includes("--json");
  const debug = "line" in parsed ? parsed.line.globals.debug : beforeEnd.includes("--debug");
  const configured = await configuredLevel(parsed, io);
  const logger = callLogger(io, debug, configured.level);
  let command: string | undefined;
  let exitCode: 0 | 1 | 2;
  let code: ErrorCode | undefined;
  try {
    if (!("line" in parsed)) throw parsed.error;
    const { registry, line } = parsed;
    let output: CommandOutput;
    if (line.globals.version) {
      command = "--version";
      output = { value: { version: pkg.version }, text: pkg.version };
    } else if (line.globals.help || line.path.length === 0) {
      command = "--help";
      output = helpFor(registry, line.path, pkg.version);
      // A line with no command is a mistake, but help is what its caller needs.
      if (!line.globals.help) code = "usage";
    } else {
      const spec = checkComplete(line);
      command = spec.name;
      if (configured.error !== undefined) throw configured.error;
      const early = makeCall(spec, line, line, io, logger, undefined);
      await spec.check?.(early);
      const needsProject =
        typeof spec.needsProject === "function"
          ? await spec.needsProject(early)
          : spec.needsProject === true;
      const project = needsProject ? await openCallProject(line, io, logger) : undefined;
      try {
        const bodies = await readBodies(spec, line, io);
        output = await spec.run(makeCall(spec, line, bodies, io, logger, project));
      } finally {
        await project?.close();
      }
    }
    io.stdout(renderOutput(output, json));
    exitCode = code === undefined ? 0 : exitCodeOf(code);
  } catch (error) {
    const failure = reported(error, command, logger);
    io.stderr(renderError(failure, json));
    exitCode = exitCodeOf(failure.code);
    code = failure.code;
  }
  const durationMs = performance.now() - started;
  logger.info("cli.call", {
    command: loggedCommand(command),
    durationMs: Math.round(durationMs * 100) / 100,
    exitCode,
    ...(code === undefined ? {} : { code }),
  });
  await io.flush();
  logger.prune();
  return { command, exitCode, durationMs };
}

/** The process entry: real stdin, stdout, stderr, working directory and environment. */
export async function runProcess(commands: readonly CommandSpec[]): Promise<void> {
  const outcome = await runCli(process.argv.slice(2), processIo(), commands);
  process.exitCode = outcome.exitCode;
}
