import type { NewPlan, PlanChange, PlanRecord } from "../../core/entities/plan.ts";
import { storedFilter } from "../../core/plan/filter.ts";
import type { LaneChoice } from "../../core/plan/lanes.ts";
import { keptFilter } from "./filter.ts";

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

/** The plan form's values, as typed. */
export interface PlanFields {
  readonly name: string;
  /** Empty is none. */
  readonly description: string;
  readonly lanes: LaneChoice;
  /** Blank is none. */
  readonly filter: string;
}

export type PlanFieldKey = "name" | "filter";

/** The form's values for a plan, or for a new one. */
export function planFields(plan: PlanRecord | undefined): PlanFields {
  return {
    name: plan?.name ?? "",
    description: plan?.description ?? "",
    lanes: plan?.lanes ?? "none",
    filter: plan?.filter ?? "",
  };
}

function storedText(text: string): string | null {
  return text === "" ? null : text;
}

export function newPlanOf(fields: PlanFields): NewPlan {
  return {
    name: fields.name,
    description: storedText(fields.description),
    lanes: fields.lanes,
    filter: storedFilter(fields.filter),
  };
}

/** Only what differs from the plan; an empty change when nothing does. */
export function planChangeOf(plan: PlanRecord, fields: PlanFields): PlanChange {
  const description = storedText(fields.description);
  const filter = storedFilter(fields.filter);
  return {
    ...(fields.name === plan.name ? {} : { name: fields.name }),
    ...(description === plan.description ? {} : { description }),
    ...(fields.lanes === plan.lanes ? {} : { lanes: fields.lanes }),
    ...(filter === plan.filter ? {} : { filter }),
  };
}

export function isEmptyPlanChange(change: PlanChange): boolean {
  return Object.keys(change).length === 0;
}

/** The field a refusal of a plan write is about; one no field shows is undefined. */
export function refusedPlanField(error: {
  readonly code: string;
  readonly details: Readonly<Record<string, unknown>>;
}): PlanFieldKey | undefined {
  if (error.code === "name-taken") return "name";
  const { rule } = error.details;
  if (rule === "plan-name") return "name";
  if (rule === "plan-filter") return "filter";
  return undefined;
}
