import { expect, test } from "bun:test";
import { HacopaError } from "../../src/core/errors.ts";
import type { ProjectHandle } from "../../src/service/handle.ts";
import { openProject, resolveProject } from "../../src/service/projects.ts";
import { listTickets, updateTicket } from "../../src/service/tickets.ts";
import { hasCycle } from "../fixtures/dependencies.ts";
import { buildTicketFixture } from "../fixtures/tickets.ts";
import { freshHome } from "../workspace.ts";

const RUNS = 9;

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
}

/** The median time of `RUNS` calls of `work`, each followed by `undo`, which is not timed. */
async function medianMs(
  work: () => Promise<unknown>,
  undo: () => Promise<unknown>,
): Promise<number> {
  const times: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const start = performance.now();
    await work();
    times.push(performance.now() - start);
    await undo();
  }
  return median(times);
}

function reachable(graph: ReadonlyMap<number, readonly number[]>, from: number): number {
  const seen = new Set([from]);
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    for (const next of graph.get(queue[head] ?? from) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen.size;
}

async function refusal(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error) {
    if (error instanceof HacopaError) return error.details.rule;
    throw error;
  }
  return undefined;
}

test("on 4,000 tickets with 8,000 dependencies, adding one takes under 20 ms", async () => {
  const fixture = await buildTicketFixture({ home: freshHome(), dependencies: 8000 });
  const found = resolveProject({ cwd: "/", env: fixture.env, project: "bench" });
  const project: ProjectHandle = await openProject(found, fixture.env);
  try {
    const graph = new Map((await listTickets(project)).map((t) => [t.id, t.dependsOn]));
    expect([graph.size, [...graph.values()].flat().length]).toEqual([4000, 8000]);
    expect(hasCycle(graph)).toBe(false);

    // Every dependency points to a lower id, so nothing reaches ticket 4000: the check walks
    // everything the widest ticket reaches, then accepts.
    const own = graph.get(4000) ?? [];
    const widest = [...graph.keys()]
      .filter((id) => id !== 4000 && !own.includes(id))
      .map((id) => ({ id, reach: reachable(graph, id) }))
      .reduce((a, b) => (b.reach > a.reach ? b : a));
    expect(widest.reach).toBeGreaterThan(100);
    const accepted = await medianMs(
      () => updateTicket(project, 4000, { addDeps: [widest.id] }),
      () => updateTicket(project, 4000, { removeDeps: [widest.id] }),
    );
    expect(accepted).toBeLessThan(20);

    const first = graph.get(4000)?.[0] ?? 0;
    expect(await refusal(updateTicket(project, first, { addDeps: [4000] }))).toBe("cycle");
    const refused = await medianMs(
      () => refusal(updateTicket(project, first, { addDeps: [4000] })),
      async () => {},
    );
    expect(refused).toBeLessThan(20);
  } finally {
    await project.close();
  }
}, 30_000);

test("the fixture refuses more dependencies than its tickets can hold without a cycle", async () => {
  await expect(
    buildTicketFixture({ home: freshHome(), tickets: 3, dependencies: 4 }),
  ).rejects.toThrow("3 tickets cannot hold 4 dependencies");
  const fixture = await buildTicketFixture({ home: freshHome(), tickets: 3, dependencies: 3 });
  expect(fixture.rankOrder.length).toBe(3);
});
