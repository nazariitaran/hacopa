import type { CommandSpec } from "./registry.ts";

/**
 * The shipped commands. Each handler module is loaded with `import()` inside `run`, so a call loads
 * only the command it runs.
 */
export const COMMANDS: readonly CommandSpec[] = [
  {
    name: "logs",
    summary: "print the diagnostic log, oldest first",
    flags: [
      {
        name: "level",
        kind: "string",
        value: "level",
        summary: "keep this level and the ones above: error, warn, info or debug",
      },
    ],
    run: async (call) => (await import("./logs.ts")).logs(call),
  },
  {
    name: "init",
    summary: "create a project for this folder, or link this folder to a project",
    flags: [
      {
        name: "name",
        kind: "string",
        value: "name",
        summary: "the project's name; the folder's path by default",
      },
      {
        name: "link",
        kind: "string",
        value: "project",
        summary: "make this folder open an existing project",
      },
    ],
    run: async (call) => (await import("./init.ts")).init(call),
  },
  {
    name: "project list",
    summary: "list the projects with their ids and folders",
    run: async (call) => (await import("./project.ts")).projectList(call),
  },
  {
    name: "ticket create",
    summary: "create a ticket in the starting status, at the end of the order",
    needsProject: true,
    flags: [
      { name: "title", kind: "string", value: "title", summary: "the title", required: true },
      { name: "description", kind: "string", summary: "the description", body: true },
      { name: "tag", kind: "strings", value: "tag", summary: "a tag" },
      { name: "assignee", kind: "string", value: "assignee", summary: "who the ticket is for" },
    ],
    run: async (call) => (await import("./tickets.ts")).ticketCreate(call),
  },
  {
    name: "ticket show",
    summary: "show a ticket",
    needsProject: true,
    args: [{ name: "id", summary: "the ticket's id" }],
    run: async (call) => (await import("./tickets.ts")).ticketShow(call),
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
    ],
    run: async (call) => (await import("./tickets.ts")).ticketList(call),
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
      { name: "add-tag", kind: "strings", value: "tag", summary: "a tag to add" },
      { name: "remove-tag", kind: "strings", value: "tag", summary: "a tag to remove" },
      {
        name: "assignee",
        kind: "string",
        value: "assignee",
        summary: 'the new assignee; "" clears it',
      },
      {
        name: "if-etag",
        kind: "string",
        value: "etag",
        summary: "fail with conflict unless the ticket still has this etag",
      },
    ],
    run: async (call) => (await import("./tickets.ts")).ticketUpdate(call),
  },
  {
    name: "ticket delete",
    summary: "delete a ticket; the tickets that depend on it lose that dependency",
    needsProject: true,
    args: [{ name: "id", summary: "the ticket's id" }],
    run: async (call) => (await import("./tickets.ts")).ticketDelete(call),
  },
];
