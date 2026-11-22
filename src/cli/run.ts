import pkg from "../../package.json" with { type: "json" };
import { exitCodeOf } from "../core/errors.ts";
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
} from "./registry.ts";

export interface CallOutcome {
  /** The command path, `--help` or `--version`; undefined when the line named no command. */
  readonly command: string | undefined;
  readonly exitCode: 0 | 1 | 2;
  readonly durationMs: number;
}

function makeCall(
  command: CommandSpec,
  line: ParsedLine,
  flags: ReadonlyMap<string, FlagValue>,
  io: CliIo,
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
    arg(name) {
      const index = command.args?.findIndex((arg) => arg.name === name) ?? -1;
      const value = line.args[index];
      if (value === undefined) throw new Error(`"${command.name}" has no argument "${name}"`);
      return value;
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
  };
}

/** One body per call: at most one body flag may be given `-`. */
async function readBodies(
  command: CommandSpec,
  line: ParsedLine,
  io: CliIo,
): Promise<ReadonlyMap<string, FlagValue>> {
  const fromStdin = (command.flags ?? []).filter(
    (flag) => flag.body && line.flags.get(flag.name) === "-",
  );
  const [first, second] = fromStdin;
  if (first === undefined) return line.flags;
  if (second !== undefined) {
    const names = fromStdin.map((flag) => `--${flag.name}`);
    const message = `only one flag can read stdin, and ${names.join(" and ")} both ask`;
    throw usageError(message, line.path, { flags: names });
  }
  const flags = new Map(line.flags);
  flags.set(first.name, decodeBody(await io.stdin()));
  return flags;
}

/**
 * Runs one CLI call. Every call starts and ends here, so this is where a call is measured and
 * where its outcome is known.
 */
export async function runCli(
  argv: readonly string[],
  io: CliIo,
  commands: readonly CommandSpec[],
): Promise<CallOutcome> {
  const started = performance.now();
  const end = argv.indexOf("--");
  // A line that fails to parse still gets its error in the form it asked for.
  let json = (end === -1 ? argv : argv.slice(0, end)).includes("--json");
  let command: string | undefined;
  let exitCode: 0 | 1 | 2;
  try {
    const registry = createRegistry(commands);
    const line = parseLine(argv, registry);
    json = line.globals.json;
    let output: CommandOutput;
    if (line.globals.version) {
      command = "--version";
      output = { value: { version: pkg.version }, text: pkg.version };
    } else if (line.globals.help || line.path.length === 0) {
      command = "--help";
      output = helpFor(registry, line.path, pkg.version);
    } else {
      const spec = checkComplete(line);
      command = spec.name;
      const flags = await readBodies(spec, line, io);
      output = await spec.run(makeCall(spec, line, flags, io));
    }
    io.stdout(renderOutput(output, json));
    exitCode = 0;
  } catch (error) {
    const failure = asHacopaError(error);
    io.stderr(renderError(failure, json));
    exitCode = exitCodeOf(failure.code);
  }
  return { command, exitCode, durationMs: performance.now() - started };
}

/** The process entry: real stdin, stdout, stderr, working directory and environment. */
export async function runProcess(commands: readonly CommandSpec[]): Promise<void> {
  const outcome = await runCli(process.argv.slice(2), processIo(), commands);
  process.exitCode = outcome.exitCode;
}
