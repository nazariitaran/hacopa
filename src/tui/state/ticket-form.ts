import type { HacopaError } from "../../core/errors.ts";
import { foldName, sameName } from "../../core/names.ts";
import type { StatusRecord } from "../../core/status.ts";
import type { NewTicket, TicketChange, TicketRecord } from "../../core/ticket.ts";

/** The ticket form's fields as typed. */
export interface TicketFields {
  readonly title: string;
  readonly description: string;
  readonly status: string;
  /** Tags separated by commas. */
  readonly tags: string;
  readonly assignee: string;
}

export type TicketFieldKey = keyof TicketFields;

/** The field a refusal's rule is about; a rule no field shows is undefined. */
const FIELD_OF_RULE: Readonly<Record<string, TicketFieldKey>> = {
  "ticket-title": "title",
  "unknown-status": "status",
  "tag-name": "tags",
  assignee: "assignee",
};

/** What the form shows for a ticket, or for a new one, which starts in the starting status. */
export function ticketFields(
  ticket: TicketRecord | undefined,
  statuses: readonly StatusRecord[],
): TicketFields {
  if (ticket === undefined) {
    const starting = statuses.find((status) => status.isStarting) ?? statuses[0];
    return { title: "", description: "", status: starting?.name ?? "", tags: "", assignee: "" };
  }
  return {
    title: ticket.title,
    description: ticket.description ?? "",
    status: ticket.status,
    tags: ticket.tags.join(", "),
    assignee: ticket.assignee ?? "",
  };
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
    tags: parseTags(fields.tags),
    assignee: orNull(fields.assignee),
  };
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
    ...(sameTags(tags, ticket.tags) ? {} : { tags }),
    ...(fields.assignee === (ticket.assignee ?? "") ? {} : { assignee: orNull(fields.assignee) }),
  };
}

export function isEmptyChange(change: TicketChange): boolean {
  return Object.keys(change).length === 0;
}

/** The field a refusal is about, when one of the form's fields is. */
export function refusedField(error: HacopaError): TicketFieldKey | undefined {
  const { rule } = error.details;
  return typeof rule === "string" ? FIELD_OF_RULE[rule] : undefined;
}
