import { expect } from "bun:test";
import type { TestRendererSetup } from "@opentui/core/testing";
import { act } from "react";
import { median } from "../tests/tui/pty.ts";

export { median };

export interface Measured {
  readonly what: string;
  readonly times: readonly number[];
  readonly budgetMs: number;
}

/** Prints every measurement, then fails on those whose median is over budget. */
export function expectWithinBudgets(measured: readonly Measured[]): void {
  const missed: string[] = [];
  for (const { what, times, budgetMs } of measured) {
    const ms = median(times);
    const met = ms < budgetMs;
    if (!met) missed.push(what);
    console.log(
      `${what}: median ${ms.toFixed(2)} ms (min ${Math.min(...times).toFixed(2)}, max ` +
        `${Math.max(...times).toFixed(2)}, ${times.length} runs), budget ${budgetMs} ms: ` +
        (met ? "met" : "missed"),
    );
  }
  expect(missed).toEqual([]);
}

/** The times of `runs` calls of `run`, after `warmUps` untimed ones. */
export function timesOf(run: () => unknown, runs: number, warmUps: number): number[] {
  for (let i = 0; i < warmUps; i++) run();
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const started = performance.now();
    run();
    times.push(performance.now() - started);
  }
  return times;
}

/** Times a change, made inside `act()`, and the frame it draws. */
export async function timedFrame(setup: TestRendererSetup, change: () => unknown): Promise<number> {
  const started = performance.now();
  await act(async () => {
    await change();
  });
  await act(async () => {
    await setup.renderOnce();
  });
  return performance.now() - started;
}

/**
 * A cursor walk over `span + 1` rows: down `span` times, up `span` times, and so on. Gives the key
 * of each run and the row the cursor is on after it, counted from 0.
 */
export function walk(run: number, span: number): { direction: "down" | "up"; row: number } {
  const at = run % (2 * span);
  return at < span
    ? { direction: "down", row: at + 1 }
    : { direction: "up", row: 2 * span - at - 1 };
}
