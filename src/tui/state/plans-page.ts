import { dependencySet } from "../../core/dependencies.ts";
import type { MilestoneRecord } from "../../core/milestone.ts";
import { foldName } from "../../core/names.ts";
import type { LaneChoice } from "../../core/plan/lanes.ts";
import type { NewPlan, PlanChange, PlanFilter, PlanRecord } from "../../core/plan/record.ts";
import { keptFilter } from "./filter.ts";
import { idsText } from "./ticket-form.ts";

// Pure selectors and the plan form's rules, for the Plans page.

/**
 * The Plans page's filter, the plan under its cursor, and the row it was on when it was selected,
 * where the cursor stays once it is gone or the filter hides it. They last while the project stays
 * open.
 */
export interface PlansPageState {
  /** The words every row must hold; empty keeps every row. */
  readonly query: string;
  readonly selected: number | null;
  readonly index: number;
}

export const PLANS_PAGE_START: PlansPageState = { query: "", selected: null, index: 0 };

/** The plans whose name holds every word of the query, ignoring case, in order. */
export const filterPlans: (plans: readonly PlanRecord[], query: string) => readonly PlanRecord[] =
  keptFilter((plan) => [plan.name]);

/** The plan form's values, its milestones and tickets kept by id. */
export interface PlanFields {
  readonly name: string;
  /** As typed; empty is none. */
  readonly description: string;
  readonly lanes: LaneChoice;
  readonly includeMilestones: readonly number[];
  readonly excludeMilestones: readonly number[];
  readonly includeTickets: readonly number[];
  readonly excludeTickets: readonly number[];
}

export type PlanFieldKey =
  | "name"
  | "includeMilestones"
  | "excludeMilestones"
  | "includeTickets"
  | "excludeTickets";

/** The form's values for a plan, or for a new one, over the project's milestones. */
export function planFields(
  plan: PlanRecord | undefined,
  milestones: readonly MilestoneRecord[],
): PlanFields {
  const included = new Set(plan?.include.milestones.map(foldName));
  const excluded = new Set(plan?.exclude.milestones.map(foldName));
  const includeMilestones: number[] = [];
  const excludeMilestones: number[] = [];
  for (const milestone of milestones) {
    const name = foldName(milestone.name);
    if (included.has(name)) includeMilestones.push(milestone.id);
    else if (excluded.has(name)) excludeMilestones.push(milestone.id);
  }
  return {
    name: plan?.name ?? "",
    description: plan?.description ?? "",
    lanes: plan?.lanes ?? "none",
    includeMilestones: dependencySet(includeMilestones),
    excludeMilestones: dependencySet(excludeMilestones),
    includeTickets: dependencySet(plan?.include.tickets ?? []),
    excludeTickets: dependencySet(plan?.exclude.tickets ?? []),
  };
}

/** The lists the form's values give, the milestones named as `milestones` holds them, in order. */
function filtersOf(
  fields: PlanFields,
  milestones: readonly MilestoneRecord[],
): { include: PlanFilter; exclude: PlanFilter } {
  const named = (ids: readonly number[]) => {
    const picked = new Set(ids);
    return milestones
      .filter((milestone) => picked.has(milestone.id))
      .map((milestone) => milestone.name);
  };
  return {
    include: {
      tickets: dependencySet(fields.includeTickets),
      milestones: named(fields.includeMilestones),
    },
    exclude: {
      tickets: dependencySet(fields.excludeTickets),
      milestones: named(fields.excludeMilestones),
    },
  };
}

function storedText(text: string): string | null {
  return text === "" ? null : text;
}

export function newPlanOf(fields: PlanFields, milestones: readonly MilestoneRecord[]): NewPlan {
  return {
    name: fields.name,
    description: storedText(fields.description),
    lanes: fields.lanes,
    ...filtersOf(fields, milestones),
  };
}

function sameNames(a: readonly string[], b: readonly string[]): boolean {
  const folded = new Set(a.map(foldName));
  return a.length === b.length && b.every((name) => folded.has(foldName(name)));
}

function sameIds(a: readonly number[], b: readonly number[]): boolean {
  return idsText(a) === idsText(b);
}

/** Only what differs from the plan; an empty change when nothing does. */
export function planChangeOf(
  plan: PlanRecord,
  fields: PlanFields,
  milestones: readonly MilestoneRecord[],
): PlanChange {
  const lists = filtersOf(fields, milestones);
  const side = (given: PlanFilter, stored: PlanFilter): Partial<PlanFilter> | undefined => {
    const tickets = sameIds(given.tickets, stored.tickets) ? {} : { tickets: given.tickets };
    const named = sameNames(given.milestones, stored.milestones)
      ? {}
      : { milestones: given.milestones };
    const change = { ...tickets, ...named };
    return Object.keys(change).length === 0 ? undefined : change;
  };
  const include = side(lists.include, plan.include);
  const exclude = side(lists.exclude, plan.exclude);
  const description = storedText(fields.description);
  return {
    ...(fields.name === plan.name ? {} : { name: fields.name }),
    ...(description === plan.description ? {} : { description }),
    ...(fields.lanes === plan.lanes ? {} : { lanes: fields.lanes }),
    ...(include === undefined ? {} : { include }),
    ...(exclude === undefined ? {} : { exclude }),
  };
}

export function isEmptyPlanChange(change: PlanChange): boolean {
  return Object.keys(change).length === 0;
}

/**
 * The field a refusal of a plan write is about: the name, or the picker that holds the unknown id
 * or the overlap. A refusal no field shows, as an unknown milestone, is undefined.
 */
export function refusedPlanField(
  error: { readonly code: string; readonly details: Readonly<Record<string, unknown>> },
  fields: PlanFields,
): PlanFieldKey | undefined {
  if (error.code === "name-taken") return "name";
  const { rule, id, tickets, milestones } = error.details;
  if (rule === "plan-name") return "name";
  if (rule === "unknown-ticket" && typeof id === "number") {
    return fields.includeTickets.includes(id) ? "includeTickets" : "excludeTickets";
  }
  if (rule === "plan-overlap") {
    if (Array.isArray(tickets) && tickets.length > 0) return "excludeTickets";
    if (Array.isArray(milestones) && milestones.length > 0) return "excludeMilestones";
  }
  return undefined;
}
