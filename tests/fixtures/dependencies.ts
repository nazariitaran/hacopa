// A reference for the dependency check: plain depth-first search over the whole graph, from scratch.

/** Whether the graph, given as each ticket's dependencies, has a cycle anywhere. */
export function hasCycle(graph: ReadonlyMap<number, readonly number[]>): boolean {
  const done = new Set<number>();
  const onPath = new Set<number>();
  const visit = (ticket: number): boolean => {
    if (onPath.has(ticket)) return true;
    if (done.has(ticket)) return false;
    onPath.add(ticket);
    for (const next of graph.get(ticket) ?? []) if (visit(next)) return true;
    onPath.delete(ticket);
    done.add(ticket);
    return false;
  };
  return [...graph.keys()].some(visit);
}

/** The graph with `ticket`'s dependencies replaced. */
export function withDependencies(
  graph: ReadonlyMap<number, readonly number[]>,
  ticket: number,
  dependsOn: readonly number[],
): Map<number, readonly number[]> {
  return new Map([...graph, [ticket, dependsOn]]);
}

/** Whether `path` is a cycle of `graph` that starts and ends at `ticket` and repeats no other id. */
export function isCycleOf(
  graph: ReadonlyMap<number, readonly number[]>,
  ticket: number,
  path: readonly number[],
): boolean {
  const inner = path.slice(1, -1);
  return (
    path.length >= 2 &&
    path[0] === ticket &&
    path.at(-1) === ticket &&
    new Set(inner).size === inner.length &&
    !inner.includes(ticket) &&
    path.slice(1).every((next, n) => (graph.get(path[n] ?? 0) ?? []).includes(next))
  );
}
