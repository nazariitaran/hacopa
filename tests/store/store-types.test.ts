import { expect, test } from "bun:test";
import type { Store } from "../../src/store/store.ts";

/** The members of `T` that are not methods returning a promise. */
type NotAsync<T> = {
  [K in keyof T]-?: T[K] extends (...args: never[]) => Promise<unknown> ? never : K;
}[keyof T];

type Expect<T extends true> = T;
type IsNever<T> = [T] extends [never] ? true : false;

// The type check (`tsc`) is the test: it fails when a member of Store does not return a promise.
export type StoreIsAsync = Expect<IsNever<NotAsync<Store>>>;

// @ts-expect-error a method that returns a plain value fails the check
export type SyncMethodFails = Expect<IsNever<NotAsync<{ get(): number }>>>;

// @ts-expect-error a property that is not a method fails the check
export type PropertyFails = Expect<IsNever<NotAsync<{ name: Promise<string> }>>>;

test("every Store method returns a promise", () => {
  const checked: StoreIsAsync = true;
  expect(checked).toBe(true);
});
