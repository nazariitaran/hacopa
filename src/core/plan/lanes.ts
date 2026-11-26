import { compareNames, foldName } from "../names.ts";
import type { TicketRecord } from "../ticket.ts";

/** What the plan reads of a ticket. A `TicketRecord` is one. */
export type PlanTicket = Pick<
  TicketRecord,
  "id" | "title" | "category" | "assignee" | "milestone" | "tags" | "dependsOn"
>;

/**
 * A lane of a laid-out plan. The key starts with its kind's name, so a value such as an assignee
 * never collides with another kind's key or with its own kind's lane for no value; `name` is null
 * for that lane and for the one lane when lanes are off, whose key is null too.
 */
export interface PlanLane {
  readonly key: string | null;
  readonly name: string | null;
}

/** A way of splitting a plan into lanes: another kind is one more entry in `LANE_KINDS`. */
export interface LaneKind {
  laneOf(ticket: PlanTicket): PlanLane;
  /** The lanes' order. */
  compare(a: PlanLane, b: PlanLane): number;
  /** False for the kind that puts every ticket in one lane with no name, which is not drawn. */
  readonly drawsLanes: boolean;
  /** What the lane whose name is null is called where lanes are drawn. */
  readonly blankLabel: string;
}

/** Orders named lanes by name ignoring case, with the lane of no name last. */
export function compareLaneNames(a: PlanLane, b: PlanLane): number {
  if (a.name === null) return b.name === null ? 0 : 1;
  if (b.name === null) return -1;
  return compareNames(a.name, b.name);
}

const ONE_LANE: PlanLane = { key: null, name: null };

export const LANE_KINDS = {
  none: { laneOf: () => ONE_LANE, compare: () => 0, drawsLanes: false, blankLabel: "" },
  assignee: {
    laneOf: (ticket) =>
      ticket.assignee === null
        ? { key: "assignee", name: null }
        : { key: `assignee:${foldName(ticket.assignee)}`, name: ticket.assignee },
    compare: compareLaneNames,
    drawsLanes: true,
    blankLabel: "no assignee",
  },
} as const satisfies Record<string, LaneKind>;

/** A plan's lane choice, as stored and as `--lanes` takes it. */
export type LaneChoice = keyof typeof LANE_KINDS;

export const LANE_CHOICES = Object.keys(LANE_KINDS) as readonly LaneChoice[];

export function isLaneChoice(value: string): value is LaneChoice {
  return Object.hasOwn(LANE_KINDS, value);
}
