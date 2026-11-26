import { HacopaError } from "../core/errors.ts";
import { sanitize } from "../core/sanitize.ts";
import type { CommandOutput } from "./registry.ts";

const UNESCAPED_CONTROLS = /[\u007f-\u009f]/g;

/**
 * One line of JSON. `JSON.stringify` escapes C0 controls but leaves DEL and the C1 range raw, and a
 * raw C1 character can start an escape sequence, so those are escaped too. They can only stand
 * inside strings, so the replacement keeps the document valid.
 */
export function encodeJson(value: unknown): string {
  const json = JSON.stringify(value).replace(
    UNESCAPED_CONTROLS,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
  return `${json}\n`;
}

/** The plans a ticket or milestone write gave new etags, as one line. */
export function changedPlansText(ids: readonly number[]): string {
  if (ids.length === 0) return "no plan changed";
  return `${ids.length} ${ids.length === 1 ? "plan" : "plans"} changed: ${ids.join(", ")}`;
}

function line(text: string): string {
  return text === "" || text.endsWith("\n") ? text : `${text}\n`;
}

export function renderOutput(output: CommandOutput, json: boolean): string {
  if (json) return encodeJson(output.value);
  return sanitize(line(output.text ?? JSON.stringify(output.value, null, 2)));
}

/** Anything that is not a HacopaError is reported without its message, which may hold content. */
export function asHacopaError(error: unknown): HacopaError {
  return error instanceof HacopaError
    ? error
    : new HacopaError("unexpected", "an unexpected error stopped the command");
}

/** Without `--json` an error is one line. */
export function renderError(error: HacopaError, json: boolean): string {
  if (json) {
    return encodeJson({
      error: { code: error.code, message: error.message, details: error.details },
    });
  }
  return `hacopa: ${sanitize(error.message).replace(/\s+/g, " ")}\n`;
}
