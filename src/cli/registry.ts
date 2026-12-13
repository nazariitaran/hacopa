import type { Logger } from "../log/logger.ts";
import type { ProjectHandle } from "../service/projects.ts";
import type { Env } from "./io.ts";

/** `strings` is a repeatable string flag, as in `--tag a --tag b`. */
export type FlagKind = "boolean" | "string" | "strings";

export interface FlagSpec {
  /** Without the dashes, as in `depends-on`. */
  readonly name: string;
  readonly kind: FlagKind;
  readonly summary: string;
  /** The placeholder in help, as in `--title <title>`. */
  readonly value?: string;
  readonly required?: boolean;
  /** Given `-`, the flag's value is all of stdin. */
  readonly body?: boolean;
  /** A one-letter form, as `h` for `-h`; only a global flag has one. */
  readonly short?: string;
}

export interface ArgSpec {
  readonly name: string;
  readonly summary: string;
  /** An optional trailing argument may be omitted. */
  readonly optional?: boolean;
  /** Given `-`, the argument's value is all of stdin. */
  readonly body?: boolean;
  /** The last argument may take the rest of the line: its words, joined with a space. */
  readonly rest?: boolean;
}

export interface CommandOutput {
  /** Printed with `--json`: an object, or an array for a list. */
  readonly value: object;
  /** Printed without `--json`. When absent, the value prints as indented JSON. */
  readonly text?: string;
}

/** What a handler gets. Flag and argument names are the ones in the command's spec. */
export interface Call {
  readonly cwd: string;
  readonly env: Env;
  /** The `--project` value as typed. */
  readonly project: string | undefined;
  readonly debug: boolean;
  /** The call's logger. Project lookup calls `setProject` on it once the call's project is known. */
  readonly log: Logger;
  arg(name: string): string;
  optionalArg(name: string): string | undefined;
  string(name: string): string | undefined;
  strings(name: string): readonly string[];
  boolean(name: string): boolean;
  /**
   * The call's project, for a command whose spec sets `needsProject`. The handler passes it to
   * service functions; the runner closes it once the handler returns or throws.
   */
  resolvedProject(): ProjectHandle;
}

/** What a spec's `check` and `needsProject` can read: the call's arguments and flags. */
export type CallLine = Pick<Call, "arg" | "optionalArg" | "string" | "strings" | "boolean">;

export interface CommandSpec {
  /** The command path, words separated by a space, as in `ticket create`. */
  readonly name: string;
  readonly summary: string;
  /** Left out of help's lists, and so of the docs; it runs, and `help <command>` still shows it. */
  readonly hidden?: boolean;
  /** Arguments in order; any optional arguments must trail the required ones. */
  readonly args?: readonly ArgSpec[];
  readonly flags?: readonly FlagSpec[];
  /**
   * Checks the arguments and flags before the project is looked up or stdin is read, so a malformed
   * argument is a usage error wherever the call runs. A body flag or argument still holds `-` here.
   */
  readonly check?: (line: CallLine) => void | Promise<void>;
  /**
   * The runner finds and opens the call's project before `run`, and fails with `no-project`. A
   * function decides from the call's arguments and flags; it is called after `check` and before the
   * project opens, so it may throw a usage or validation error.
   */
  readonly needsProject?: boolean | ((line: CallLine) => boolean | Promise<boolean>);
  readonly run: (call: Call) => CommandOutput | Promise<CommandOutput>;
}

export const GLOBAL_FLAGS = [
  { name: "project", kind: "string", value: "name", summary: "the project to use" },
  { name: "json", kind: "boolean", summary: "print one JSON document" },
  { name: "debug", kind: "boolean", summary: "log at the debug level, mirrored to stderr" },
  { name: "help", short: "h", kind: "boolean", summary: "show help" },
  { name: "version", kind: "boolean", summary: "print the version" },
] as const satisfies readonly FlagSpec[];

/** What help shows of a command: a `CommandSpec` without its handler. */
export type CommandHelpSpec = Pick<CommandSpec, "name" | "summary" | "args" | "flags">;

/**
 * Words the parser reads as the global flags: `help [<command>...]` as `--help` and `version` as
 * `--version`, so they skip what the flags skip. An alias reads as its command's name. No
 * registered command may start with a name or an alias.
 */
export const BUILT_IN_COMMANDS = [
  {
    name: "help",
    alias: "h",
    summary: "show help for hacopa, a group or a command, as -h or --help does",
    args: [
      { name: "command", summary: "a group or a command, as in ticket create", optional: true },
    ],
  },
  { name: "version", summary: "print the version, as --version does" },
] as const satisfies readonly (CommandHelpSpec & { readonly alias?: string })[];

export type BuiltInCommand = (typeof BUILT_IN_COMMANDS)[number];

export function builtInCommand(word: string | undefined): BuiltInCommand | undefined {
  return BUILT_IN_COMMANDS.find(
    (command) => command.name === word || ("alias" in command && command.alias === word),
  );
}

export interface Registry {
  readonly commands: readonly CommandSpec[];
  find(path: readonly string[]): CommandSpec | undefined;
  /** True when the path is the start of at least one longer command, as `ticket` is. */
  isGroup(path: readonly string[]): boolean;
  under(path: readonly string[]): readonly CommandSpec[];
}

const WORD = /^[a-z][a-z0-9-]*$/;

function words(name: string): string[] {
  return name.split(" ");
}

function startsWith(path: readonly string[], prefix: readonly string[]): boolean {
  return prefix.every((word, i) => path[i] === word);
}

function check(commands: readonly CommandSpec[]): void {
  const globals = new Set<string>(GLOBAL_FLAGS.map((flag) => flag.name));
  const names = new Set<string>();
  for (const command of commands) {
    const where = `command "${command.name}"`;
    if (!words(command.name).every((word) => WORD.test(word))) {
      throw new Error(`${where}: each word must match ${WORD}`);
    }
    if (builtInCommand(words(command.name)[0]) !== undefined) {
      throw new Error(`${where} starts with a built-in command`);
    }
    if (names.has(command.name)) throw new Error(`${where} is registered twice`);
    names.add(command.name);
    const flags = new Set<string>();
    for (const flag of command.flags ?? []) {
      if (!WORD.test(flag.name)) throw new Error(`${where}: the flag "${flag.name}" is malformed`);
      if (globals.has(flag.name)) throw new Error(`${where}: "--${flag.name}" is a global flag`);
      if (flag.short !== undefined) {
        throw new Error(
          `${where}: "--${flag.name}" has a short form, which only a global flag has`,
        );
      }
      if (flags.has(flag.name)) throw new Error(`${where}: "--${flag.name}" is listed twice`);
      if (flag.body && flag.kind !== "string") {
        throw new Error(`${where}: the body flag "--${flag.name}" must be a string flag`);
      }
      if (flag.required && flag.kind === "boolean") {
        throw new Error(`${where}: the boolean flag "--${flag.name}" cannot be required`);
      }
      flags.add(flag.name);
    }
    const args = new Set<string>();
    let sawOptional = false;
    const specs = command.args ?? [];
    for (const [index, arg] of specs.entries()) {
      if (args.has(arg.name))
        throw new Error(`${where}: the argument "${arg.name}" is listed twice`);
      if (arg.rest && (index !== specs.length - 1 || arg.body)) {
        throw new Error(`${where}: only the last argument, and not a body, can take the rest`);
      }
      if (arg.optional) sawOptional = true;
      else if (sawOptional) {
        throw new Error(`${where}: required argument "${arg.name}" follows an optional one`);
      }
      args.add(arg.name);
    }
  }
  for (const command of commands) {
    for (const other of commands) {
      if (other !== command && startsWith(words(other.name), words(command.name))) {
        throw new Error(`command "${command.name}" is also the start of "${other.name}"`);
      }
    }
  }
}

/** Throws a plain Error on a malformed spec: that is a bug in hacopa, not a usage error. */
export function createRegistry(commands: readonly CommandSpec[]): Registry {
  check(commands);
  const byName = new Map(commands.map((command) => [command.name, command]));
  const under = (path: readonly string[]) =>
    commands.filter((command) => startsWith(words(command.name), path));
  return {
    commands,
    find: (path) => byName.get(path.join(" ")),
    isGroup: (path) =>
      path.length > 0 && under(path).some((command) => words(command.name).length > path.length),
    under,
  };
}
