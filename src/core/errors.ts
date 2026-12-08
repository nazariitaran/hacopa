export const ERROR_CODES = [
  "usage",
  "no-project",
  "not-found",
  "name-taken",
  "project-exists",
  "validation",
  "conflict",
  "archived",
  "schema-version",
  "unexpected",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export type ErrorDetails = { readonly [key: string]: JsonValue };

/** The message names ids and things hacopa defines, never ticket content. */
export class HacopaError extends Error {
  override readonly name = "HacopaError";
  readonly code: ErrorCode;
  readonly details: ErrorDetails;

  constructor(code: ErrorCode, message: string, details: ErrorDetails = {}) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

export function exitCodeOf(code: ErrorCode): 1 | 2 {
  return code === "usage" ? 2 : 1;
}

/**
 * An error's name and stack frames, never its message, which may hold content. A stack whose first
 * lines are not the name and message gives no frames, since a line of the message could look like one.
 */
export function redactedStack(error: Error): string {
  const stack = error.stack ?? "";
  const header = error.message === "" ? error.name : `${error.name}: ${error.message}`;
  const rows = stack.startsWith(header) ? stack.slice(header.length).split("\n") : [];
  return [error.name, ...rows.filter((row) => /^\s+at /.test(row))].join("\n");
}
