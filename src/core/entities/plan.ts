import { HacopaError } from "../errors.ts";
import { checkName, sameName } from "../names.ts";
import type { FilterReference } from "../plan/filter.ts";
import { isLaneChoice, LANE_CHOICES, type LaneChoice } from "../plan/lanes.ts";
import type { TicketRecord } from "./ticket.ts";

/** Plans are listed by name, ignoring case. */
export interface PlanRecord {
  readonly id: number;
  readonly name: string;
  readonly description: string | null;
  readonly lanes: LaneChoice;
  /** The filter's text as written, or null for none, which holds every ticket. */
  readonly filter: string | null;
  /** The ticket ids, titles and milestones the filter names that the project lacks. */
  readonly missing: readonly FilterReference[];
  readonly tickets: number;
  /** How many of those are in a `complete` status. */
  readonly complete: number;
  readonly etag: string;
}

export interface NewPlan {
  readonly name: string;
  /** Empty or null is none. */
  readonly description?: string | null;
  readonly lanes?: LaneChoice;
  /** Blank or null is none. */
  readonly filter?: string | null;
}

export interface PlanChange {
  readonly name?: string;
  /** Empty or null clears it. */
  readonly description?: string | null;
  readonly lanes?: LaneChoice;
  /** Blank or null clears it. */
  readonly filter?: string | null;
}

export interface PlanUpdate {
  readonly plan: PlanRecord;
  readonly previousName: string;
}

export interface PlanDeletion {
  readonly deleted: PlanRecord;
}

/** A plan with what its layout reads, all from one moment. */
export interface PlanContents {
  readonly plan: PlanRecord;
  /** The tickets the plan holds and the outside tickets they depend on directly, in rank order. */
  readonly tickets: readonly TicketRecord[];
  /** Each outside ticket among `tickets`, mapped to whether its own dependencies are all complete. */
  readonly outside: ReadonlyMap<number, boolean>;
}

export function checkPlanName(name: string): void {
  checkName(name, "plan name", "plan-name");
}

export function checkPlanNameFree(
  name: string,
  plans: readonly { readonly id: number; readonly name: string }[],
  except?: number,
): void {
  const holder = plans.find((plan) => plan.id !== except && sameName(plan.name, name));
  if (holder !== undefined) throw planNameTaken(holder.name);
}

export function planNameTaken(name: string): HacopaError {
  return new HacopaError("name-taken", `a plan is already named "${name}"`, { name });
}

export function checkPlanLanes(lanes: string): LaneChoice {
  if (isLaneChoice(lanes)) return lanes;
  throw new HacopaError("validation", `a plan's lanes are one of ${LANE_CHOICES.join(", ")}`, {
    rule: "plan-lanes",
    lanes: LANE_CHOICES,
  });
}

export function planConflict(
  plan: { readonly id: number; readonly name: string },
  ifEtag: string,
  etag: string,
): HacopaError {
  return new HacopaError(
    "conflict",
    `plan "${plan.name}" changed since it was loaded: its etag is ${etag}, not ${ifEtag}`,
    { id: plan.id, ifEtag, etag },
  );
}

export function addressedPlan<T extends { readonly id: number }>(
  plans: readonly T[],
  id: number,
): T {
  const plan = plans.find((each) => each.id === id);
  if (plan !== undefined) return plan;
  throw planNotFound(id);
}

export function planNotFound(id: number): HacopaError {
  return new HacopaError("not-found", `plan ${id} does not exist`, { id });
}
