import { type ErrorDetails, HacopaError } from "../core/errors.ts";
import { type CommandSpec, type FlagSpec, GLOBAL_FLAGS, type Registry } from "./registry.ts";

export type FlagValue = string | true | string[];

export interface Globals {
  readonly project: string | undefined;
  readonly json: boolean;
  readonly debug: boolean;
  readonly help: boolean;
  readonly version: boolean;
}

export interface ParsedLine {
  /** The command words understood: a command's path, a group's, or none. */
  readonly path: readonly string[];
  readonly command: CommandSpec | undefined;
  readonly args: readonly string[];
  readonly flags: ReadonlyMap<string, FlagValue>;
  readonly globals: Globals;
}

export function helpCommand(path: readonly string[]): string {
  return ["hacopa", ...path, "--help"].join(" ");
}

export function usageError(
  message: string,
  path: readonly string[],
  details: ErrorDetails,
): HacopaError {
  return new HacopaError("usage", `${message}; see "${helpCommand(path)}"`, details);
}

function store(
  values: Map<string, FlagValue>,
  spec: FlagSpec,
  value: string | undefined,
  path: readonly string[],
): void {
  if (spec.kind === "boolean" || value === undefined) {
    values.set(spec.name, true);
    return;
  }
  const previous = values.get(spec.name);
  if (spec.kind === "strings") {
    values.set(spec.name, Array.isArray(previous) ? [...previous, value] : [value]);
    return;
  }
  if (previous !== undefined) {
    throw usageError(`the flag "--${spec.name}" is given more than once`, path, {
      flag: `--${spec.name}`,
    });
  }
  values.set(spec.name, value);
}

function globalsOf(values: ReadonlyMap<string, FlagValue>): Globals {
  const project = values.get("project");
  return {
    project: typeof project === "string" ? project : undefined,
    json: values.has("json"),
    debug: values.has("debug"),
    help: values.has("help"),
    version: values.has("version"),
  };
}

/**
 * Reads the command path from the leading words, then arguments and flags. Global flags may stand
 * anywhere. A string flag takes the next token as its value whatever it starts with, and `--` ends
 * the flags.
 */
export function parseLine(argv: readonly string[], registry: Registry): ParsedLine {
  let path: string[] = [];
  let command: CommandSpec | undefined;
  const args: string[] = [];
  const flags = new Map<string, FlagValue>();
  const globals = new Map<string, FlagValue>();
  let flagsEnded = false;

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i] ?? "";
    if (!flagsEnded && token === "--") {
      flagsEnded = true;
      continue;
    }
    if (!flagsEnded && token.startsWith("-") && token !== "-") {
      const eq = token.indexOf("=");
      const shown = eq === -1 ? token : token.slice(0, eq);
      const name = shown.startsWith("--") ? shown.slice(2) : undefined;
      const global = GLOBAL_FLAGS.find((flag) => flag.name === name);
      const spec: FlagSpec | undefined =
        global ?? command?.flags?.find((flag) => flag.name === name);
      if (spec === undefined) {
        throw usageError(`unknown flag "${shown}"`, path, { flag: shown });
      }
      let value: string | undefined;
      if (spec.kind === "boolean") {
        if (eq !== -1) {
          throw usageError(`the flag "${shown}" takes no value`, path, { flag: shown });
        }
      } else if (eq !== -1) {
        value = token.slice(eq + 1);
      } else {
        i++;
        value = argv[i];
        if (value === undefined) {
          throw usageError(`the flag "${shown}" needs a value`, path, { flag: shown });
        }
      }
      store(global === undefined ? flags : globals, spec, value, path);
      continue;
    }
    if (command !== undefined) {
      args.push(token);
      continue;
    }
    const next = [...path, token];
    command = registry.find(next);
    if (command === undefined && !registry.isGroup(next)) {
      const name = next.join(" ");
      throw usageError(`unknown command "${name}"`, path, { command: name });
    }
    path = next;
  }

  return { path, command, args, flags, globals: globalsOf(globals) };
}

/** The checks that `--help` and `--version` skip: a full command path, arguments and required flags. */
export function checkComplete(line: ParsedLine): CommandSpec {
  const { command, path } = line;
  if (command === undefined) {
    const name = path.join(" ");
    throw usageError(`"${name}" needs a command`, path, { command: name });
  }
  const specs = command.args ?? [];
  const extra = line.args[specs.length];
  if (extra !== undefined) {
    throw usageError(`unexpected argument "${extra}"`, path, { argument: extra });
  }
  const missing = specs[line.args.length];
  if (missing !== undefined && !missing.optional) {
    throw usageError(`missing argument <${missing.name}>`, path, { argument: missing.name });
  }
  for (const flag of command.flags ?? []) {
    if (flag.required && !line.flags.has(flag.name)) {
      throw usageError(`missing flag "--${flag.name}"`, path, { flag: `--${flag.name}` });
    }
  }
  return command;
}
