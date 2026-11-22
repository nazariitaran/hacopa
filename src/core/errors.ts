export const ERROR_CODES = [
  "usage",
  "no-project",
  "not-found",
  "name-taken",
  "project-exists",
  "validation",
  "conflict",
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
