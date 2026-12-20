import { HacopaError } from "../errors.ts";
import { checkName, sameName } from "../names.ts";
import type { StatusCategory } from "./status.ts";

export interface MilestoneProgress {
  /** Every ticket in the milestone, Backlog ones included. */
  readonly tickets: number;
  readonly complete: number;
}

/** Milestones are listed by `position`. */
export interface MilestoneRecord extends MilestoneProgress {
  readonly id: number;
  readonly name: string;
  readonly description: string | null;
  /** A calendar day as `YYYY-MM-DD`, or null. It orders nothing. */
  readonly date: string | null;
  readonly position: number;
  /** Changes when its name, description or date does, so a stale write can be refused. */
  readonly etag: string;
}

export interface MilestoneChange {
  readonly name?: string;
  /** Empty or null clears it. */
  readonly description?: string | null;
  /** Empty or null clears it. */
  readonly date?: string | null;
}

/** A write that keeps the name changes no ticket and no plan. */
export interface MilestoneRename {
  readonly milestone: MilestoneRecord;
  readonly previousName: string;
  readonly changedTicketIds: readonly number[];
  readonly changedPlanIds: readonly number[];
}

export interface MilestoneDeletion {
  readonly deleted: MilestoneRecord;
  readonly changedTicketIds: readonly number[];
}

export function checkMilestoneName(name: string): void {
  checkName(name, "milestone name", "milestone-name");
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function daysIn(year: number, month: number): number {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function isMilestoneDate(date: string): boolean {
  const parts = DATE.exec(date);
  if (parts === null) return false;
  const [year, month, day] = parts.slice(1).map(Number) as [number, number, number];
  return month >= 1 && month <= 12 && day >= 1 && day <= daysIn(year, month);
}

export function storedMilestoneDate(date: string | null | undefined): string | null {
  if (date === undefined || date === null || date === "") return null;
  if (!isMilestoneDate(date)) {
    throw new HacopaError("validation", "a milestone date is a real day written as YYYY-MM-DD", {
      rule: "milestone-date",
    });
  }
  return date;
}

export function progressOf(
  tickets: Iterable<{ readonly category: StatusCategory }>,
): MilestoneProgress {
  let count = 0;
  let complete = 0;
  for (const ticket of tickets) {
    count++;
    if (ticket.category === "complete") complete++;
  }
  return { tickets: count, complete };
}

export function findMilestone<T extends { readonly name: string }>(
  milestones: readonly T[],
  name: string,
): T | undefined {
  return milestones.find((m) => sameName(m.name, name));
}

export function addressedMilestone<T extends { readonly id: number }>(
  milestones: readonly T[],
  id: number,
): T {
  const milestone = milestones.find((m) => m.id === id);
  if (milestone === undefined) throw milestoneNotFound(id);
  return milestone;
}

/**
 * A milestone given as a value: a ticket's milestone, a filter or a move target, by name, or by id
 * where the caller holds one.
 */
export function namedMilestone<T extends { readonly id: number; readonly name: string }>(
  milestones: readonly T[],
  name: string | number,
): T {
  const milestone =
    typeof name === "number"
      ? milestones.find((m) => m.id === name)
      : findMilestone(milestones, name);
  if (milestone === undefined) throw unknownMilestone(name, milestones);
  return milestone;
}

export function checkMilestoneNameFree(
  name: string,
  milestones: readonly { readonly id: number; readonly name: string }[],
  except?: number,
): void {
  const holder = milestones.find((m) => m.id !== except && sameName(m.name, name));
  if (holder !== undefined) throw milestoneNameTaken(holder.name);
}

export function milestoneNameTaken(name: string): HacopaError {
  return new HacopaError("name-taken", `a milestone is already named "${name}"`, { name });
}

export function checkOtherMilestone(moving: { id: number; name: string }, anchor: { id: number }) {
  if (moving.id !== anchor.id) return;
  throw new HacopaError("validation", `${moving.name} cannot be placed before or after itself`, {
    rule: "same-milestone",
  });
}

export function milestoneConflict(
  milestone: { readonly id: number; readonly name: string },
  ifEtag: string,
  etag: string,
): HacopaError {
  return new HacopaError(
    "conflict",
    `milestone "${milestone.name}" changed since it was loaded: its etag is ${etag}, not ${ifEtag}`,
    { id: milestone.id, ifEtag, etag },
  );
}

export function milestoneNotFound(id: number): HacopaError {
  return new HacopaError("not-found", `milestone ${id} does not exist`, { id });
}

function unknownMilestone(
  name: string | number,
  milestones: readonly { name: string }[],
): HacopaError {
  const names = milestones.map((m) => m.name);
  const what =
    typeof name === "number" ? `milestone ${name} exists` : `milestone is named "${name}"`;
  return new HacopaError("validation", `no ${what}; ${known(names)}`, {
    rule: "unknown-milestone",
    ...(typeof name === "number" ? { id: name } : { name }),
    milestones: names,
  });
}

function known(names: readonly string[]): string {
  return names.length === 0 ? "there are no milestones" : `the milestones: ${names.join(", ")}`;
}
