import { HacopaError } from "../../core/errors.ts";
import type { KeyBindings } from "../../core/settings.ts";
import { type CommandName, commandName, type Logger } from "../../log/logger.ts";
import { userSettings } from "../../service/settings.ts";
import type { AppStore } from "../state/app-state.ts";
import type { KeyBindingProblem } from "./registry.ts";

type Env = Readonly<Record<string, string | undefined>>;

export interface UserKeyBindings {
  readonly keyBindings: KeyBindings;
  /** Why `settings.json` did not read; the defaults apply. */
  readonly error?: unknown;
}

export function userKeyBindings(env: Env): UserKeyBindings {
  try {
    return { keyBindings: userSettings(env).keyBindings };
  } catch (error) {
    return { keyBindings: {}, error };
  }
}

function describe(problem: KeyBindingProblem): string {
  switch (problem.rule) {
    case "unknown-command":
      return `keyBindings: there is no command ${problem.command}`;
    case "not-a-key":
      return `keyBindings: "${problem.key}" for ${problem.command} is not a key; ${problem.command} keeps its keys`;
    case "clash":
      return `keyBindings: ${problem.key} for ${problem.command} is ${problem.other}'s key too; ${problem.command} keeps its keys`;
  }
}

/** The notice for the settings error or the first problem, with how many more the log holds. */
export function keyBindingNotice(
  bindings: UserKeyBindings,
  problems: readonly KeyBindingProblem[],
): string | null {
  if (bindings.error !== undefined) {
    return bindings.error instanceof HacopaError
      ? bindings.error.message
      : "settings.json did not read; the default keys apply";
  }
  const [first] = problems;
  if (first === undefined) return null;
  const more = problems.length - 1;
  return more === 0 ? describe(first) : `${describe(first)} (${more} more in the log)`;
}

/** A command id from the settings file, when it has a command name's form. */
function loggedName(id: string): CommandName | null {
  try {
    return commandName(id);
  } catch {
    return null;
  }
}

/**
 * One warn line per problem, naming the command ids, with the rule in the event; never a key. A
 * settings file that did not read is a `tui.error` line.
 */
export function logKeyBindingProblems(
  log: Logger,
  bindings: UserKeyBindings,
  problems: readonly KeyBindingProblem[],
): void {
  if (bindings.error !== undefined) log.logError("tui.error", bindings.error);
  for (const problem of problems) {
    switch (problem.rule) {
      case "unknown-command":
        log.warn("tui.key-binding-unknown-command", {
          command: loggedName(problem.command),
        });
        break;
      case "not-a-key":
        log.warn("tui.key-binding-not-a-key", { command: problem.command });
        break;
      case "clash":
        log.warn("tui.key-binding-clash", { command: problem.command, other: problem.other });
        break;
    }
  }
}

/** Shows the key bindings' notice, unless opening the project left one of its own. */
export function showKeyBindingNotice(app: AppStore, notice: string | null): void {
  if (notice !== null && app.getState().notice === null) app.actions.showNotice(notice);
}
