import { HacopaError } from "../errors.ts";
import { checkName, sameName } from "../names.ts";
import type { TicketRecord } from "../ticket.ts";
import type { FilterReference } from "./filter.ts";
import { isLaneChoice, LANE_CHOICES, type LaneChoice } from "./lanes.ts";

/** A plan as services and front ends see it. Plans are listed by name, ignoring case. */
export interface PlanRecord {
  readonly id: number;
  readonly name: string;
  /** Markdown, or null when it has none. */
  readonly description: string | null;
  readonly lanes: LaneChoice;
  /** The filter's text as written, or null for none, which holds every ticket. */
  readonly filter: string | null;
  /** The ticket ids, titles and milestones the filter names that the project lacks. */
  readonly missing: readonly FilterReference[];
  /** How many tickets the plan holds. */
  readonly tickets: number;
  /** How many of those are in a `complete` status. */
  readonly complete: number;
  readonly etag: string;
}

/** What a new plan starts with; with no filter it holds every ticket, and lanes are off unless given. */
export interface NewPlan {
  readonly name: string;
  /** Empty or null is none. */
  readonly description?: string | null;
  readonly lanes?: LaneChoice;
  /** Blank or null is none. */
  readonly filter?: string | null;
}

/** What a plan update sets; anything left out stays. */
export interface PlanChange {
  readonly name?: string;
  /** Empty or null clears it. */
  readonly description?: string | null;
  readonly lanes?: LaneChoice;
  /** Blank or null clears it. */
  readonly filter?: string | null;
}

export interface PlanRename {
  readonly plan: PlanRecord;
  /** The name the plan had, as stored. */
  readonly previousName: string;
}

export interface PlanDeletion {
  /** The plan as it was. */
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

/** The name is free when no other plan has it, ignoring case. */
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

/** The plan a call acts on. */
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
