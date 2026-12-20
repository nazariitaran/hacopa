import type { CommandSpec, FlagSpec } from "../registry.ts";
import { AUTHOR_FLAG, INBOX_FLAG, linesFlagSpec, OUTPUT_FLAG } from "./shared.ts";

const DEPENDS_ON_FLAG: FlagSpec = {
  name: "depends-on",
  kind: "string",
  value: "ids",
  summary: "the ticket ids it depends on, as in 2,3",
};

export const TICKET_COMMANDS: readonly CommandSpec[] = [
  {
    name: "ticket create",
    summary:
      "create a ticket at the end of the order, in the starting status unless --status names another",
    needsProject: true,
    flags: [
      { name: "title", kind: "string", value: "title", summary: "the title", required: true },
      { name: "description", kind: "string", summary: "the description", body: true },
      { name: "status", kind: "string", value: "status", summary: "a status name" },
      { name: "tag", kind: "strings", value: "tag", summary: "a tag" },
      { name: "assignee", kind: "string", value: "assignee", summary: "who the ticket is for" },
      { name: "milestone", kind: "string", value: "milestone", summary: "a milestone name" },
      DEPENDS_ON_FLAG,
    ],
    check: async (line) => (await import("../handlers/tickets.ts")).checkTicketCreate(line),
    run: async (call) => (await import("../handlers/tickets.ts")).ticketCreate(call),
  },
  {
    name: "ticket show",
    summary: "show a ticket",
    needsProject: true,
    args: [{ name: "ref", summary: "the ticket's id, or its title in double quotes" }],
    flags: [linesFlagSpec("description")],
    check: async (line) => {
      (await import("../lines.ts")).linesFlag(line);
    },
    run: async (call) => (await import("../handlers/tickets.ts")).ticketShow(call),
  },
  {
    name: "ticket export",
    summary: "export a ticket as standard markdown with its metadata, description and comments",
    needsProject: true,
    args: [{ name: "ref", summary: "the ticket's id, or its title in double quotes" }],
    flags: [OUTPUT_FLAG],
    check: async (line) => (await import("../handlers/export.ts")).checkExportOutput(line),
    run: async (call) => (await import("../handlers/export.ts")).ticketExport(call),
  },
  {
    name: "ticket open",
    summary:
      "in a terminal, open the TUI on the ticket over the startup page; else check that it exists",
    needsProject: true,
    args: [{ name: "ref", summary: "the ticket's id, or its title in double quotes" }],
    run: async (call) => (await import("../handlers/open.ts")).openCheck(call, "ticket"),
  },
  {
    name: "ticket list",
    summary: "list the tickets in rank order, keeping those that match every filter given",
    needsProject: true,
    flags: [
      { name: "status", kind: "string", value: "status", summary: "a status name" },
      {
        name: "category",
        kind: "string",
        value: "category",
        summary: "a status category: backlog, unstarted, started or complete",
      },
      { name: "tag", kind: "string", value: "tag", summary: "a tag" },
      { name: "assignee", kind: "string", value: "assignee", summary: "an assignee" },
      { name: "milestone", kind: "string", value: "milestone", summary: "a milestone name" },
    ],
    run: async (call) => (await import("../handlers/tickets.ts")).ticketList(call),
  },
  {
    name: "ticket update",
    summary: "change the fields named; the others keep their values",
    needsProject: true,
    args: [{ name: "id", summary: "the ticket's id" }],
    flags: [
      { name: "title", kind: "string", value: "title", summary: "the new title" },
      {
        name: "description",
        kind: "string",
        summary: 'the new description; "" clears it',
        body: true,
      },
      { name: "status", kind: "string", value: "status", summary: "the new status's name" },
      { name: "add-tag", kind: "strings", value: "tag", summary: "a tag to add" },
      { name: "remove-tag", kind: "strings", value: "tag", summary: "a tag to remove" },
      {
        name: "assignee",
        kind: "string",
        value: "assignee",
        summary: 'the new assignee; "" clears it',
      },
      {
        name: "milestone",
        kind: "string",
        value: "milestone",
        summary: 'the new milestone; "" clears it',
      },
      {
        ...DEPENDS_ON_FLAG,
        summary: 'the new set of ticket ids it depends on, as in 2,3; "" clears it',
      },
      { name: "add-dep", kind: "strings", value: "id", summary: "a ticket id to depend on" },
      {
        name: "remove-dep",
        kind: "strings",
        value: "id",
        summary: "a ticket id to stop depending on",
      },
      {
        name: "if-match",
        kind: "string",
        value: "etag",
        summary: "write only if the ticket still has this etag; otherwise fail with conflict",
      },
    ],
    check: async (line) => (await import("../handlers/tickets.ts")).checkTicketUpdate(line),
    run: async (call) => (await import("../handlers/tickets.ts")).ticketUpdate(call),
  },
  {
    name: "ticket delete",
    summary: "delete a ticket; the tickets that depend on it lose that dependency",
    needsProject: true,
    args: [{ name: "id", summary: "the ticket's id" }],
    check: async (line) => (await import("../handlers/tickets.ts")).checkTicketId(line),
    run: async (call) => (await import("../handlers/tickets.ts")).ticketDelete(call),
  },
  {
    name: "ticket move",
    summary: "place a ticket before or after another, or at the top or the bottom of the order",
    hidden: true,
    needsProject: true,
    args: [{ name: "id", summary: "the ticket's id" }],
    flags: [
      { name: "before", kind: "string", value: "id", summary: "place it just before this ticket" },
      { name: "after", kind: "string", value: "id", summary: "place it just after this ticket" },
      { name: "top", kind: "boolean", summary: "place it first" },
      { name: "bottom", kind: "boolean", summary: "place it last" },
    ],
    check: async (line) => (await import("../handlers/tickets.ts")).checkTicketMove(line),
    run: async (call) => (await import("../handlers/tickets.ts")).ticketMove(call),
  },
  {
    name: "ticket comment list",
    summary: "list the comments on a ticket, oldest first",
    needsProject: true,
    args: [{ name: "ticket-id", summary: "the ticket's id" }],
    check: async (line) =>
      (await import("../handlers/ticket-comments.ts")).checkTicketCommentTicketId(line),
    run: async (call) => (await import("../handlers/ticket-comments.ts")).ticketCommentList(call),
  },
  {
    name: "ticket comment add",
    summary: "add a comment to a ticket",
    needsProject: true,
    args: [{ name: "ticket-id", summary: "the ticket's id" }],
    flags: [
      { name: "body", kind: "string", summary: "the comment body", body: true, required: true },
      AUTHOR_FLAG,
      INBOX_FLAG,
    ],
    check: async (line) =>
      (await import("../handlers/ticket-comments.ts")).checkTicketCommentTicketId(line),
    run: async (call) => (await import("../handlers/ticket-comments.ts")).ticketCommentAdd(call),
  },
  {
    name: "ticket comment delete",
    summary: "delete a ticket comment",
    needsProject: true,
    args: [{ name: "comment-id", summary: "the comment's id" }],
    check: async (line) =>
      (await import("../handlers/ticket-comments.ts")).checkTicketCommentId(line),
    run: async (call) => (await import("../handlers/ticket-comments.ts")).ticketCommentDelete(call),
  },
];
