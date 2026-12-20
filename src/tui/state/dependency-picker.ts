import {
  checkDependencies,
  type DependencyGraph,
  dependencyCycle,
  dependentsOf,
  withBlocks,
} from "../../core/dependencies.ts";
import type { TicketRecord } from "../../core/entities/ticket.ts";
import { HacopaError } from "../../core/errors.ts";
import { rankMatches, termScore } from "../../core/match.ts";
import { isHiddenDone } from "./tickets.ts";

const graphs = new WeakMap<readonly TicketRecord[], DependencyGraph>();

/** Every ticket's dependencies by id, kept per tickets array. */
export function dependencyGraph(tickets: readonly TicketRecord[]): DependencyGraph {
  let graph = graphs.get(tickets);
  if (graph === undefined) {
    graph = new Map(tickets.map((ticket) => [ticket.id, ticket.dependsOn]));
    graphs.set(tickets, graph);
  }
  return graph;
}

/** The tickets that depend on ticket `id`. */
export function dependentIds(tickets: readonly TicketRecord[], id: number): number[] {
  return tickets.filter((ticket) => ticket.dependsOn.includes(id)).map((ticket) => ticket.id);
}

/**
 * The tickets the picker offers, in rank order: every one but the ticket being edited and the Done
 * ones `hideDoneBefore` hides, though one already picked stays.
 */
export function pickerTickets(
  tickets: readonly TicketRecord[],
  editing: number | undefined,
  hideDoneBefore: number | null = null,
  picked: ReadonlySet<number> = new Set(),
): TicketRecord[] {
  return tickets.filter(
    (ticket) =>
      ticket.id !== editing && (picked.has(ticket.id) || !isHiddenDone(ticket, hideDoneBefore)),
  );
}

/**
 * The tickets the ticket being edited cannot depend on, since each would close a cycle; none for a
 * new ticket, which nothing depends on yet.
 */
export function blockedTickets(graph: DependencyGraph, editing: number | undefined): Set<number> {
  return editing === undefined ? new Set() : dependentsOf(graph, editing);
}

/** Which of a ticket's two lists a picker fills. */
export type LinkDirection = "dependsOn" | "blocks";

/** The id the form's graph gives a ticket not created yet; no ticket has it. */
export const NEW_TICKET = 0;

/** What the ticket form has changed and not saved. */
export interface FormLinks {
  /** What the ticket depends on, when the form changed it; else the project's own list stands. */
  readonly dependsOn?: readonly number[] | undefined;
  /** The tickets the form added to what the ticket blocks, and the ones it took out. */
  readonly added: readonly number[];
  readonly removed: readonly number[];
}

/**
 * The graph as a save of the form would leave it, without the list being picked, for the ticket
 * `node` on the form. It starts from the project's own, so a dependency made elsewhere since the
 * form opened still counts.
 */
export function formGraph(
  graph: DependencyGraph,
  node: number,
  picking: LinkDirection,
  form: FormLinks,
): DependencyGraph {
  const own = form.dependsOn ?? graph.get(node) ?? [];
  const next = new Map(
    picking === "dependsOn" ? withBlocks(graph, node, form.added, form.removed) : graph,
  );
  next.set(node, picking === "dependsOn" ? [] : own);
  return next;
}

/** The tickets ticket `id` depends on, directly or through others. */
function dependenciesBehind(graph: DependencyGraph, id: number): Set<number> {
  const found = new Set<number>();
  const queue = [id];
  for (let head = 0; head < queue.length; head++) {
    for (const next of graph.get(queue[head] ?? id) ?? []) {
      if (next === id || found.has(next)) continue;
      found.add(next);
      queue.push(next);
    }
  }
  return found;
}

/** The tickets the list being picked cannot take, since each would close a cycle. */
export function refusedLinks(
  graph: DependencyGraph,
  node: number,
  picking: LinkDirection,
): Set<number> {
  return picking === "dependsOn" ? dependentsOf(graph, node) : dependenciesBehind(graph, node);
}

/**
 * Why `candidate` cannot go in the list: what already ties it to the ticket on the form the other
 * way round, or undefined when it can.
 */
export function refusalReason(
  graph: DependencyGraph,
  node: number,
  picking: LinkDirection,
  candidate: number,
): string | undefined {
  const named = node === NEW_TICKET ? "this ticket" : `#${node}`;
  if (picking === "dependsOn") {
    const reason = unavailableReason(graph, node, candidate);
    return node === NEW_TICKET ? reason?.replace(`#${NEW_TICKET}`, named) : reason;
  }
  const path = dependencyCycle(graph, candidate, [node]);
  if (path === undefined) return undefined;
  const between = path.slice(2, -1);
  const via = between.length === 0 ? "" : ` via ${cyclePath(between)}`;
  return `${named} depends on it${via}`;
}

function cycleOf(error: unknown): readonly number[] | undefined {
  if (!(error instanceof HacopaError) || error.details.rule !== "cycle") return undefined;
  const { path } = error.details;
  return Array.isArray(path) && path.every((id) => typeof id === "number") ? path : undefined;
}

/** A cycle's path as `#2 → #1 → #2`. */
export function cyclePath(path: readonly number[]): string {
  return path.map((id) => `#${id}`).join(" → ");
}

/**
 * Why the ticket being edited cannot depend on `candidate`: `depends on #1`, with the tickets in
 * between when it does so through others (`depends on #1 via #5 → #7`); undefined when it can.
 */
export function unavailableReason(
  graph: DependencyGraph,
  editing: number | undefined,
  candidate: number,
): string | undefined {
  if (editing === undefined) return undefined;
  let path: readonly number[] | undefined;
  try {
    checkDependencies(graph, [candidate], editing);
  } catch (error) {
    path = cycleOf(error);
    if (path === undefined) throw error;
  }
  if (path === undefined) return undefined;
  const between = path.slice(2, -1);
  const via = between.length === 0 ? "" : ` via ${cyclePath(between)}`;
  return `depends on #${editing}${via}`;
}

const ticketTexts = (ticket: TicketRecord) => [String(ticket.id), ticket.title];

/** The ticket id a query names exactly, as `12` or `#12`. */
function exactId(query: string): number | undefined {
  const match = /^#?([1-9]\d*)$/.exec(query.trim());
  return match === null ? undefined : Number(match[1]);
}

/** A term that names an id only, as `#12`. */
const ID_TERM = /^#(\d+)$/;

/**
 * The tickets the query matches by id or title, best first (`rankMatches`), with the ticket whose id
 * the query is first of all, ahead of ids that only start with it. A term written `#12` matches ids
 * alone.
 */
export function rankTickets(query: string, tickets: readonly TicketRecord[]): TicketRecord[] {
  const words = query.trim().split(/\s+/).filter(Boolean);
  const idTerms = words.flatMap((word) => ID_TERM.exec(word)?.slice(1, 2) ?? []);
  const candidates =
    idTerms.length === 0
      ? tickets
      : tickets.filter((ticket) => {
          const id = String(ticket.id);
          return idTerms.every((term) => termScore(id, term) > 0);
        });
  const terms = words.map((word) => ID_TERM.exec(word)?.[1] ?? word).join(" ");
  const ranked = rankMatches(terms, candidates, ticketTexts);
  const id = exactId(query);
  const exact = id === undefined ? undefined : tickets.find((ticket) => ticket.id === id);
  if (exact === undefined || ranked[0] === exact) return ranked;
  return [exact, ...ranked.filter((ticket) => ticket !== exact)];
}
