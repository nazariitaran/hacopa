import { describe, expect, test } from "bun:test";
import {
  changedDependencies,
  checkDependencies,
  type DependencyGraph,
  dependencyCycle,
  dependentsOf,
} from "../../src/core/dependencies.ts";
import { HacopaError } from "../../src/core/errors.ts";
import { hasCycle, isCycleOf, withDependencies } from "../fixtures/dependencies.ts";
import { generator } from "../fixtures/tickets.ts";

function graphOf(edges: Record<number, number[]>, tickets = 5): DependencyGraph {
  return new Map(Array.from({ length: tickets }, (_, n) => [n + 1, edges[n + 1] ?? []]));
}

function refusal(check: () => void): [string, string, unknown] | undefined {
  try {
    check();
  } catch (error) {
    if (error instanceof HacopaError) return [error.code, error.message, error.details];
    throw error;
  }
  return undefined;
}

describe("checking a ticket's new dependencies", () => {
  test("accepts tickets that exist and close no cycle", () => {
    const graph = graphOf({ 2: [1], 3: [1, 2] });
    expect(refusal(() => checkDependencies(graph, [2, 3], 4))).toBeUndefined();
    expect(refusal(() => checkDependencies(graph, [], 1))).toBeUndefined();
    expect(refusal(() => checkDependencies(graph, [1, 5]))).toBeUndefined();
  });

  test("refuses an unknown id, naming every unknown id", () => {
    const graph = graphOf({});
    expect(refusal(() => checkDependencies(graph, [2, 7], 1))).toEqual([
      "validation",
      "cannot depend on ticket 7: it does not exist",
      { rule: "unknown-dependency", ids: [7] },
    ]);
    expect(refusal(() => checkDependencies(graph, [9, 2, 0, 7]))).toEqual([
      "validation",
      "cannot depend on tickets 0, 7, 9: they do not exist",
      { rule: "unknown-dependency", ids: [0, 7, 9] },
    ]);
  });

  test("refuses a ticket that depends on itself", () => {
    expect(refusal(() => checkDependencies(graphOf({}), [2, 3], 3))).toEqual([
      "validation",
      "ticket 3 cannot depend on itself",
      { rule: "self-dependency", id: 3 },
    ]);
  });

  test("refuses a two-ticket cycle, with its path", () => {
    expect(refusal(() => checkDependencies(graphOf({ 1: [2] }), [1], 2))).toEqual([
      "validation",
      "ticket 2 cannot depend on ticket 1: it would make the cycle 2 -> 1 -> 2",
      { rule: "cycle", id: 2, path: [2, 1, 2] },
    ]);
  });

  test("refuses a three-ticket cycle, with its path", () => {
    expect(refusal(() => checkDependencies(graphOf({ 1: [2], 2: [3] }), [4, 1], 3))).toEqual([
      "validation",
      "ticket 3 cannot depend on ticket 1: it would make the cycle 3 -> 1 -> 2 -> 3",
      { rule: "cycle", id: 3, path: [3, 1, 2, 3] },
    ]);
  });

  test("gives the shortest cycle", () => {
    const graph = graphOf({ 1: [2], 2: [3], 3: [5], 4: [5] });
    expect(dependencyCycle(graph, 5, [1, 4])).toEqual([5, 4, 5]);
  });
});

describe("the tickets that depend on a ticket", () => {
  test("follows every path back to it, and leaves the ticket itself out", () => {
    const graph = graphOf({ 1: [5], 2: [1], 3: [2], 4: [3, 5], 5: [2] }, 6);
    expect([...dependentsOf(graph, 2)].sort()).toEqual([1, 3, 4, 5]);
    expect([...dependentsOf(graph, 4)]).toEqual([]);
    expect([...dependentsOf(graph, 6)]).toEqual([]);
  });

  test("are exactly the tickets that would close a cycle, on random graphs", () => {
    const random = generator(11);
    const tickets = 25;
    for (let round = 0; round < 200; round++) {
      const edges: Record<number, number[]> = {};
      for (let ticket = 2; ticket <= tickets; ticket++) {
        edges[ticket] = [1 + Math.floor(random() * (ticket - 1))];
      }
      const graph = graphOf(edges, tickets);
      const id = 1 + Math.floor(random() * tickets);
      const dependents = dependentsOf(graph, id);
      for (let other = 1; other <= tickets; other++) {
        if (other === id) continue;
        const closes = dependencyCycle(graph, id, [other]) !== undefined;
        expect(dependents.has(other)).toBe(closes);
      }
    }
  });
});

describe("a change of dependencies", () => {
  test("replaces the set, then adds and removes, sorted; removing an absent id does nothing", () => {
    expect(changedDependencies([3, 1], {})).toBeUndefined();
    expect(changedDependencies([3, 1], { title: "x" })).toBeUndefined();
    expect(changedDependencies([3, 1], { addDeps: [2, 2] })).toEqual([1, 2, 3]);
    expect(changedDependencies([3, 1], { removeDeps: [3, 9] })).toEqual([1]);
    expect(changedDependencies([3, 1], { dependsOn: [5, 4], addDeps: [6] })).toEqual([4, 5, 6]);
    expect(changedDependencies([3, 1], { dependsOn: [] })).toEqual([]);
    expect(changedDependencies([], { addDeps: [2], removeDeps: [2] })).toEqual([]);
  });
});

describe("against a reference check", () => {
  test("10,000 random changes over 30 tickets get the reference's answer", () => {
    const random = generator(7);
    const pick = (n: number) => Math.floor(random() * n);
    const tickets = 30;
    let graph = graphOf({}, tickets);
    let accepted = 0;
    for (let step = 0; step < 10_000; step++) {
      const ticket = 1 + pick(tickets);
      const current = graph.get(ticket) ?? [];
      const dependsOn =
        random() < 0.8
          ? changedDependencies(current, { addDeps: [1 + pick(tickets + 2)] })
          : changedDependencies(current, {
              dependsOn: Array.from({ length: pick(4) }, () => 1 + pick(tickets)),
            });
      if (dependsOn === undefined) throw new Error("a change of dependencies gave none");
      const candidate = withDependencies(graph, ticket, dependsOn);
      const expected = dependsOn.includes(ticket)
        ? "self-dependency"
        : dependsOn.some((id) => id > tickets)
          ? "unknown-dependency"
          : hasCycle(candidate)
            ? "cycle"
            : undefined;
      let rule: unknown;
      try {
        checkDependencies(graph, dependsOn, ticket);
      } catch (error) {
        if (!(error instanceof HacopaError)) throw error;
        rule = error.details.rule;
        if (rule === "cycle" && !isCycleOf(candidate, ticket, error.details.path as number[])) {
          throw new Error(`step ${step}: the path is not a cycle of the graph`);
        }
      }
      if (rule !== expected) {
        throw new Error(`step ${step}: got ${String(rule)}, expected ${String(expected)}`);
      }
      if (rule === undefined) {
        graph = candidate;
        accepted++;
      }
      if (hasCycle(graph)) throw new Error(`step ${step}: the graph has a cycle`);
    }
    expect(accepted).toBeGreaterThan(1000);
  });
});
