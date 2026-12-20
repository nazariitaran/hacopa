import { HacopaError } from "../errors.ts";
import { checkName, foldName, sameName } from "../names.ts";
import { STATUS_CATEGORIES, type StatusCategory } from "./status.ts";
import { checkTagName } from "./tag.ts";

/** Times are ISO 8601 in UTC. The rank is not shown. */
export interface TicketRecord {
  readonly id: number;
  readonly title: string;
  readonly description: string | null;
  readonly status: string;
  readonly category: StatusCategory;
  /** Sorted by name, ignoring case. */
  readonly tags: readonly string[];
  readonly assignee: string | null;
  readonly milestone: string | null;
  /** Sorted ascending. */
  readonly dependsOn: readonly number[];
  readonly created: string;
  readonly updated: string;
  readonly etag: string;
}

/** Without a status it starts in the starting status. */
export interface NewTicket {
  readonly title: string;
  /** Empty or null is none. */
  readonly description?: string | null;
  readonly status?: string;
  readonly tags?: readonly string[];
  /** Empty or null is none. */
  readonly assignee?: string | null;
  /** A milestone name, compared ignoring case. Empty or null is none. */
  readonly milestone?: string | null;
  readonly dependsOn?: readonly number[];
  /** Ids of the tickets that depend on this one: each gains the dependency, which edits it. */
  readonly blocks?: readonly number[];
}

/**
 * The fields an update changes; a field left out keeps its value. `tags` replaces the set, then
 * `addTags` and `removeTags` apply, and the same for `dependsOn` with `addDeps` and `removeDeps`. An
 * empty or null description, assignee or milestone clears it; a milestone is named ignoring case.
 *
 * `addBlocks` and `removeBlocks` name tickets that gain or lose a dependency on this one, so they
 * edit those tickets; a change of them alone leaves this ticket's etag and `updated` as they are.
 */
export interface TicketChange {
  readonly title?: string;
  readonly description?: string | null;
  readonly status?: string;
  readonly tags?: readonly string[];
  readonly addTags?: readonly string[];
  readonly removeTags?: readonly string[];
  readonly assignee?: string | null;
  readonly milestone?: string | null;
  readonly dependsOn?: readonly number[];
  readonly addDeps?: readonly number[];
  readonly removeDeps?: readonly number[];
  readonly addBlocks?: readonly number[];
  readonly removeBlocks?: readonly number[];
}

/** A ticket matches when it matches every filter given. All but `category` compare ignoring case. */
export interface TicketFilter {
  readonly status?: string;
  readonly category?: string;
  readonly tag?: string;
  readonly assignee?: string;
  readonly milestone?: string;
}

/** `changedTicketIds` are the tickets whose `dependsOn` named it. */
export interface TicketDeletion {
  readonly deleted: TicketRecord;
  readonly changedTicketIds: readonly number[];
}

export type TicketPlace =
  | "top"
  | "bottom"
  | { readonly before: number }
  | { readonly after: number };

/** Titles are one line in every view, so they follow the name rule. */
export function checkTitle(title: string): void {
  checkName(title, "ticket title", "ticket-title");
}

export function storedDescription(description: string | null | undefined): string | null {
  return description === undefined || description === "" ? null : description;
}

export function storedAssignee(assignee: string | null | undefined): string | null {
  if (assignee === undefined || assignee === null || assignee === "") return null;
  checkName(assignee, "assignee", "assignee");
  return assignee;
}

export function givenMilestone(milestone: string | null | undefined): string | null {
  return milestone === undefined || milestone === null || milestone === "" ? null : milestone;
}

/** The tags as a set, compared ignoring case: the first spelling of each is kept. */
export function tagSet(tags: readonly string[]): string[] {
  const kept: string[] = [];
  for (const tag of tags) {
    checkTagName(tag);
    if (!kept.some((k) => sameName(k, tag))) kept.push(tag);
  }
  return kept;
}

/** Undefined when the change leaves them as they are. */
export function changedTags(
  current: readonly string[],
  change: TicketChange,
): string[] | undefined {
  if (
    change.tags === undefined &&
    change.addTags === undefined &&
    change.removeTags === undefined
  ) {
    return undefined;
  }
  const removed = tagSet(change.removeTags ?? []);
  const kept = tagSet([...(change.tags ?? current), ...(change.addTags ?? [])]);
  return kept.filter((tag) => !removed.some((r) => sameName(r, tag)));
}

export function checkNewTicket(ticket: NewTicket): void {
  checkTitle(ticket.title);
  storedAssignee(ticket.assignee);
  tagSet(ticket.tags ?? []);
}

/** Checks every value of a change, so a refused change is refused before anything is read. */
export function checkTicketChange(change: TicketChange): void {
  if (Object.values(change).every((value) => value === undefined)) {
    throw new HacopaError("validation", "the update names no field to change", {
      rule: "empty-update",
    });
  }
  if (change.title !== undefined) checkTitle(change.title);
  storedAssignee(change.assignee);
  changedTags([], change);
}

export function isTicketId(id: number): boolean {
  return Number.isSafeInteger(id) && id > 0;
}

export function ticketNotFound(id: number): HacopaError {
  return new HacopaError("not-found", `ticket ${id} does not exist`, { id });
}

export function unknownTicket(id: number): HacopaError {
  return new HacopaError("validation", `ticket ${id} does not exist`, {
    rule: "unknown-ticket",
    id,
  });
}

export function placeAnchor(id: number, place: Exclude<TicketPlace, string>): number {
  const anchor = "before" in place ? place.before : place.after;
  if (anchor === id) {
    throw new HacopaError("validation", `ticket ${id} cannot be placed next to itself`, {
      rule: "same-ticket",
      id,
    });
  }
  return anchor;
}

export function ticketConflict(id: number, ifEtag: string, etag: string): HacopaError {
  return new HacopaError(
    "conflict",
    `ticket ${id} changed since it was loaded: its etag is ${etag}, not ${ifEtag}`,
    { id, ifEtag, etag },
  );
}

export function checkCategoryFilter(category: string): StatusCategory {
  const found = STATUS_CATEGORIES.find((c) => c === category);
  if (found !== undefined) return found;
  throw new HacopaError("validation", `a category is one of: ${STATUS_CATEGORIES.join(", ")}`, {
    rule: "unknown-category",
    category,
    categories: [...STATUS_CATEGORIES],
  });
}

function folded(value: string | null): string | undefined {
  return value === null ? undefined : foldName(value);
}

export function matchingTickets(
  tickets: readonly TicketRecord[],
  filter: TicketFilter,
): TicketRecord[] {
  const { status, category, tag, assignee, milestone } = filter;
  if (
    status === undefined &&
    category === undefined &&
    tag === undefined &&
    assignee === undefined &&
    milestone === undefined
  ) {
    return [...tickets];
  }
  const wantedStatus = status === undefined ? undefined : foldName(status);
  const wantedTag = tag === undefined ? undefined : foldName(tag);
  const wantedAssignee = assignee === undefined ? undefined : foldName(assignee);
  const wantedMilestone = milestone === undefined ? undefined : foldName(milestone);
  return tickets.filter(
    (ticket) =>
      (wantedStatus === undefined || foldName(ticket.status) === wantedStatus) &&
      (category === undefined || ticket.category === category) &&
      (wantedTag === undefined || ticket.tags.some((each) => foldName(each) === wantedTag)) &&
      (wantedAssignee === undefined || folded(ticket.assignee) === wantedAssignee) &&
      (wantedMilestone === undefined || folded(ticket.milestone) === wantedMilestone),
  );
}
