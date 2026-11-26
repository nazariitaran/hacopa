import { dependencySet } from "../../core/dependencies.ts";
import { HacopaError } from "../../core/errors.ts";
import type { MilestoneRecord } from "../../core/milestone.ts";
import { foldName } from "../../core/names.ts";
import type { LaneChoice } from "../../core/plan/lanes.ts";
import type { NewPlan, PlanChange, PlanFilter, PlanRecord } from "../../core/plan/record.ts";
import { isTicketId } from "../../core/ticket.ts";

// Pure selectors and the plan form's rules, for the Plans page.

/**
 * The plan under the Plans page's cursor, and the row it was on when it was selected, where the
 * cursor stays once it is gone. They last while the project stays open.
 */
export interface PlansPageState {
  readonly selected: number | null;
  readonly index: number;
}

export const PLANS_PAGE_START: PlansPageState = { selected: null, index: 0 };

/** What the form holds for one milestone: neither list, the include list or the exclude list. */
export type MilestoneChoice = "" | "include" | "exclude";

/** The plan form's values as typed, the milestones by id. */
export interface PlanFields {
  readonly name: string;
  readonly lanes: LaneChoice;
  readonly milestones: ReadonlyMap<number, MilestoneChoice>;
  /** Ticket ids as typed, such as `12, 14`. */
  readonly include: string;
  readonly exclude: string;
}

export type PlanFieldKey = "name" | "include" | "exclude";

/** Ticket ids as the form shows them: in id order, separated by a comma and a space. */
export function ticketIdsText(ids: readonly number[]): string {
  return dependencySet(ids).join(", ");
}

/**
 * The ticket ids typed in one of the form's fields: separated by commas, spaces or both, each with
 * or without `#`; blank is none. Anything else is refused with rule `ticket-ids`.
 */
export function typedTicketIds(text: string): number[] {
  const parts = text.split(/[\s,]+/).filter((part) => part !== "");
  const ids = parts.map((part) => (/^#?\d+$/.test(part) ? Number(part.replace("#", "")) : NaN));
  const bad = parts.find((_, at) => !isTicketId(ids[at] ?? NaN));
  if (bad !== undefined) {
    throw new HacopaError(
      "validation",
      `"${bad}" is not a ticket id; write ticket ids separated by commas, as 12, 14`,
      { rule: "ticket-ids" },
    );
  }
  return dependencySet(ids);
}

/** The form's values for a plan, or for a new one, over the project's milestones. */
export function planFields(
  plan: PlanRecord | undefined,
  milestones: readonly MilestoneRecord[],
): PlanFields {
  const included = new Set(plan?.include.milestones.map(foldName));
  const excluded = new Set(plan?.exclude.milestones.map(foldName));
  const choices = new Map<number, MilestoneChoice>();
  for (const milestone of milestones) {
    const name = foldName(milestone.name);
    choices.set(milestone.id, included.has(name) ? "include" : excluded.has(name) ? "exclude" : "");
  }
  return {
    name: plan?.name ?? "",
    lanes: plan?.lanes ?? "none",
    milestones: choices,
    include: ticketIdsText(plan?.include.tickets ?? []),
    exclude: ticketIdsText(plan?.exclude.tickets ?? []),
  };
}

/** The lists the form's values give, the milestones named as `milestones` holds them, in order. */
function filtersOf(
  fields: PlanFields,
  milestones: readonly MilestoneRecord[],
): { include: PlanFilter; exclude: PlanFilter } {
  const named = (choice: MilestoneChoice) =>
    milestones
      .filter((milestone) => fields.milestones.get(milestone.id) === choice)
      .map((milestone) => milestone.name);
  return {
    include: { tickets: typedTicketIds(fields.include), milestones: named("include") },
    exclude: { tickets: typedTicketIds(fields.exclude), milestones: named("exclude") },
  };
}

/**
 * The refusal of a ticket field the form can make before it writes, or undefined when both read as
 * ticket ids.
 */
export function refusedIds(
  fields: PlanFields,
): { readonly field: PlanFieldKey; readonly error: HacopaError } | undefined {
  for (const field of ["include", "exclude"] as const) {
    try {
      typedTicketIds(fields[field]);
    } catch (error) {
      if (error instanceof HacopaError) return { field, error };
      throw error;
    }
  }
  return undefined;
}

export function newPlanOf(fields: PlanFields, milestones: readonly MilestoneRecord[]): NewPlan {
  return { name: fields.name, lanes: fields.lanes, ...filtersOf(fields, milestones) };
}

function sameNames(a: readonly string[], b: readonly string[]): boolean {
  const folded = new Set(a.map(foldName));
  return a.length === b.length && b.every((name) => folded.has(foldName(name)));
}

function sameIds(a: readonly number[], b: readonly number[]): boolean {
  return ticketIdsText(a) === ticketIdsText(b);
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
  return {
    ...(fields.name === plan.name ? {} : { name: fields.name }),
    ...(fields.lanes === plan.lanes ? {} : { lanes: fields.lanes }),
    ...(include === undefined ? {} : { include }),
    ...(exclude === undefined ? {} : { exclude }),
  };
}

export function isEmptyPlanChange(change: PlanChange): boolean {
  return Object.keys(change).length === 0;
}

/**
 * The field a refusal of a plan write is about: the name, or the ticket field that holds the
 * unknown id or the overlap. A refusal no field shows, as an unknown milestone, is undefined.
 */
export function refusedPlanField(
  error: { readonly code: string; readonly details: Readonly<Record<string, unknown>> },
  fields: PlanFields,
): PlanFieldKey | undefined {
  if (error.code === "name-taken") return "name";
  const { rule, id, tickets } = error.details;
  if (rule === "plan-name") return "name";
  if (rule === "unknown-ticket" && typeof id === "number") {
    return refusedIds(fields) === undefined && typedTicketIds(fields.include).includes(id)
      ? "include"
      : "exclude";
  }
  if (rule === "plan-overlap" && Array.isArray(tickets) && tickets.length > 0) return "exclude";
  return undefined;
}
