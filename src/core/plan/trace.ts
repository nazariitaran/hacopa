import { HacopaError } from "../errors.ts";
import type { PlanGraph } from "./layout.ts";

/** What a card needs and what it unblocks, through every path of the plan's edges, as ticket ids. */
export interface PlanTrace {
  readonly origin: number;
  /** Every card the origin waits for, in layout order. */
  readonly needs: readonly number[];
  /** Every card that waits for the origin, in layout order. */
  readonly unblocks: readonly number[];
}

export function notInPlan(id: number): HacopaError {
  return new HacopaError("validation", `ticket ${id} is not in the plan`, {
    rule: "not-in-plan",
    id,
  });
}

/** An outside card waits for no card, so a trace stops there. */
export function traceOf(graph: PlanGraph, origin: number): PlanTrace {
  if (!graph.nodes.has(origin)) throw notInPlan(origin);
  const reach = (next: ReadonlyMap<number, readonly number[]>): number[] => {
    const seen = new Set<number>([origin]);
    const queue = [origin];
    for (let head = 0; head < queue.length; head++) {
      for (const id of next.get(queue[head] as number) ?? []) {
        if (seen.has(id)) continue;
        seen.add(id);
        queue.push(id);
      }
    }
    seen.delete(origin);
    const ordered: number[] = [];
    for (const id of graph.nodes.keys()) if (seen.has(id)) ordered.push(id);
    return ordered;
  };
  return { origin, needs: reach(graph.waitsFor), unblocks: reach(graph.waitedOnBy) };
}
