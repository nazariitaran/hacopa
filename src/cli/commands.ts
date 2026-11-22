import type { ArgSpec, CommandSpec, FlagSpec } from "./registry.ts";

const DEPENDS_ON_FLAG: FlagSpec = {
  name: "depends-on",
  kind: "string",
  value: "ids",
  summary: "the ticket ids it depends on, as in 2,3",
};

const STATUS_ARG: ArgSpec = { name: "name", summary: "the status's name" };
const TAG_ARG: ArgSpec = { name: "name", summary: "the tag's name" };

const SCOPE_FLAG: FlagSpec = {
  name: "scope",
  kind: "string",
  value: "scope",
  summary: "user or project; needed for a key that both scopes have",
};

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
    summary:
      "create a ticket at the end of the order, in the starting status unless --status names another",
    needsProject: true,
    flags: [
      { name: "title", kind: "string", value: "title", summary: "the title", required: true },
      { name: "description", kind: "string", summary: "the description", body: true },
      { name: "status", kind: "string", value: "status", summary: "a status name" },
      { name: "tag", kind: "strings", value: "tag", summary: "a tag" },
      { name: "assignee", kind: "string", value: "assignee", summary: "who the ticket is for" },
      DEPENDS_ON_FLAG,
    ],
    check: async (line) => (await import("./tickets.ts")).checkTicketCreate(line),
    run: async (call) => (await import("./tickets.ts")).ticketCreate(call),
  },
  {
    name: "ticket show",
    summary: "show a ticket",
    needsProject: true,
    args: [{ name: "id", summary: "the ticket's id" }],
    check: async (line) => (await import("./tickets.ts")).checkTicketId(line, "ticket show"),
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
        name: "if-etag",
        kind: "string",
        value: "etag",
        summary: "fail with conflict unless the ticket still has this etag",
      },
    ],
    check: async (line) => (await import("./tickets.ts")).checkTicketUpdate(line),
    run: async (call) => (await import("./tickets.ts")).ticketUpdate(call),
  },
  {
    name: "ticket delete",
    summary: "delete a ticket; the tickets that depend on it lose that dependency",
    needsProject: true,
    args: [{ name: "id", summary: "the ticket's id" }],
    check: async (line) => (await import("./tickets.ts")).checkTicketId(line, "ticket delete"),
    run: async (call) => (await import("./tickets.ts")).ticketDelete(call),
  },
  {
    name: "ticket move",
    summary: "place a ticket before or after another, or at the top or the bottom of the order",
    needsProject: true,
    args: [{ name: "id", summary: "the ticket's id" }],
    flags: [
      { name: "before", kind: "string", value: "id", summary: "place it just before this ticket" },
      { name: "after", kind: "string", value: "id", summary: "place it just after this ticket" },
      { name: "top", kind: "boolean", summary: "place it first" },
      { name: "bottom", kind: "boolean", summary: "place it last" },
    ],
    check: async (line) => (await import("./tickets.ts")).checkTicketMove(line),
    run: async (call) => (await import("./tickets.ts")).ticketMove(call),
  },
  {
    name: "status list",
    summary: "list the statuses in order, with their categories and the starting status",
    needsProject: true,
    run: async (call) => (await import("./statuses.ts")).statusList(call),
  },
  {
    name: "status add",
    summary: "add a status at the end of the order",
    needsProject: true,
    args: [STATUS_ARG],
    flags: [
      {
        name: "category",
        kind: "string",
        value: "category",
        summary: "unstarted, started or complete",
        required: true,
      },
    ],
    run: async (call) => (await import("./statuses.ts")).statusAdd(call),
  },
  {
    name: "status rename",
    summary: "rename a status; its tickets keep it",
    needsProject: true,
    args: [STATUS_ARG, { name: "new name", summary: "its new name" }],
    run: async (call) => (await import("./statuses.ts")).statusRename(call),
  },
  {
    name: "status move",
    summary: "place a status before or after another",
    needsProject: true,
    args: [STATUS_ARG],
    flags: [
      {
        name: "before",
        kind: "string",
        value: "name",
        summary: "place it just before this status",
      },
      { name: "after", kind: "string", value: "name", summary: "place it just after this status" },
    ],
    check: async (line) => (await import("./statuses.ts")).checkStatusMove(line),
    run: async (call) => (await import("./statuses.ts")).statusMove(call),
  },
  {
    name: "status remove",
    summary: "remove a status, moving its tickets to Backlog or to --move-to",
    needsProject: true,
    args: [STATUS_ARG],
    flags: [
      {
        name: "move-to",
        kind: "string",
        value: "status",
        summary: "the status its tickets move to; Backlog by default",
      },
    ],
    run: async (call) => (await import("./statuses.ts")).statusRemove(call),
  },
  {
    name: "status default",
    summary: "make a status the one new tickets start in",
    needsProject: true,
    args: [STATUS_ARG],
    run: async (call) => (await import("./statuses.ts")).statusDefault(call),
  },
  {
    name: "tag list",
    summary: "list the tags with how many tickets have each",
    needsProject: true,
    run: async (call) => (await import("./tags.ts")).tagList(call),
  },
  {
    name: "tag rename",
    summary: "rename a tag on every ticket that has it",
    needsProject: true,
    args: [TAG_ARG, { name: "new name", summary: "its new name" }],
    run: async (call) => (await import("./tags.ts")).tagRename(call),
  },
  {
    name: "tag delete",
    summary: "take a tag off every ticket that has it",
    needsProject: true,
    args: [TAG_ARG],
    run: async (call) => (await import("./tags.ts")).tagDelete(call),
  },
  {
    name: "settings list",
    summary: "list the user settings and the project's, or those of one scope",
    flags: [SCOPE_FLAG],
    needsProject: async (call) => (await import("./settings.ts")).listNeedsProject(call),
    run: async (call) => (await import("./settings.ts")).settingsList(call),
  },
  {
    name: "settings get",
    summary: "print one setting",
    args: [{ name: "key", summary: "the setting, as settings list names it" }],
    flags: [SCOPE_FLAG],
    needsProject: async (call) => (await import("./settings.ts")).getNeedsProject(call),
    run: async (call) => (await import("./settings.ts")).settingsGet(call),
  },
  {
    name: "settings set",
    summary: "change one setting; an empty value puts it back to its default",
    args: [
      { name: "key", summary: "the setting, as settings list names it" },
      { name: "value", summary: "the new value; keyBindings takes a JSON object" },
    ],
    flags: [SCOPE_FLAG],
    needsProject: async (call) => (await import("./settings.ts")).setNeedsProject(call),
    run: async (call) => (await import("./settings.ts")).settingsSet(call),
  },
];
