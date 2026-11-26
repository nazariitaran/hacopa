import { HacopaError } from "../errors.ts";
import { checkName, foldName, sameName } from "../names.ts";
import type { LaneChoice } from "./lanes.ts";

/** One side of a plan's filters: ticket ids in id order, milestone names in milestone order. */
export interface PlanFilter {
  readonly tickets: readonly number[];
  readonly milestones: readonly string[];
}

export interface PlanFilters {
  readonly include: PlanFilter;
  readonly exclude: PlanFilter;
}

/** A plan as services and front ends see it. Plans are listed by name, ignoring case. */
export interface PlanRecord extends PlanFilters {
  readonly id: number;
  readonly name: string;
  readonly lanes: LaneChoice;
  /** How many tickets the plan holds. */
  readonly tickets: number;
  /** How many of those are in a `complete` status. */
  readonly complete: number;
  readonly etag: string;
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

/** The plan a call acts on. */
export function addressedPlan<T extends { readonly name: string }>(
  plans: readonly T[],
  name: string,
): T {
  const plan = plans.find((each) => sameName(each.name, name));
  if (plan !== undefined) return plan;
  const names = plans.map((each) => each.name);
  const known = names.length === 0 ? "there are no plans" : `the plans: ${names.join(", ")}`;
  throw new HacopaError("not-found", `no plan is named "${name}"; ${known}`, {
    name,
    plans: names,
  });
}

/** No ticket or milestone may be both included and excluded. */
export function checkPlanOverlap(filters: PlanFilters): void {
  const excludedTickets = new Set(filters.exclude.tickets);
  const tickets = [...new Set(filters.include.tickets)]
    .filter((id) => excludedTickets.has(id))
    .sort((a, b) => a - b);
  const excludedMilestones = new Set(filters.exclude.milestones.map(foldName));
  const seen = new Set<string>();
  const milestones = filters.include.milestones.filter((name) => {
    const folded = foldName(name);
    if (seen.has(folded) || !excludedMilestones.has(folded)) return false;
    seen.add(folded);
    return true;
  });
  if (tickets.length === 0 && milestones.length === 0) return;
  const parts = [
    tickets.length === 0 ? "" : `tickets ${tickets.join(", ")}`,
    milestones.length === 0 ? "" : `milestones ${milestones.join(", ")}`,
  ].filter((part) => part !== "");
  throw new HacopaError(
    "validation",
    `a plan cannot both include and exclude the same thing: ${parts.join("; ")}`,
    { rule: "plan-overlap", tickets, milestones },
  );
}

/**
 * Whether the plan holds a ticket. The first of these that applies decides: its id is excluded
 * (out), its id is included (in), its milestone is excluded (out), its milestone is included (in);
 * otherwise it is in only when the plan includes no ticket and no milestone.
 */
export function planMembership(
  filters: PlanFilters,
): (ticket: { readonly id: number; readonly milestone: string | null }) => boolean {
  const includedTickets = new Set(filters.include.tickets);
  const excludedTickets = new Set(filters.exclude.tickets);
  const includedMilestones = new Set(filters.include.milestones.map(foldName));
  const excludedMilestones = new Set(filters.exclude.milestones.map(foldName));
  const includesNothing = includedTickets.size === 0 && includedMilestones.size === 0;
  return (ticket) => {
    if (excludedTickets.has(ticket.id)) return false;
    if (includedTickets.has(ticket.id)) return true;
    const milestone = ticket.milestone === null ? null : foldName(ticket.milestone);
    if (milestone !== null && excludedMilestones.has(milestone)) return false;
    if (milestone !== null && includedMilestones.has(milestone)) return true;
    return includesNothing;
  };
}
