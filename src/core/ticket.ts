import { HacopaError } from "./errors.ts";
import { checkName, foldName, sameName } from "./names.ts";
import { STATUS_CATEGORIES, type StatusCategory } from "./status.ts";
import { checkTagName } from "./tag.ts";

export const ETAG_PATTERN = /^[A-Za-z0-9]{6}$/;

export function isEtag(value: string): boolean {
  return ETAG_PATTERN.test(value);
}

const ETAG_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const ETAG_LENGTH = 6;
// The largest multiple of the alphabet's size that fits in a byte: bytes from it up are skipped,
// so every character is equally likely.
const BYTE_LIMIT = 256 - (256 % ETAG_ALPHABET.length);

/** Fills `length` random bytes. */
export type RandomBytes = (length: number) => Uint8Array;

const cryptoBytes: RandomBytes = (length) => crypto.getRandomValues(new Uint8Array(length));

/** A new etag, never equal to `previous`. */
export function newEtag(previous?: string, random: RandomBytes = cryptoBytes): string {
  for (;;) {
    let etag = "";
    while (etag.length < ETAG_LENGTH) {
      for (const byte of random(ETAG_LENGTH)) {
        if (byte < BYTE_LIMIT && etag.length < ETAG_LENGTH) {
          etag += ETAG_ALPHABET[byte % ETAG_ALPHABET.length];
        }
      }
    }
    if (etag !== previous) return etag;
  }
}

/** A ticket as services and front ends see it. Times are ISO 8601 in UTC. The rank is not shown. */
export interface TicketRecord {
  readonly id: number;
  readonly title: string;
  readonly description: string | null;
  /** The status's name. */
  readonly status: string;
  readonly category: StatusCategory;
  /** Sorted by name, ignoring case. */
  readonly tags: readonly string[];
  readonly assignee: string | null;
  /** The milestone's name, or null when the ticket is in none. */
  readonly milestone: string | null;
  /** The ids of the tickets this one depends on, sorted. */
  readonly dependsOn: readonly number[];
  readonly created: string;
  readonly updated: string;
  readonly etag: string;
}

/** A new ticket. Without a status it starts in the starting status. */
export interface NewTicket {
  readonly title: string;
  /** Empty or null is none. */
  readonly description?: string | null;
  /** A status name, compared ignoring case. */
  readonly status?: string;
  readonly tags?: readonly string[];
  /** Empty or null is none. */
  readonly assignee?: string | null;
  /** A milestone name, compared ignoring case. Empty or null is none. */
  readonly milestone?: string | null;
  /** Ticket ids. */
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

/** A ticket matches when it matches every filter given. */
export interface TicketFilter {
  /** A status name, compared ignoring case. */
  readonly status?: string;
  /** One of the status categories. */
  readonly category?: string;
  /** Compared ignoring case. A tag that no ticket has matches nothing. */
  readonly tag?: string;
  /** Compared ignoring case. */
  readonly assignee?: string;
  /** A milestone name, compared ignoring case. */
  readonly milestone?: string;
}

/**
 * What deleting a ticket did. `changedTicketIds` are the tickets whose `dependsOn` named it, and
 * `changedPlanIds` the plans whose lists named it.
 */
export interface TicketDeletion {
  readonly deleted: TicketRecord;
  readonly changedTicketIds: readonly number[];
  readonly changedPlanIds: readonly number[];
}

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

/** The milestone name a ticket write gives, or null for none. */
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

/** The ticket's tags after `change`, or undefined when the change leaves them as they are. */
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

/** The value folded for comparison, or undefined when it is null. */
function folded(value: string | null): string | undefined {
  return value === null ? undefined : foldName(value);
}

/**
 * The tickets matching every filter given, in the order given. Status, tag, assignee and milestone
 * match ignoring case (`sameName`); category matches its exact name.
 */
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

/** Milliseconds since the epoch, as ISO 8601 in UTC. */
export function isoTime(ms: number): string {
  return new Date(ms).toISOString();
}
