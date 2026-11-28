import { HacopaError } from "./errors.ts";
import type { TicketChange } from "./ticket.ts";

/**
 * A project's dependencies: every ticket's id, each mapped to the ids it depends on. An edge points
 * from a ticket to a ticket it depends on.
 */
export type DependencyGraph = ReadonlyMap<number, readonly number[]>;

/**
 * What the checks read of a graph: whether an id is a ticket, and what a ticket depends on. A
 * `DependencyGraph` is one; the store reads one ticket at a time, so a check costs what it walks.
 */
export interface DependencyLookup {
  has(id: number): boolean;
  get(id: number): readonly number[] | undefined;
}

/** The ids as a set, sorted. */
export function dependencySet(ids: readonly number[]): number[] {
  return [...new Set(ids)].sort((a, b) => a - b);
}

export function changesDependencies(change: TicketChange): boolean {
  return (
    change.dependsOn !== undefined ||
    change.addDeps !== undefined ||
    change.removeDeps !== undefined
  );
}

/**
 * The ticket's dependencies after `change`, sorted, or undefined when the change leaves them as they
 * are. `dependsOn` replaces the set, then `addDeps` and `removeDeps` apply; removing an id that is
 * not there does nothing.
 */
export function changedDependencies(
  current: readonly number[],
  change: TicketChange,
): number[] | undefined {
  if (!changesDependencies(change)) return undefined;
  const removed = new Set(change.removeDeps ?? []);
  return dependencySet([...(change.dependsOn ?? current), ...(change.addDeps ?? [])]).filter(
    (id) => !removed.has(id),
  );
}

export function changesBlocks(change: TicketChange): boolean {
  return change.addBlocks !== undefined || change.removeBlocks !== undefined;
}

/**
 * `graph` with `added` depending on ticket `id` and `removed` no longer depending on it. An id that
 * is no ticket of `graph` is left out.
 */
export function withBlocks(
  graph: DependencyGraph,
  id: number,
  added: readonly number[],
  removed: readonly number[] = [],
): DependencyGraph {
  const next = new Map(graph);
  for (const other of added) {
    const dependsOn = next.get(other);
    if (dependsOn !== undefined) next.set(other, dependencySet([...dependsOn, id]));
  }
  for (const other of removed) {
    const dependsOn = next.get(other);
    if (dependsOn !== undefined) {
      next.set(
        other,
        dependsOn.filter((each) => each !== id),
      );
    }
  }
  return next;
}

/**
 * Checks that ticket `id` can block each of `blocks`, against the graph as it would be after the
 * write. Refuses the ticket itself, an id that is no ticket, and one that would close a cycle, with
 * the cycle's path in `details.path`.
 */
export function checkBlocks(graph: DependencyLookup, id: number, blocks: readonly number[]): void {
  if (blocks.includes(id)) {
    throw new HacopaError("validation", `ticket ${id} cannot block itself`, {
      rule: "self-block",
      id,
    });
  }
  const unknown = dependencySet(blocks.filter((other) => !graph.has(other)));
  if (unknown.length > 0) {
    const message =
      unknown.length === 1
        ? `cannot block ticket ${unknown[0]}: it does not exist`
        : `cannot block tickets ${listed(unknown)}: they do not exist`;
    throw new HacopaError("validation", message, { rule: "unknown-blocked", ids: unknown });
  }
  for (const other of dependencySet(blocks)) {
    const path = dependencyCycle(graph, other, [id]);
    if (path !== undefined) {
      throw new HacopaError(
        "validation",
        `ticket ${id} cannot block ticket ${other}: it would make the cycle ${path.join(" -> ")}`,
        { rule: "blocks-cycle", id, blocked: other, path },
      );
    }
  }
}

function listed(ids: readonly number[]): string {
  return ids.join(", ");
}

/**
 * The shortest cycle that ticket `id` depending on `dependsOn` would close, or undefined. The path
 * starts at `id`, follows what each ticket depends on and ends at `id`: `[2, 1, 2]` when 2 would
 * depend on 1 and 1 depends on 2.
 */
export function dependencyCycle(
  graph: DependencyLookup,
  id: number,
  dependsOn: readonly number[],
): number[] | undefined {
  const cameFrom = new Map<number, number>();
  const queue: number[] = [];
  for (const next of dependencySet(dependsOn)) {
    if (next === id) return [id, id];
    cameFrom.set(next, id);
    queue.push(next);
  }
  for (let head = 0; head < queue.length; head++) {
    const ticket = queue[head] ?? id;
    for (const next of graph.get(ticket) ?? []) {
      if (next === id) {
        const back = [ticket];
        for (let at = cameFrom.get(ticket); at !== undefined && at !== id; at = cameFrom.get(at)) {
          back.push(at);
        }
        return [id, ...back.reverse(), id];
      }
      if (!cameFrom.has(next)) {
        cameFrom.set(next, ticket);
        queue.push(next);
      }
    }
  }
  return undefined;
}

/**
 * The tickets that depend on ticket `id`, directly or through others: exactly the tickets that
 * would close a cycle if `id` depended on them.
 */
export function dependentsOf(graph: DependencyGraph, id: number): Set<number> {
  const dependents = new Map<number, number[]>();
  for (const [ticket, dependsOn] of graph) {
    for (const next of dependsOn) {
      const list = dependents.get(next);
      if (list === undefined) dependents.set(next, [ticket]);
      else list.push(ticket);
    }
  }
  const found = new Set<number>();
  const queue = [id];
  for (let head = 0; head < queue.length; head++) {
    for (const ticket of dependents.get(queue[head] ?? id) ?? []) {
      if (ticket === id || found.has(ticket)) continue;
      found.add(ticket);
      queue.push(ticket);
    }
  }
  return found;
}

/**
 * Checks `dependsOn` as the whole new set of ticket `id`'s dependencies, or of a ticket not created
 * yet when `id` is undefined. Refuses the ticket itself, an id that is no ticket of `graph`, and a
 * set that would close a cycle, with the cycle's path in `details.path`.
 */
export function checkDependencies(
  graph: DependencyLookup,
  dependsOn: readonly number[],
  id?: number,
): void {
  if (id !== undefined && dependsOn.includes(id)) {
    throw new HacopaError("validation", `ticket ${id} cannot depend on itself`, {
      rule: "self-dependency",
      id,
    });
  }
  const unknown = dependencySet(dependsOn.filter((next) => !graph.has(next)));
  if (unknown.length > 0) {
    const message =
      unknown.length === 1
        ? `cannot depend on ticket ${unknown[0]}: it does not exist`
        : `cannot depend on tickets ${listed(unknown)}: they do not exist`;
    throw new HacopaError("validation", message, { rule: "unknown-dependency", ids: unknown });
  }
  if (id === undefined) return;
  const path = dependencyCycle(graph, id, dependsOn);
  if (path !== undefined) {
    throw new HacopaError(
      "validation",
      `ticket ${id} cannot depend on ticket ${path[1]}: it would make the cycle ${path.join(" -> ")}`,
      { rule: "cycle", id, path },
    );
  }
}
