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

  /** `cause` is the error this one reports, which the log keeps and the message does not show. */
  constructor(
    code: ErrorCode,
    message: string,
    details: ErrorDetails = {},
    options: { readonly cause?: unknown } = {},
  ) {
    super(message, options);
    this.code = code;
    this.details = details;
  }
}

export function hasCode(error: unknown, code: ErrorCode): error is HacopaError {
  return error instanceof HacopaError && error.code === code;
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

/** `redactedStack()`, followed by its cause's, so the root of an error that wraps another is kept. */
export function errorTrace(error: Error): string {
  const own = redactedStack(error);
  return error.cause instanceof Error ? `${own}\nCaused by: ${redactedStack(error.cause)}` : own;
}

/** The numbers among a HacopaError's details, such as an id or a schema version, never content. */
export function numberDetails(error: HacopaError): Record<string, number> {
  const numbers: Record<string, number> = {};
  for (const [key, value] of Object.entries(error.details)) {
    if (typeof value === "number" && Number.isFinite(value)) numbers[key] = value;
  }
  return numbers;
}
