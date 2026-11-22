import { HacopaError } from "./errors.ts";
import { checkName } from "./names.ts";

export const STATUS_CATEGORIES = ["backlog", "unstarted", "started", "complete"] as const;
export type StatusCategory = (typeof STATUS_CATEGORIES)[number];

export function isStatusCategory(value: string): value is StatusCategory {
  return (STATUS_CATEGORIES as readonly string[]).includes(value);
}

/** The categories a status other than Backlog may have. */
export const NEW_STATUS_CATEGORIES = ["unstarted", "started", "complete"] as const;

/** A status as services and front ends see it. Statuses are listed by `position`, lowest first. */
export interface StatusRecord {
  readonly id: number;
  readonly name: string;
  readonly category: StatusCategory;
  readonly position: number;
  /** The status a new ticket starts in. Exactly one status has it. */
  readonly isStarting: boolean;
  /** Backlog: it cannot be renamed, removed or given another category. */
  readonly isFixed: boolean;
}

/** What removing a status did: the tickets it held, by id, are now in `movedTo`. */
export interface StatusRemoval {
  readonly removed: StatusRecord;
  readonly movedTo: StatusRecord;
  readonly movedTicketIds: readonly number[];
}

export type StatusPlace = "before" | "after";

export interface NewStatus {
  readonly name: string;
  readonly category: StatusCategory;
  readonly isStarting: boolean;
  readonly isFixed: boolean;
}

/** The statuses of a new project, in order. */
export const DEFAULT_STATUSES: readonly NewStatus[] = [
  { name: "Backlog", category: "backlog", isStarting: false, isFixed: true },
  { name: "Todo", category: "unstarted", isStarting: true, isFixed: false },
  { name: "In progress", category: "started", isStarting: false, isFixed: false },
  { name: "Done", category: "complete", isStarting: false, isFixed: false },
  { name: "Won't do", category: "complete", isStarting: false, isFixed: false },
];

/** Names are compared ignoring case. */
export function sameStatusName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export function checkStatusName(name: string): void {
  checkName(name, "status name", "status-name");
}

/** The category of a new status. */
export function checkStatusCategory(value: string): StatusCategory {
  if (value === "backlog") {
    throw new HacopaError("validation", "the backlog category holds only Backlog", {
      rule: "backlog-category",
    });
  }
  if (!isNewStatusCategory(value)) {
    throw new HacopaError(
      "validation",
      `a new status's category is one of: ${NEW_STATUS_CATEGORIES.join(", ")}`,
      { rule: "status-category", category: value, categories: [...NEW_STATUS_CATEGORIES] },
    );
  }
  return value;
}

function isNewStatusCategory(value: string): value is (typeof NEW_STATUS_CATEGORIES)[number] {
  return (NEW_STATUS_CATEGORIES as readonly string[]).includes(value);
}

export function findStatus(
  statuses: readonly StatusRecord[],
  name: string,
): StatusRecord | undefined {
  return statuses.find((s) => sameStatusName(s.name, name));
}

/** The status a call acts on. */
export function addressedStatus(statuses: readonly StatusRecord[], name: string): StatusRecord {
  const status = findStatus(statuses, name);
  if (status === undefined) throw statusNotFound(name, statuses);
  return status;
}

/** A status given as a value, such as a move target. */
export function namedStatus(statuses: readonly StatusRecord[], name: string): StatusRecord {
  const status = findStatus(statuses, name);
  if (status === undefined) throw unknownStatus(name, statuses);
  return status;
}

/** The name is free when no other status has it, ignoring case. */
export function checkStatusNameFree(
  name: string,
  statuses: readonly StatusRecord[],
  except?: number,
): void {
  const holder = statuses.find((s) => s.id !== except && sameStatusName(s.name, name));
  if (holder !== undefined) throw statusNameTaken(holder.name);
}

export function statusNameTaken(name: string): HacopaError {
  return new HacopaError("name-taken", `a status is already named "${name}"`, { name });
}

export function checkNotFixed(status: StatusRecord, action: "rename" | "remove"): void {
  if (status.isFixed) {
    throw new HacopaError("validation", `${status.name} cannot be ${action}d`, {
      rule: "fixed-status",
    });
  }
}

export function checkNotStarting(status: StatusRecord): void {
  if (status.isStarting) {
    throw new HacopaError(
      "validation",
      `${status.name} is the status new tickets start in; set another one before removing it`,
      { rule: "starting-status" },
    );
  }
}

/** The status a removal moves tickets to, or a move places against, is another status. */
export function checkOtherStatus(
  status: StatusRecord,
  other: StatusRecord,
  action: "move-to" | "place",
): void {
  if (status.id !== other.id) return;
  const message =
    action === "move-to"
      ? `the tickets of ${status.name} cannot be moved to ${status.name} itself`
      : `${status.name} cannot be placed before or after itself`;
  throw new HacopaError("validation", message, { rule: "same-status" });
}

/** The order after `moving` is placed before or after `anchor`, as ids. */
export function reorderedIds(
  statuses: readonly StatusRecord[],
  moving: number,
  place: StatusPlace,
  anchor: number,
): number[] {
  if (!statuses.some((s) => s.id === moving)) {
    throw new HacopaError("unexpected", `status ${moving} is not in the list`, { id: moving });
  }
  const ids = statuses.map((s) => s.id).filter((id) => id !== moving);
  const at = ids.indexOf(anchor);
  if (at < 0) {
    throw new HacopaError("unexpected", `status ${anchor} is not in the list`, { id: anchor });
  }
  ids.splice(place === "before" ? at : at + 1, 0, moving);
  return ids;
}

function statusNotFound(name: string, statuses: readonly StatusRecord[]): HacopaError {
  const names = statuses.map((s) => s.name);
  return new HacopaError("not-found", `no status is named "${name}"; ${knownStatuses(names)}`, {
    name,
    statuses: names,
  });
}

function unknownStatus(name: string, statuses: readonly StatusRecord[]): HacopaError {
  const names = statuses.map((s) => s.name);
  return new HacopaError("validation", `no status is named "${name}"; ${knownStatuses(names)}`, {
    rule: "unknown-status",
    name,
    statuses: names,
  });
}

function knownStatuses(names: readonly string[]): string {
  return names.length === 0 ? "there are no statuses" : `the statuses: ${names.join(", ")}`;
}
