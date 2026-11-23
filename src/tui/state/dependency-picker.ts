import { checkDependencies, type DependencyGraph, dependentsOf } from "../../core/dependencies.ts";
import { HacopaError } from "../../core/errors.ts";
import { rankMatches, termScore } from "../../core/match.ts";
import type { TicketRecord } from "../../core/ticket.ts";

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

/** The tickets the picker offers: every one but the ticket being edited, in rank order. */
export function pickerTickets(
  tickets: readonly TicketRecord[],
  editing: number | undefined,
): TicketRecord[] {
  return tickets.filter((ticket) => ticket.id !== editing);
}

/**
 * The tickets the ticket being edited cannot depend on, since each would close a cycle; none for a
 * new ticket, which nothing depends on yet.
 */
export function blockedTickets(graph: DependencyGraph, editing: number | undefined): Set<number> {
  return editing === undefined ? new Set() : dependentsOf(graph, editing);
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
