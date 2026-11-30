import { expect } from "bun:test";
import { type ErrorCode, type ErrorDetails, HacopaError } from "../src/core/errors.ts";

export interface ExpectedHacopaError {
  readonly code?: ErrorCode;
  readonly details?: ErrorDetails;
  readonly rule?: string;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    "then" in value &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

function catchAsync(promise: PromiseLike<unknown>): Promise<HacopaError> {
  return Promise.resolve(promise).then(
    () => {
      throw new Error("expected a HacopaError");
    },
    (error) => {
      if (error instanceof HacopaError) return error;
      throw error;
    },
  );
}

function assertExpected(error: HacopaError, expected: ExpectedHacopaError): HacopaError {
  if (expected.code !== undefined) expect(error.code).toBe(expected.code);
  if (expected.rule !== undefined) expect(error.details.rule).toBe(expected.rule);
  if (expected.details !== undefined) expect(error.details).toEqual(expected.details);
  return error;
}

export function catchHacopaError(work: PromiseLike<unknown>): Promise<HacopaError>;
export function catchHacopaError(work: () => PromiseLike<unknown>): Promise<HacopaError>;
export function catchHacopaError(work: () => unknown): HacopaError;
export function catchHacopaError(
  work: PromiseLike<unknown> | (() => unknown),
): HacopaError | Promise<HacopaError> {
  if (typeof work !== "function") return catchAsync(work);
  try {
    const result = work();
    if (isPromiseLike(result)) return catchAsync(result);
  } catch (error) {
    if (error instanceof HacopaError) return error;
    throw error;
  }
  throw new Error("expected a HacopaError");
}

export function expectHacopaError(
  work: PromiseLike<unknown>,
  expected: ExpectedHacopaError,
): Promise<HacopaError>;
export function expectHacopaError(
  work: () => PromiseLike<unknown>,
  expected: ExpectedHacopaError,
): Promise<HacopaError>;
export function expectHacopaError(work: () => unknown, expected: ExpectedHacopaError): HacopaError;
export function expectHacopaError(
  work: PromiseLike<unknown> | (() => unknown),
  expected: ExpectedHacopaError,
): HacopaError | Promise<HacopaError> {
  const caught = typeof work === "function" ? catchHacopaError(work) : catchHacopaError(work);
  if (isPromiseLike(caught)) {
    return caught.then((error) => assertExpected(error, expected));
  }
  return assertExpected(caught, expected);
}
