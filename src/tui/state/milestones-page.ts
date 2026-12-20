import type { MilestoneRecord } from "../../core/entities/milestone.ts";
import type { TicketRecord } from "../../core/entities/ticket.ts";
import { foldName } from "../../core/names.ts";
import { keptFilter } from "./filter.ts";

// Pure selectors for the Milestones page and the milestone screen.

/**
 * The Milestones page's filter, the milestone under its cursor and the ticket under the milestone
 * screen's. Each index is the row its record was on when it was selected, where the cursor stays
 * once it is gone or the filter hides it. They last while the project stays open.
 */
export interface MilestonesPageState {
  /** The words every row must hold; empty keeps every row. */
  readonly query: string;
  readonly selected: number | null;
  readonly index: number;
  readonly ticket: number | null;
  readonly ticketIndex: number;
}

export const MILESTONES_PAGE_START: MilestonesPageState = {
  query: "",
  selected: null,
  index: 0,
  ticket: null,
  ticketIndex: 0,
};

/** The milestones whose name or date holds every word of the query, ignoring case, in order. */
export const filterMilestones: (
  milestones: readonly MilestoneRecord[],
  query: string,
) => readonly MilestoneRecord[] = keptFilter((milestone) => [milestone.name, milestone.date ?? ""]);

/** The cursor's row among `rows`: the selected record's, else the row it was on; -1 with none. */
export function cursorRow(
  rows: readonly { readonly id: number }[],
  selected: number | null,
  index: number,
): number {
  if (selected !== null) {
    for (let at = 0; at < rows.length; at++) if (rows[at]?.id === selected) return at;
  }
  return Math.min(index, rows.length - 1);
}

const ticketsOf = new WeakMap<readonly TicketRecord[], Map<string, readonly TicketRecord[]>>();

/** The tickets in the milestone, in rank order as `tickets` holds them. */
export function milestoneTickets(
  tickets: readonly TicketRecord[],
  name: string,
): readonly TicketRecord[] {
  let byName = ticketsOf.get(tickets);
  if (byName === undefined) {
    byName = new Map();
    ticketsOf.set(tickets, byName);
  }
  const key = foldName(name);
  const kept = byName.get(key);
  if (kept !== undefined) return kept;
  const held = tickets.filter(
    (ticket) => ticket.milestone !== null && foldName(ticket.milestone) === key,
  );
  byName.set(key, held);
  return held;
}

/** How a count of tickets reads in a sentence. */
export function ticketCount(count: number): string {
  return count === 1 ? "1 ticket" : `${count} tickets`;
}

export type MilestoneFormField = "name" | "date";

/** The form field a refusal of a milestone write is about. */
export function refusedMilestoneField(error: {
  readonly code: string;
  readonly details: Readonly<Record<string, unknown>>;
}): MilestoneFormField | undefined {
  if (error.code === "name-taken") return "name";
  const { rule } = error.details;
  if (rule === "milestone-name") return "name";
  if (rule === "milestone-date") return "date";
  return undefined;
}

/** A date as typed in the form: blank is none. */
export function typedDate(text: string): string | null {
  const date = text.trim();
  return date === "" ? null : date;
}

/** A description as typed in a form: empty is none; anything else is kept as written. */
export function typedDescription(text: string): string | null {
  return text === "" ? null : text;
}
