import type { OpenTarget } from "../core/open-target.ts";
import { parseLine } from "./args.ts";
import { type CommandSpec, createRegistry } from "./registry.ts";

/** What the TUI starts with: the project `--project` names, and the screen to open over its page. */
export interface TuiLine {
  readonly project?: string;
  readonly open?: OpenTarget;
}

const TICKET_ID = /^[1-9][0-9]*$/;

const OPEN_COMMANDS: Readonly<Record<string, OpenTarget["kind"]>> = {
  "ticket open": "ticket",
  "page open": "page",
  "plan open": "plan",
  "milestone open": "milestone",
};

function targetOf(kind: OpenTarget["kind"], ref: string): OpenTarget | undefined {
  if (kind !== "ticket") return { kind, name: ref };
  const id = Number(ref);
  return TICKET_ID.test(ref) && Number.isSafeInteger(id) ? { kind, id } : undefined;
}

/**
 * The line the TUI runs in a terminal: none, only `--project <name>`, or an open command with at
 * most `--project`. Undefined for any other line, a malformed one included, so the CLI runs it and
 * reports what is wrong.
 */
export function tuiLine(
  argv: readonly string[],
  commands: readonly CommandSpec[],
): TuiLine | undefined {
  let parsed: ReturnType<typeof parseLine>;
  try {
    parsed = parseLine(argv, createRegistry(commands));
  } catch {
    return undefined;
  }
  const { globals, command, args } = parsed;
  if (globals.json || globals.debug || globals.help || globals.version) return undefined;
  if (globals.project === "") return undefined;
  const project = globals.project === undefined ? {} : { project: globals.project };
  if (parsed.path.length === 0) {
    const [first] = argv;
    const bare =
      argv.length === 0 ||
      (argv.length === 2 && first === "--project") ||
      (argv.length === 1 && first?.startsWith("--project=") === true);
    return bare ? project : undefined;
  }
  const kind = command === undefined ? undefined : OPEN_COMMANDS[command.name];
  const [ref] = args;
  if (kind === undefined || ref === undefined || args.length !== 1) return undefined;
  const open = targetOf(kind, ref);
  return open === undefined ? undefined : { ...project, open };
}
