import { sliceLines } from "../core/line-range.ts";
import type { TicketPlace } from "../core/rank.ts";
import type { NewTicket, TicketChange, TicketRecord } from "../core/ticket.ts";
import {
  createTicket,
  deleteTicket,
  getTicket,
  listTickets,
  moveTicket,
  updateTicket,
} from "../service/tickets.ts";
import { usageError } from "./args.ts";
import { linesFlag, sliceText } from "./lines.ts";
import { idArg, parsedId, refId } from "./refs.ts";
import type { Call, CallLine, CommandOutput } from "./registry.ts";

function ticketId(line: CallLine, command: string): number {
  return idArg(line, command, "ticket");
}

function badIdFlag(flag: string, command: string, what: string): never {
  throw usageError(`--${flag} takes ${what}`, command.split(" "), { flag: `--${flag}` });
}

/** A ticket id given as a flag's value, checked as the id argument is. */
function idFlag(flag: string, value: string, command: string): number {
  return parsedId(value) ?? badIdFlag(flag, command, "a ticket id, a positive whole number");
}

/** `--depends-on`: ticket ids separated by commas; `""` is none. */
function dependsOnFlag(line: CallLine, command: string): number[] | undefined {
  const value = line.string("depends-on");
  if (value === undefined) return undefined;
  if (value === "") return [];
  return value
    .split(",")
    .map(
      (item) =>
        parsedId(item) ??
        badIdFlag("depends-on", command, "ticket ids separated by commas, as in 2,3"),
    );
}

/** A repeatable flag that takes one ticket id each time. */
function idsFlag(line: CallLine, flag: string, command: string): number[] | undefined {
  const values = line.strings(flag);
  return values.length === 0 ? undefined : values.map((value) => idFlag(flag, value, command));
}

function listed(values: readonly (string | number)[]): string {
  return values.length === 0 ? "-" : values.join(", ");
}

/** The fields one per line, then the description as written. */
export function ticketText(ticket: TicketRecord, commentCount?: number): string {
  const lines = [
    `ticket ${ticket.id}: ${ticket.title}`,
    `status    ${ticket.status} (${ticket.category})`,
    `tags      ${listed(ticket.tags)}`,
    `assignee  ${ticket.assignee ?? "-"}`,
    `milestone ${ticket.milestone ?? "-"}`,
    `depends   ${listed(ticket.dependsOn)}`,
    `created   ${ticket.created}`,
    `updated   ${ticket.updated}`,
    `etag      ${ticket.etag}`,
  ];
  if (commentCount !== undefined && commentCount > 0) {
    lines.push(`comments  ${commentCount}`);
  }
  const fields = lines.join("\n");
  return ticket.description === null ? fields : `${fields}\n\n${ticket.description}`;
}

/** One line per ticket: id, status, title, then tags, assignee and milestone when it has them. */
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
      if (t.milestone !== null) parts.push(`(${t.milestone})`);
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

function newTicket(line: CallLine): NewTicket {
  return {
    title: line.string("title") ?? "",
    tags: line.strings("tag"),
    ...given({
      description: line.string("description"),
      status: line.string("status"),
      assignee: line.string("assignee"),
      milestone: line.string("milestone"),
      dependsOn: dependsOnFlag(line, "ticket create"),
    }),
  };
}

export function checkTicketCreate(line: CallLine): void {
  newTicket(line);
}

export async function ticketCreate(call: Call): Promise<CommandOutput> {
  return shown(await createTicket(call.resolvedProject(), newTicket(call)));
}

export async function ticketShow(call: Call): Promise<CommandOutput> {
  const project = call.resolvedProject();
  const id = await refId(project, "ticket", call.arg("ref"));
  const ticket = await getTicket(project, id);
  const { countTicketComments } = await import("../service/comments.ts");
  const commentCount = await countTicketComments(project, id);
  const range = linesFlag(call, "ticket show");
  if (range === undefined) {
    return { value: { ...ticket, commentCount }, text: ticketText(ticket, commentCount) };
  }
  const slice = sliceLines(ticket.description, range, "description");
  const { from, to, total } = slice;
  return {
    value: { ...ticket, description: slice.text, commentCount, lines: { from, to, total } },
    text: `${ticketText({ ...ticket, description: null }, commentCount)}\n\n${sliceText(slice)}`,
  };
}

export async function ticketList(call: Call): Promise<CommandOutput> {
  const filter = given({
    status: call.string("status"),
    category: call.string("category"),
    tag: call.string("tag"),
    assignee: call.string("assignee"),
    milestone: call.string("milestone"),
  });
  const tickets = await listTickets(call.resolvedProject(), filter);
  return { value: tickets, text: ticketListText(tickets) };
}

/** The `check` of the commands whose only argument is a ticket id. */
export function checkTicketId(line: CallLine, command: string): void {
  ticketId(line, command);
}

const UPDATE_FIELDS = [
  "--title",
  "--description",
  "--status",
  "--add-tag",
  "--remove-tag",
  "--assignee",
  "--milestone",
  "--depends-on",
  "--add-dep",
  "--remove-dep",
];

function updateChange(line: CallLine): TicketChange {
  const command = "ticket update";
  const addTags = line.strings("add-tag");
  const removeTags = line.strings("remove-tag");
  return given({
    title: line.string("title"),
    description: line.string("description"),
    status: line.string("status"),
    assignee: line.string("assignee"),
    milestone: line.string("milestone"),
    addTags: addTags.length === 0 ? undefined : addTags,
    removeTags: removeTags.length === 0 ? undefined : removeTags,
    dependsOn: dependsOnFlag(line, command),
    addDeps: idsFlag(line, "add-dep", command),
    removeDeps: idsFlag(line, "remove-dep", command),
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
  return shown(await updateTicket(call.resolvedProject(), id, change, call.string("if-match")));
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

const PLACE_FLAGS = ["--before", "--after", "--top", "--bottom"];

/** Exactly one of `--before <id>`, `--after <id>`, `--top` and `--bottom`. */
function ticketPlace(line: CallLine): TicketPlace {
  const command = "ticket move";
  const before = line.string("before");
  const after = line.string("after");
  const places: TicketPlace[] = [];
  if (before !== undefined) places.push({ before: idFlag("before", before, command) });
  if (after !== undefined) places.push({ after: idFlag("after", after, command) });
  if (line.boolean("top")) places.push("top");
  if (line.boolean("bottom")) places.push("bottom");
  const [place, other] = places;
  if (place === undefined || other !== undefined) {
    throw usageError(`give exactly one of ${PLACE_FLAGS.join(", ")}`, ["ticket", "move"], {
      flags: PLACE_FLAGS,
    });
  }
  return place;
}

export function checkTicketMove(line: CallLine): void {
  ticketId(line, "ticket move");
  ticketPlace(line);
}

export async function ticketMove(call: Call): Promise<CommandOutput> {
  const id = ticketId(call, "ticket move");
  return shown(await moveTicket(call.resolvedProject(), id, ticketPlace(call)));
}
