import { dependencySet } from "../../core/dependencies.ts";
import type { HacopaError } from "../../core/errors.ts";
import { foldName, sameName } from "../../core/names.ts";
import type { StatusRecord } from "../../core/status.ts";
import type { NewTicket, TicketChange, TicketRecord } from "../../core/ticket.ts";
import { cyclePath } from "./dependency-picker.ts";

/** The ticket form's fields as typed. */
export interface TicketFields {
  readonly title: string;
  readonly description: string;
  readonly status: string;
  /** The milestone's name; empty for none. */
  readonly milestone: string;
  /** Tags separated by commas. */
  readonly tags: string;
  readonly assignee: string;
  /** The ids of the tickets it depends on, sorted. */
  readonly dependsOn: readonly number[];
}

export type TicketFieldKey = keyof TicketFields;

/** The field a refusal's rule is about; a rule no field shows is undefined. */
const FIELD_OF_RULE: Readonly<Record<string, TicketFieldKey>> = {
  "ticket-title": "title",
  "unknown-status": "status",
  "unknown-milestone": "milestone",
  "tag-name": "tags",
  assignee: "assignee",
  cycle: "dependsOn",
  "self-dependency": "dependsOn",
  "unknown-dependency": "dependsOn",
};

/** What the form shows for a ticket, or for a new one, which starts in the starting status. */
export function ticketFields(
  ticket: TicketRecord | undefined,
  statuses: readonly StatusRecord[],
): TicketFields {
  if (ticket === undefined) {
    const starting = statuses.find((status) => status.isStarting) ?? statuses[0];
    return {
      title: "",
      description: "",
      status: starting?.name ?? "",
      milestone: "",
      tags: "",
      assignee: "",
      dependsOn: [],
    };
  }
  return {
    title: ticket.title,
    description: ticket.description ?? "",
    status: ticket.status,
    milestone: ticket.milestone ?? "",
    tags: ticket.tags.join(", "),
    assignee: ticket.assignee ?? "",
    dependsOn: dependencySet(ticket.dependsOn),
  };
}

/** Ticket ids as the form holds them in one value: sorted, separated by commas. */
export function idsText(ids: readonly number[]): string {
  return dependencySet(ids).join(",");
}

export function idsOf(text: string): number[] {
  return dependencySet(
    text
      .split(",")
      .filter((part) => part !== "")
      .map(Number),
  );
}

/**
 * The tags typed separated by commas: each trimmed, the empty ones dropped, and a tag typed again,
 * ignoring case, dropped with the first spelling kept.
 */
export function parseTags(text: string): string[] {
  const tags: string[] = [];
  for (const part of text.split(",")) {
    const tag = part.trim();
    if (tag !== "" && !tags.some((kept) => sameName(kept, tag))) tags.push(tag);
  }
  return tags;
}

function sameTags(a: readonly string[], b: readonly string[]): boolean {
  const folded = new Set(a.map(foldName));
  return a.length === b.length && b.every((tag) => folded.has(foldName(tag)));
}

/** An empty field is no value: the ticket has none. */
function orNull(text: string): string | null {
  return text === "" ? null : text;
}

export function newTicketOf(fields: TicketFields): NewTicket {
  return {
    title: fields.title,
    description: orNull(fields.description),
    status: fields.status,
    milestone: orNull(fields.milestone),
    tags: parseTags(fields.tags),
    assignee: orNull(fields.assignee),
    dependsOn: dependencySet(fields.dependsOn),
  };
}

function sameIds(a: readonly number[], b: readonly number[]): boolean {
  return idsText(a) === idsText(b);
}

/** Only the fields that differ from the ticket's; an empty change when none does. */
export function ticketChangeOf(ticket: TicketRecord, fields: TicketFields): TicketChange {
  const tags = parseTags(fields.tags);
  return {
    ...(fields.title === ticket.title ? {} : { title: fields.title }),
    ...(fields.description === (ticket.description ?? "")
      ? {}
      : { description: orNull(fields.description) }),
    ...(fields.status === ticket.status ? {} : { status: fields.status }),
    ...(fields.milestone === (ticket.milestone ?? "")
      ? {}
      : { milestone: orNull(fields.milestone) }),
    ...(sameTags(tags, ticket.tags) ? {} : { tags }),
    ...(fields.assignee === (ticket.assignee ?? "") ? {} : { assignee: orNull(fields.assignee) }),
    ...(sameIds(fields.dependsOn, ticket.dependsOn)
      ? {}
      : { dependsOn: dependencySet(fields.dependsOn) }),
  };
}

export function isEmptyChange(change: TicketChange): boolean {
  return Object.keys(change).length === 0;
}

/** What the form shows for a refusal, tickets named `#1`: a cycle's path as `#1 → #2 → #1`. */
export function refusalMessage(error: HacopaError): string {
  const { rule, id, path, ids } = error.details;
  if (rule === "self-dependency") return `#${String(id)} cannot depend on itself`;
  if (rule === "unknown-dependency" && Array.isArray(ids) && ids.length > 0) {
    const named = ids.map((each) => `#${String(each)}`).join(", ");
    return ids.length === 1
      ? `cannot depend on ${named}: it does not exist`
      : `cannot depend on ${named}: they do not exist`;
  }
  if (rule !== "cycle" || !Array.isArray(path) || path.length < 2) return error.message;
  const steps = path.map(Number);
  return `#${String(id)} cannot depend on #${steps[1]}: it would make the cycle ${cyclePath(steps)}`;
}

/** The field a refusal is about, when one of the form's fields is. */
export function refusedField(error: HacopaError): TicketFieldKey | undefined {
  const { rule } = error.details;
  return typeof rule === "string" ? FIELD_OF_RULE[rule] : undefined;
}
