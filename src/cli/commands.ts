import type { ArgSpec, CommandSpec, FlagSpec } from "./registry.ts";

const DEPENDS_ON_FLAG: FlagSpec = {
  name: "depends-on",
  kind: "string",
  value: "ids",
  summary: "the ticket ids it depends on, as in 2,3",
};

const STATUS_ARG: ArgSpec = { name: "name", summary: "the status's name" };
const TAG_ARG: ArgSpec = { name: "name", summary: "the tag's name" };
const MILESTONE_ARG: ArgSpec = { name: "name", summary: "the milestone's name" };
const MILESTONE_ID: ArgSpec = { name: "id", summary: "the milestone's id" };
const MILESTONE_REF: ArgSpec = {
  name: "ref",
  summary: "the milestone's id, or its name in double quotes",
};
const MILESTONE_IF_MATCH: FlagSpec = {
  name: "if-match",
  kind: "string",
  value: "etag",
  summary: "write only if the milestone still has this etag; otherwise fail with conflict",
};

const PLAN_ARG: ArgSpec = { name: "name", summary: "the plan's name" };
const PLAN_ID: ArgSpec = { name: "id", summary: "the plan's id" };
const PLAN_REF: ArgSpec = { name: "ref", summary: "the plan's id, or its name in double quotes" };
const PLAN_IF_MATCH: FlagSpec = {
  name: "if-match",
  kind: "string",
  value: "etag",
  summary: "write only if the plan still has this etag; otherwise fail with conflict",
};
const PLAN_FLAGS: readonly FlagSpec[] = [
  {
    name: "lanes",
    kind: "string",
    value: "lanes",
    summary: "none, one lane; or assignee, a lane per assignee",
  },
  {
    name: "filter",
    kind: "string",
    value: "query",
    summary: 'the tickets it holds, as in milestone = "Beta"; "" holds every ticket',
  },
];

const PAGE_ID: ArgSpec = { name: "id", summary: "the page's id" };
const PAGE_REF: ArgSpec = {
  name: "ref",
  summary: 'the page\'s id, or its path in double quotes, as in "guides/Install"',
};
const FOLDER_ID: ArgSpec = { name: "id", summary: "the folder's id" };
const THREAD_ARG: ArgSpec = { name: "id", summary: "the thread's id" };

function includeArchived(what: string): FlagSpec {
  return { name: "include-archived", kind: "boolean", summary: `include archived ${what}` };
}

const AUTHOR_FLAG: FlagSpec = {
  name: "author",
  kind: "string",
  value: "name",
  summary: "who wrote the comment; defaults to user setting name",
};

const INBOX_FLAG: FlagSpec = {
  name: "inbox",
  kind: "boolean",
  summary: "flag the comment for the user in the Inbox",
};

const FOLDER_FLAG: FlagSpec = {
  name: "folder",
  kind: "string",
  value: "path",
  summary: 'the folder it goes to; "" is the top level',
};

const SCOPE_FLAG: FlagSpec = {
  name: "scope",
  kind: "string",
  value: "scope",
  summary: "user or project; needed for a key that both scopes have",
};

const AGENT_FLAG: FlagSpec = {
  name: "agent",
  kind: "strings",
  value: "agent",
  summary: "an agent, as skill list names it; repeat it for more",
};

function linesFlagSpec(what: string): FlagSpec {
  return {
    name: "lines",
    kind: "string",
    value: "range",
    summary: `show only these lines of the ${what}, numbered from 1: N-M, N- or N`,
  };
}

const OUTPUT_FLAG: FlagSpec = {
  name: "output",
  kind: "string",
  value: "path",
  summary: "write the exported markdown to this file instead of stdout",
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
        summary: "the project's name; the folder's own name by default",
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
      { name: "milestone", kind: "string", value: "milestone", summary: "a milestone name" },
      DEPENDS_ON_FLAG,
    ],
    check: async (line) => (await import("./tickets.ts")).checkTicketCreate(line),
    run: async (call) => (await import("./tickets.ts")).ticketCreate(call),
  },
  {
    name: "ticket show",
    summary: "show a ticket",
    needsProject: true,
    args: [{ name: "ref", summary: "the ticket's id, or its title in double quotes" }],
    flags: [linesFlagSpec("description")],
    check: async (line) => {
      (await import("./lines.ts")).linesFlag(line, "ticket show");
    },
    run: async (call) => (await import("./tickets.ts")).ticketShow(call),
  },
  {
    name: "ticket export",
    summary: "export a ticket as standard markdown with its metadata, description and comments",
    needsProject: true,
    args: [{ name: "ref", summary: "the ticket's id, or its title in double quotes" }],
    flags: [OUTPUT_FLAG],
    check: async (line) => (await import("./export.ts")).checkExportOutput(line, "ticket export"),
    run: async (call) => (await import("./export.ts")).ticketExport(call),
  },
  {
    name: "ticket open",
    summary:
      "in a terminal, open the TUI on the ticket over the startup page; else check that it exists",
    needsProject: true,
    args: [{ name: "ref", summary: "the ticket's id, or its title in double quotes" }],
    run: async (call) => (await import("./open.ts")).openCheck(call, "ticket"),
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
    name: "ticket comment list",
    summary: "list the comments on a ticket, oldest first",
    needsProject: true,
    args: [{ name: "ticket-id", summary: "the ticket's id" }],
    check: async (line) =>
      (await import("./comments.ts")).checkTicketCommentTicketId(line, "ticket comment list"),
    run: async (call) => (await import("./comments.ts")).ticketCommentList(call),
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
      (await import("./comments.ts")).checkTicketCommentTicketId(line, "ticket comment add"),
    run: async (call) => (await import("./comments.ts")).ticketCommentAdd(call),
  },
  {
    name: "ticket comment delete",
    summary: "delete a ticket comment",
    needsProject: true,
    args: [{ name: "comment-id", summary: "the comment's id" }],
    check: async (line) =>
      (await import("./comments.ts")).checkTicketCommentId(line, "ticket comment delete"),
    run: async (call) => (await import("./comments.ts")).ticketCommentDelete(call),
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
    name: "milestone list",
    summary: "list the milestones in order, with their dates and ticket counts",
    needsProject: true,
    run: async (call) => (await import("./milestones.ts")).milestoneList(call),
  },
  {
    name: "milestone show",
    summary: "show a milestone with its date and ticket counts",
    needsProject: true,
    args: [MILESTONE_REF],
    run: async (call) => (await import("./milestones.ts")).milestoneShow(call),
  },
  {
    name: "milestone open",
    summary:
      "in a terminal, open the TUI on the milestone over the startup page; else check that it exists",
    needsProject: true,
    args: [MILESTONE_REF],
    run: async (call) => (await import("./open.ts")).openCheck(call, "milestone"),
  },
  {
    name: "milestone create",
    summary: "create a milestone at the end of the order",
    needsProject: true,
    args: [MILESTONE_ARG],
    flags: [
      { name: "date", kind: "string", value: "YYYY-MM-DD", summary: "its date" },
      { name: "description", kind: "string", summary: "its description", body: true },
    ],
    run: async (call) => (await import("./milestones.ts")).milestoneCreate(call),
  },
  {
    name: "milestone rename",
    summary: "rename a milestone; its tickets keep it",
    needsProject: true,
    args: [MILESTONE_ID, { name: "new name", summary: "its new name" }],
    flags: [MILESTONE_IF_MATCH],
    check: async (line) =>
      (await import("./milestones.ts")).checkMilestoneId(line, "milestone rename"),
    run: async (call) => (await import("./milestones.ts")).milestoneRename(call),
  },
  {
    name: "milestone date",
    summary: "set a milestone's date, or clear it",
    needsProject: true,
    args: [MILESTONE_ID, { name: "date", summary: 'the new date as YYYY-MM-DD; "" clears it' }],
    flags: [MILESTONE_IF_MATCH],
    check: async (line) =>
      (await import("./milestones.ts")).checkMilestoneId(line, "milestone date"),
    run: async (call) => (await import("./milestones.ts")).milestoneDate(call),
  },
  {
    name: "milestone describe",
    summary: "set a milestone's description, or clear it",
    needsProject: true,
    args: [
      MILESTONE_ID,
      { name: "description", summary: 'the new description; "" clears it', body: true },
    ],
    flags: [MILESTONE_IF_MATCH],
    check: async (line) =>
      (await import("./milestones.ts")).checkMilestoneId(line, "milestone describe"),
    run: async (call) => (await import("./milestones.ts")).milestoneDescribe(call),
  },
  {
    name: "milestone move",
    summary: "place a milestone before or after another",
    needsProject: true,
    args: [MILESTONE_ID],
    flags: [
      {
        name: "before",
        kind: "string",
        value: "name",
        summary: "place it just before this milestone",
      },
      {
        name: "after",
        kind: "string",
        value: "name",
        summary: "place it just after this milestone",
      },
    ],
    check: async (line) => (await import("./milestones.ts")).checkMilestoneMove(line),
    run: async (call) => (await import("./milestones.ts")).milestoneMove(call),
  },
  {
    name: "milestone delete",
    summary: "delete a milestone; its tickets are left in none",
    needsProject: true,
    args: [MILESTONE_ID],
    check: async (line) =>
      (await import("./milestones.ts")).checkMilestoneId(line, "milestone delete"),
    run: async (call) => (await import("./milestones.ts")).milestoneDelete(call),
  },
  {
    name: "plan list",
    summary: "list the plans by name, with their ticket counts",
    needsProject: true,
    run: async (call) => (await import("./plans.ts")).planList(call),
  },
  {
    name: "plan show",
    summary: "show a plan with its layout: lanes, steps and a card per ticket",
    needsProject: true,
    args: [PLAN_REF],
    run: async (call) => (await import("./plans.ts")).planShow(call),
  },
  {
    name: "plan open",
    summary:
      "in a terminal, open the TUI on the plan over the startup page; else check that it exists",
    needsProject: true,
    args: [PLAN_REF],
    run: async (call) => (await import("./open.ts")).openCheck(call, "plan"),
  },
  {
    name: "plan create",
    summary: "create a plan; with no filter it holds every ticket",
    needsProject: true,
    args: [PLAN_ARG],
    flags: [
      { name: "description", kind: "string", summary: "its description", body: true },
      ...PLAN_FLAGS,
    ],
    check: async (line) => (await import("./plans.ts")).checkPlanCreate(line),
    run: async (call) => (await import("./plans.ts")).planCreate(call),
  },
  {
    name: "plan update",
    summary: "change the description, the lanes or the filter; the others stay",
    needsProject: true,
    args: [PLAN_ID],
    flags: [
      {
        name: "description",
        kind: "string",
        summary: 'the new description; "" clears it',
        body: true,
      },
      ...PLAN_FLAGS,
      PLAN_IF_MATCH,
    ],
    check: async (line) => (await import("./plans.ts")).checkPlanUpdate(line),
    run: async (call) => (await import("./plans.ts")).planUpdate(call),
  },
  {
    name: "plan rename",
    summary: "rename a plan",
    needsProject: true,
    args: [PLAN_ID, { name: "new name", summary: "its new name" }],
    flags: [PLAN_IF_MATCH],
    check: async (line) => (await import("./plans.ts")).checkPlanId(line, "plan rename"),
    run: async (call) => (await import("./plans.ts")).planRename(call),
  },
  {
    name: "plan delete",
    summary: "delete a plan; its tickets stay",
    needsProject: true,
    args: [PLAN_ID],
    check: async (line) => (await import("./plans.ts")).checkPlanId(line, "plan delete"),
    run: async (call) => (await import("./plans.ts")).planDelete(call),
  },
  {
    name: "plan trace",
    summary: "list what a ticket of the plan depends on and what it blocks",
    needsProject: true,
    args: [PLAN_REF, { name: "ticket id", summary: "the ticket's id" }],
    check: async (line) => (await import("./plans.ts")).checkPlanTrace(line),
    run: async (call) => (await import("./plans.ts")).planTrace(call),
  },
  {
    name: "page list",
    summary: "list the pages in tree order, without their bodies",
    needsProject: true,
    flags: [
      {
        name: "folder",
        kind: "string",
        value: "path",
        summary: "keep the pages in this folder and the folders below it",
      },
      includeArchived("pages"),
    ],
    run: async (call) => (await import("./pages.ts")).pageList(call),
  },
  {
    name: "page show",
    summary: "show a page with its body",
    needsProject: true,
    args: [PAGE_REF],
    flags: [linesFlagSpec("body")],
    check: async (line) => {
      (await import("./lines.ts")).linesFlag(line, "page show");
    },
    run: async (call) => (await import("./pages.ts")).pageShow(call),
  },
  {
    name: "page export",
    summary:
      "export a page as standard markdown, transforming custom blocks and evaluating live queries",
    needsProject: true,
    args: [PAGE_REF],
    flags: [OUTPUT_FLAG],
    check: async (line) => (await import("./export.ts")).checkExportOutput(line, "page export"),
    run: async (call) => (await import("./export.ts")).pageExport(call),
  },
  {
    name: "page open",
    summary:
      "in a terminal, open the TUI on the page over the startup page; else check that it exists",
    needsProject: true,
    args: [PAGE_REF],
    run: async (call) => (await import("./open.ts")).openCheck(call, "page"),
  },
  {
    name: "page create",
    summary: "create a page, empty unless --body gives its body",
    needsProject: true,
    args: [{ name: "name", summary: "the page's name, unique in the project" }],
    flags: [
      { ...FOLDER_FLAG, summary: 'the folder it goes in; "" or none is the top level' },
      { name: "body", kind: "string", summary: "the body", body: true },
    ],
    check: async (line) => (await import("./pages.ts")).checkNewPageName(line, "name"),
    run: async (call) => (await import("./pages.ts")).pageCreate(call),
  },
  {
    name: "page update",
    summary: "replace a page's whole body",
    needsProject: true,
    args: [PAGE_ID],
    flags: [
      {
        name: "body",
        kind: "string",
        summary: 'the new body; "" empties it',
        body: true,
        required: true,
      },
      {
        name: "if-match",
        kind: "string",
        value: "etag",
        summary: "write only if the page still has this etag; otherwise fail with conflict",
      },
    ],
    check: async (line) => (await import("./pages.ts")).checkPageId(line, "page update"),
    run: async (call) => (await import("./pages.ts")).pageUpdate(call),
  },
  {
    name: "page rename",
    summary: "rename a page; links to its old path are left as they are",
    needsProject: true,
    args: [PAGE_ID, { name: "new name", summary: "its new name" }],
    check: async (line) => {
      const pages = await import("./pages.ts");
      pages.checkPageId(line, "page rename");
      pages.checkNewPageName(line, "new name");
    },
    run: async (call) => (await import("./pages.ts")).pageRename(call),
  },
  {
    name: "page move",
    summary: "move a page to another folder; links to its old path are left as they are",
    needsProject: true,
    args: [PAGE_ID],
    flags: [{ ...FOLDER_FLAG, required: true }],
    check: async (line) => (await import("./pages.ts")).checkPageId(line, "page move"),
    run: async (call) => (await import("./pages.ts")).pageMove(call),
  },
  {
    name: "page archive",
    summary: "archive a page: it can then be read and deleted, and nothing else",
    needsProject: true,
    args: [PAGE_ID],
    check: async (line) => (await import("./pages.ts")).checkPageId(line, "page archive"),
    run: async (call) => (await import("./pages.ts")).pageArchive(call),
  },
  {
    name: "page unarchive",
    summary: "unarchive a page; one in an archived folder moves to the top level",
    needsProject: true,
    args: [PAGE_ID],
    check: async (line) => (await import("./pages.ts")).checkPageId(line, "page unarchive"),
    run: async (call) => (await import("./pages.ts")).pageUnarchive(call),
  },
  {
    name: "page delete",
    summary: "delete a page",
    needsProject: true,
    args: [PAGE_ID],
    check: async (line) => (await import("./pages.ts")).checkPageId(line, "page delete"),
    run: async (call) => (await import("./pages.ts")).pageDelete(call),
  },
  {
    name: "page check",
    summary: "check a page, a body on stdin, or every page of the project",
    needsProject: true,
    args: [
      {
        name: "ref",
        summary: "the page's id, or its path in double quotes; omit to check every page",
        optional: true,
      },
    ],
    flags: [
      {
        name: "body",
        kind: "string",
        summary: "a body to check without saving",
        body: true,
      },
      includeArchived("pages when checking every page"),
    ],
    check: async (line) => (await import("./page-check.ts")).checkPageCheck(line),
    run: async (call) => (await import("./page-check.ts")).pageCheck(call),
  },
  {
    name: "syntax",
    summary: "print the page markdown and block syntax reference",
    run: async () => (await import("./syntax.ts")).syntax(),
  },
  {
    name: "skill show",
    summary: "print how an agent uses hacopa: the core, or one topic",
    args: [{ name: "topic", summary: "plans, docs or admin; omit for the core", optional: true }],
    check: async (line) => (await import("./skill.ts")).checkSkillShow(line),
    run: async (call) => (await import("./skill.ts")).skillShow(call),
  },
  {
    name: "skill list",
    summary: "list the coding agents' skills folders, and where the hacopa skill is installed",
    run: async (call) => (await import("./skill.ts")).skillList(call),
  },
  {
    name: "skill install",
    summary: "install the hacopa skill for every coding agent found, or for those named",
    flags: [AGENT_FLAG],
    run: async (call) => (await import("./skill.ts")).skillInstall(call),
  },
  {
    name: "skill remove",
    summary: "remove the hacopa skill from every coding agent, or from those named",
    flags: [AGENT_FLAG],
    run: async (call) => (await import("./skill.ts")).skillRemove(call),
  },
  {
    name: "folder list",
    summary: "list the folders in tree order, with how many pages are directly in each",
    needsProject: true,
    flags: [includeArchived("folders and pages")],
    run: async (call) => (await import("./folders.ts")).folderList(call),
  },
  {
    name: "folder create",
    summary: "create a folder, and every folder of its path that does not exist yet",
    needsProject: true,
    args: [{ name: "path", summary: "the folder's path, as in guides/setup" }],
    check: async (line) => (await import("./folders.ts")).checkFolderCreate(line),
    run: async (call) => (await import("./folders.ts")).folderCreate(call),
  },
  {
    name: "folder rename",
    summary: "rename a folder; what it holds stays in it, and links to the old paths are left",
    needsProject: true,
    args: [FOLDER_ID, { name: "new name", summary: "its new name, without a path" }],
    check: async (line) => (await import("./folders.ts")).checkFolderRename(line),
    run: async (call) => (await import("./folders.ts")).folderRename(call),
  },
  {
    name: "folder move",
    summary: "move a folder, with everything in it, into another folder; links are not rewritten",
    needsProject: true,
    args: [FOLDER_ID],
    flags: [{ ...FOLDER_FLAG, required: true }],
    check: async (line) => (await import("./folders.ts")).checkFolderId(line, "folder move"),
    run: async (call) => (await import("./folders.ts")).folderMove(call),
  },
  {
    name: "folder archive",
    summary: "archive a folder with every folder and page below it",
    needsProject: true,
    args: [FOLDER_ID],
    check: async (line) => (await import("./folders.ts")).checkFolderId(line, "folder archive"),
    run: async (call) => (await import("./folders.ts")).folderArchive(call),
  },
  {
    name: "folder unarchive",
    summary: "unarchive a folder with every folder and page below it",
    needsProject: true,
    args: [FOLDER_ID],
    check: async (line) => (await import("./folders.ts")).checkFolderId(line, "folder unarchive"),
    run: async (call) => (await import("./folders.ts")).folderUnarchive(call),
  },
  {
    name: "folder delete",
    summary: "delete a folder, the folders below it and every page in them",
    needsProject: true,
    args: [FOLDER_ID],
    check: async (line) => (await import("./folders.ts")).checkFolderId(line, "folder delete"),
    run: async (call) => (await import("./folders.ts")).folderDelete(call),
  },
  {
    name: "comment list",
    summary: "list page comment threads, open by default",
    needsProject: true,
    flags: [
      { name: "page", kind: "string", value: "path", summary: "keep threads on this page" },
      {
        name: "status",
        kind: "string",
        value: "status",
        summary: "open, resolved or all; open by default",
      },
      includeArchived("pages' threads"),
    ],
    run: async (call) => (await import("./comments.ts")).commentList(call),
  },
  {
    name: "comment show",
    summary: "show a page comment thread and its replies",
    needsProject: true,
    args: [THREAD_ARG],
    check: async (line) => (await import("./comments.ts")).checkThreadId(line, "comment show"),
    run: async (call) => (await import("./comments.ts")).commentShow(call),
  },
  {
    name: "comment create",
    summary: "start a quote-anchored comment thread on a page",
    needsProject: true,
    args: [{ name: "page", summary: "the page's path, as in guides/Install" }],
    flags: [
      {
        name: "quote",
        kind: "string",
        value: "text",
        summary: "the drawn text to anchor to",
        required: true,
      },
      {
        name: "occurrence",
        kind: "string",
        value: "n",
        summary: "which occurrence of the quote to pick, 1-based",
      },
      { name: "body", kind: "string", summary: "the comment body", body: true, required: true },
      AUTHOR_FLAG,
      INBOX_FLAG,
    ],
    check: async (line) => (await import("./comments.ts")).checkCommentCreate(line),
    run: async (call) => (await import("./comments.ts")).commentCreate(call),
  },
  {
    name: "comment reply",
    summary: "add a reply to a page comment thread",
    needsProject: true,
    args: [THREAD_ARG],
    flags: [
      { name: "body", kind: "string", summary: "the reply body", body: true, required: true },
      AUTHOR_FLAG,
      INBOX_FLAG,
    ],
    check: async (line) => (await import("./comments.ts")).checkThreadId(line, "comment reply"),
    run: async (call) => (await import("./comments.ts")).commentReply(call),
  },
  {
    name: "comment resolve",
    summary: "mark a page comment thread resolved",
    needsProject: true,
    args: [THREAD_ARG],
    check: async (line) => (await import("./comments.ts")).checkThreadId(line, "comment resolve"),
    run: async (call) => (await import("./comments.ts")).commentResolve(call),
  },
  {
    name: "comment reopen",
    summary: "reopen a resolved page comment thread",
    needsProject: true,
    args: [THREAD_ARG],
    check: async (line) => (await import("./comments.ts")).checkThreadId(line, "comment reopen"),
    run: async (call) => (await import("./comments.ts")).commentReopen(call),
  },
  {
    name: "comment delete",
    summary: "delete a page comment thread and its replies",
    needsProject: true,
    args: [THREAD_ARG],
    check: async (line) => (await import("./comments.ts")).checkThreadId(line, "comment delete"),
    run: async (call) => (await import("./comments.ts")).commentDelete(call),
  },
  {
    name: "inbox list",
    summary: "list the comments flagged for the user, newest first, unread by default",
    needsProject: true,
    flags: [
      {
        name: "status",
        kind: "string",
        value: "status",
        summary: "unread, read or all; unread by default",
      },
    ],
    run: async (call) => (await import("./inbox.ts")).inboxList(call),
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
  {
    name: "search",
    summary: "find the lines of tickets, pages and comments that hold any word of the query",
    needsProject: true,
    args: [
      {
        name: "query",
        summary: "the words; an item holding any of them matches, ignoring case",
        rest: true,
      },
    ],
    flags: [
      {
        name: "in",
        kind: "string",
        value: "kind",
        summary: "only tickets, pages or comments",
      },
      {
        name: "folder",
        kind: "string",
        value: "path",
        summary: "only the pages in this folder and the folders below it, with their comments",
      },
      {
        name: "status",
        kind: "string",
        value: "name",
        summary: "only the tickets in this status, with their comments",
      },
      includeArchived("pages and folders, and their comments"),
      {
        name: "per-item",
        kind: "string",
        value: "n",
        summary: "hits shown per item; 3 by default",
      },
      { name: "limit", kind: "string", value: "n", summary: "hits shown in all; 20 by default" },
      { name: "offset", kind: "string", value: "n", summary: "hits to skip, to read on" },
      {
        name: "paragraph",
        kind: "boolean",
        summary: "show the paragraph around each hit instead of its line",
      },
    ],
    check: async (line) => {
      (await import("./search.ts")).searchOptions(line);
    },
    run: async (call) => (await import("./search.ts")).search(call),
  },
];
