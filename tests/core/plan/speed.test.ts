import { describe, expect, test } from "bun:test";
import { cellGeometry } from "../../../src/core/plan/geometry.ts";
import { LANE_KINDS } from "../../../src/core/plan/lanes.ts";
import { layoutPlan, type PlanInput } from "../../../src/core/plan/layout.ts";
import { traceOf } from "../../../src/core/plan/trace.ts";
import { GENERATED_ASSIGNEES, generatedPlan } from "../../fixtures/plans.ts";

// Other processes may share the machine, so a miss is measured once more before it fails.

function median(run: () => unknown, runs: number, warmUps: number): number {
  for (let i = 0; i < warmUps; i++) run();
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const started = performance.now();
    run();
    times.push(performance.now() - started);
  }
  times.sort((a, b) => a - b);
  return times[times.length >> 1] ?? Number.NaN;
}

function budget(name: string, run: () => unknown, limitMs: number): void {
  const measure = () => median(run, 100, 10);
  let ms = measure();
  if (ms >= limitMs) ms = Math.min(ms, measure());
  console.log(`${name}: median ${ms.toFixed(2)} ms over 100 runs`);
  expect(ms).toBeLessThan(limitMs);
}

const tickets = generatedPlan();
const input: PlanInput = { tickets, outside: new Map(), lanes: LANE_KINDS.assignee };

describe("the generated 1,000-ticket plan", () => {
  const graph = layoutPlan(input);

  test("has 8 assignee lanes, 40 steps and 3,000 dependencies, each to an earlier step", () => {
    expect(graph.layout.nodes).toHaveLength(1000);
    expect(graph.layout.lanes.map((lane) => lane.name)).toEqual([...GENERATED_ASSIGNEES]);
    expect(graph.layout.steps).toBe(40);
    expect(graph.layout.problems).toEqual([]);
    let dependencies = 0;
    for (const ticket of tickets) {
      for (const dep of ticket.dependsOn) {
        dependencies++;
        expect(graph.nodes.get(dep)?.step ?? 99).toBeLessThan(
          graph.nodes.get(ticket.id)?.step ?? 0,
        );
      }
    }
    expect(dependencies).toBe(3000);
  });

  test("lays out and measures at a median under 20 ms", () => {
    budget("layout and geometry", () => cellGeometry(layoutPlan(input), "normal"), 20);
  });

  test("traces a card at a median under 2 ms", () => {
    const middle = tickets[500]?.id ?? 0;
    expect(traceOf(graph, middle).needs.length).toBeGreaterThan(0);
    expect(traceOf(graph, middle).unblocks.length).toBeGreaterThan(0);
    budget("trace", () => traceOf(graph, middle), 2);
  });
});
