import {
  type ArgSpec,
  BUILT_IN_COMMANDS,
  builtInCommand,
  type CommandHelpSpec,
  type CommandOutput,
  type FlagSpec,
  GLOBAL_FLAGS,
  type Registry,
} from "./registry.ts";

function placeholder(flag: FlagSpec): string {
  return flag.value ?? (flag.body ? "-" : flag.name);
}

function flagForm(flag: FlagSpec): string {
  const short = flag.short === undefined ? "" : `-${flag.short}, `;
  if (flag.kind === "boolean") return `${short}--${flag.name}`;
  const value = placeholder(flag);
  return `${short}--${flag.name} ${value === "-" ? "-" : `<${value}>`}`;
}

function usageForm(flag: FlagSpec): string {
  const form = flag.required ? flagForm(flag) : `[${flagForm(flag)}]`;
  return flag.kind === "strings" ? `${form}...` : form;
}

function flagSummary(flag: FlagSpec): string {
  const notes = [
    flag.required ? "required" : undefined,
    flag.kind === "strings" ? "repeatable" : undefined,
    flag.body ? `"-" reads stdin` : undefined,
  ].filter((note) => note !== undefined);
  return notes.length === 0 ? flag.summary : `${flag.summary} (${notes.join(", ")})`;
}

function argForm(arg: {
  readonly name: string;
  readonly optional?: boolean;
  readonly rest?: boolean;
}): string {
  const form = `<${arg.name}>${arg.rest ? "..." : ""}`;
  return arg.optional ? `[${form}]` : form;
}

function argSummary(arg: ArgSpec): string {
  const notes = [
    arg.optional ? "optional" : undefined,
    arg.body ? `"-" reads stdin` : undefined,
  ].filter((note) => note !== undefined);
  return notes.length === 0 ? arg.summary : `${arg.summary} (${notes.join(", ")})`;
}

function usageLine(command: CommandHelpSpec): string {
  return [
    "hacopa",
    command.name,
    ...(command.args ?? []).map(argForm),
    ...(command.flags ?? []).map(usageForm),
  ].join(" ");
}

function table(rows: readonly (readonly [string, string])[]): string[] {
  const width = Math.max(...rows.map(([left]) => left.length));
  return rows.map(([left, right]) => `  ${left.padEnd(width)}  ${right}`);
}

function section(title: string, rows: readonly (readonly [string, string])[]): string[] {
  return rows.length === 0 ? [] : ["", `${title}:`, ...table(rows)];
}

function flagJson(flag: FlagSpec): object {
  return {
    name: flag.name,
    ...(flag.short === undefined ? {} : { short: flag.short }),
    kind: flag.kind,
    ...(flag.kind === "boolean" ? {} : { value: placeholder(flag) }),
    required: flag.required === true,
    body: flag.body === true,
    summary: flag.summary,
  };
}

const globalRows = GLOBAL_FLAGS.map((flag) => [flagForm(flag), flag.summary] as const);

function commandHelp(command: CommandHelpSpec): CommandOutput {
  const args = command.args ?? [];
  const flags = command.flags ?? [];
  const usage = usageLine(command);
  const text = [
    `Usage: ${usage}`,
    "",
    command.summary,
    ...("alias" in command ? ["", `Also "hacopa ${command.alias}".`] : []),
    ...section(
      "Arguments",
      args.map((arg) => [argForm(arg), argSummary(arg)]),
    ),
    ...section(
      "Flags",
      flags.map((flag) => [flagForm(flag), flagSummary(flag)]),
    ),
    ...section("Global flags", globalRows),
  ];
  return {
    value: {
      command: command.name,
      ...("alias" in command ? { alias: command.alias } : {}),
      summary: command.summary,
      usage,
      args: args.map((arg) => ({
        name: arg.name,
        summary: arg.summary,
        ...(arg.optional ? { optional: true } : {}),
        ...(arg.body ? { body: true } : {}),
        ...(arg.rest ? { rest: true } : {}),
      })),
      flags: flags.map(flagJson),
      globalFlags: GLOBAL_FLAGS.map(flagJson),
    },
    text: text.join("\n"),
  };
}

function listHelp(
  path: readonly string[],
  registered: readonly CommandHelpSpec[],
  version: string,
): CommandOutput {
  const commands = path.length === 0 ? [...BUILT_IN_COMMANDS, ...registered] : registered;
  const usage = ["hacopa", ...path, "<command>", "[flags]"].join(" ");
  const text = [
    ...(path.length === 0 ? [`hacopa ${version}, a terminal project tracker`, ""] : []),
    `Usage: ${usage}`,
    ...section(
      "Commands",
      commands.map((command) => [
        "alias" in command ? `${command.name}, ${command.alias}` : command.name,
        command.summary,
      ]),
    ),
    ...section("Global flags", globalRows),
    "",
    `Run "hacopa help <command>" for a command's arguments and flags.`,
  ];
  return {
    value: {
      usage,
      commands: commands.map((command) => ({
        name: command.name,
        ...("alias" in command ? { alias: command.alias } : {}),
        summary: command.summary,
      })),
      globalFlags: GLOBAL_FLAGS.map(flagJson),
    },
    text: text.join("\n"),
  };
}

/** Help for the whole CLI, for a group such as `ticket`, or for one command. */
export function helpFor(
  registry: Registry,
  path: readonly string[],
  version: string,
): CommandOutput {
  const command = registry.find(path) ?? (path.length === 1 ? builtInCommand(path[0]) : undefined);
  return command === undefined
    ? listHelp(
        path,
        registry.under(path).filter((listed) => listed.hidden !== true),
        version,
      )
    : commandHelp(command);
}
