import { foldName } from "../../../core/names.ts";
import type { PageSummary } from "../../../core/page.ts";
import { STATUS_TOKENS } from "../../../core/themes/tokens.ts";
import type { TicketRecord } from "../../../core/ticket.ts";
import { oneLine } from "../cut.ts";
import type { MarkdownStops, StopActions } from "./runs.ts";

// Built once per list the project holds, so a page with many links looks each up in one step.
const pageNames = new WeakMap<readonly PageSummary[], ReadonlySet<string>>();
const ticketIds = new WeakMap<readonly TicketRecord[], ReadonlyMap<number, TicketRecord>>();

function namesOf(pages: readonly PageSummary[]): ReadonlySet<string> {
  let names = pageNames.get(pages);
  if (names === undefined) {
    names = new Set(pages.map((page) => foldName(page.name)));
    pageNames.set(pages, names);
  }
  return names;
}

function ticketsOf(tickets: readonly TicketRecord[]): ReadonlyMap<number, TicketRecord> {
  let byId = ticketIds.get(tickets);
  if (byId === undefined) {
    byId = new Map(tickets.map((ticket) => [ticket.id, ticket]));
    ticketIds.set(tickets, byId);
  }
  return byId;
}

function opening(open: () => void): StopActions {
  return { act: open, click: open };
}

/**
 * A wiki link drawn from the project the page was laid out from: a page link in `accent`, a ticket
 * link in its status's colour, with the ticket's title when it has no text of its own, and a link to
 * nothing in `error`. `enter` and a click open it through the reader's data, which finds the target
 * again as it runs. A reader given no project draws its links in `accent`, with no stop.
 */
export const linkLook: NonNullable<MarkdownStops["link"]> = (link, context) => {
  const { project, openPage, openTicket } = context.data;
  if (project === undefined) return undefined;
  const { ticket: id, page: name } = link;
  if (id !== undefined) {
    const actions = openTicket === undefined ? undefined : opening(() => openTicket(id));
    const ticket = ticketsOf(project.tickets).get(id);
    const bare = link.label !== true;
    const after =
      bare && ticket === undefined
        ? " unknown ticket"
        : bare && ticket !== undefined
          ? ` ${oneLine(ticket.title)}`
          : undefined;
    return {
      fg: ticket === undefined ? "error" : STATUS_TOKENS[ticket.category],
      ...(after === undefined ? {} : { after }),
      ...(actions === undefined ? {} : { actions }),
    };
  }
  if (name === undefined) return undefined;
  const actions = openPage === undefined ? undefined : opening(() => openPage(name));
  return {
    fg: namesOf(project.pages).has(foldName(name)) ? "accent" : "error",
    ...(actions === undefined ? {} : { actions }),
  };
};
