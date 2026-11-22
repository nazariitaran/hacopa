import type { TicketChange, TicketRecord } from "../core/ticket.ts";
import {
  createTicket,
  deleteTicket,
  getTicket,
  listTickets,
  updateTicket,
} from "../service/tickets.ts";
import { usageError } from "./args.ts";
import type { Call, CallLine, CommandOutput } from "./registry.ts";

const TICKET_ID = /^[1-9][0-9]*$/;

/** The id argument is a usage error when it is not a positive whole number; its value is not echoed. */
function ticketId(line: CallLine, command: string): number {
  const text = line.arg("id");
  const id = Number(text);
  if (!TICKET_ID.test(text) || !Number.isSafeInteger(id)) {
    throw usageError("<id> is a ticket id, a positive whole number", command.split(" "), {
      argument: "id",
    });
  }
  return id;
}

function listed(values: readonly (string | number)[]): string {
  return values.length === 0 ? "-" : values.join(", ");
}

/** The fields one per line, then the description as written. */
export function ticketText(ticket: TicketRecord): string {
  const fields = [
    `ticket ${ticket.id}: ${ticket.title}`,
    `status    ${ticket.status} (${ticket.category})`,
    `tags      ${listed(ticket.tags)}`,
    `assignee  ${ticket.assignee ?? "-"}`,
    `depends   ${listed(ticket.dependsOn)}`,
    `created   ${ticket.created}`,
    `updated   ${ticket.updated}`,
    `etag      ${ticket.etag}`,
  ].join("\n");
  return ticket.description === null ? fields : `${fields}\n\n${ticket.description}`;
}

/** One line per ticket: id, status, title, then tags and assignee when it has them. */
export function ticketListText(tickets: readonly TicketRecord[]): string {
  if (tickets.length === 0) return "no tickets";
  let idWidth = 0;
  let statusWidth = 0;
  for (const t of tickets) {
    idWidth = Math.max(idWidth, String(t.id).length);
    statusWidth = Math.max(statusWidth, t.status.length);
  }
  return tickets
    .map((t) => {
      const parts = [String(t.id).padStart(idWidth), t.status.padEnd(statusWidth), t.title];
      if (t.tags.length > 0) parts.push(`[${t.tags.join(", ")}]`);
      if (t.assignee !== null) parts.push(`@${t.assignee}`);
      return parts.join("  ");
    })
    .join("\n");
}

type Given<T> = { [K in keyof T]?: Exclude<T[K], undefined> };

/** The fields whose flag was given; the service reads a missing field as "leave it". */
function given<T extends object>(fields: T): Given<T> {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as Given<T>;
}

function shown(ticket: TicketRecord): CommandOutput {
  return { value: ticket, text: ticketText(ticket) };
}

export async function ticketCreate(call: Call): Promise<CommandOutput> {
  const ticket = await createTicket(call.resolvedProject(), {
    title: call.string("title") ?? "",
    tags: call.strings("tag"),
    ...given({ description: call.string("description"), assignee: call.string("assignee") }),
  });
  return shown(ticket);
}

export async function ticketShow(call: Call): Promise<CommandOutput> {
  return shown(await getTicket(call.resolvedProject(), ticketId(call, "ticket show")));
}

export async function ticketList(call: Call): Promise<CommandOutput> {
  const filter = given({
    status: call.string("status"),
    category: call.string("category"),
    tag: call.string("tag"),
    assignee: call.string("assignee"),
  });
  const tickets = await listTickets(call.resolvedProject(), filter);
  return { value: tickets, text: ticketListText(tickets) };
}

/** The `check` of the commands whose only argument is a ticket id. */
export function checkTicketId(line: CallLine, command: string): void {
  ticketId(line, command);
}

const UPDATE_FIELDS = ["--title", "--description", "--add-tag", "--remove-tag", "--assignee"];

function updateChange(line: CallLine): TicketChange {
  const addTags = line.strings("add-tag");
  const removeTags = line.strings("remove-tag");
  return given({
    title: line.string("title"),
    description: line.string("description"),
    assignee: line.string("assignee"),
    addTags: addTags.length === 0 ? undefined : addTags,
    removeTags: removeTags.length === 0 ? undefined : removeTags,
  });
}

export function checkTicketUpdate(line: CallLine): void {
  ticketId(line, "ticket update");
  if (Object.keys(updateChange(line)).length === 0) {
    throw usageError(
      `the update names no field to change: give at least one of ${UPDATE_FIELDS.join(", ")}`,
      ["ticket", "update"],
      { flags: UPDATE_FIELDS },
    );
  }
}

export async function ticketUpdate(call: Call): Promise<CommandOutput> {
  const id = ticketId(call, "ticket update");
  const change = updateChange(call);
  return shown(await updateTicket(call.resolvedProject(), id, change, call.string("if-etag")));
}

export async function ticketDelete(call: Call): Promise<CommandOutput> {
  const result = await deleteTicket(call.resolvedProject(), ticketId(call, "ticket delete"));
  const changed = result.changedTicketIds;
  const lost =
    changed.length === 0
      ? "no ticket lost a dependency"
      : `${changed.length} ${changed.length === 1 ? "ticket" : "tickets"} lost a dependency: ${changed.join(", ")}`;
  return {
    value: result,
    text: `deleted ticket ${result.deleted.id}: ${result.deleted.title}\n${lost}`,
  };
}
