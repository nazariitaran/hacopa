import type { ArgSpec, CommandSpec, FlagSpec } from "../registry.ts";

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

export const MILESTONE_COMMANDS: readonly CommandSpec[] = [
  {
    name: "milestone list",
    summary: "list the milestones in order, with their dates and ticket counts",
    needsProject: true,
    run: async (call) => (await import("../handlers/milestones.ts")).milestoneList(call),
  },
  {
    name: "milestone show",
    summary: "show a milestone with its date and ticket counts",
    needsProject: true,
    args: [MILESTONE_REF],
    run: async (call) => (await import("../handlers/milestones.ts")).milestoneShow(call),
  },
  {
    name: "milestone open",
    summary:
      "in a terminal, open the TUI on the milestone over the startup page; else check that it exists",
    needsProject: true,
    args: [MILESTONE_REF],
    run: async (call) => (await import("../handlers/open.ts")).openCheck(call, "milestone"),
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
    run: async (call) => (await import("../handlers/milestones.ts")).milestoneCreate(call),
  },
  {
    name: "milestone rename",
    summary: "rename a milestone; its tickets keep it",
    needsProject: true,
    args: [MILESTONE_ID, { name: "new name", summary: "its new name" }],
    flags: [MILESTONE_IF_MATCH],
    check: async (line) => (await import("../handlers/milestones.ts")).checkMilestoneId(line),
    run: async (call) => (await import("../handlers/milestones.ts")).milestoneRename(call),
  },
  {
    name: "milestone date",
    summary: "set a milestone's date, or clear it",
    needsProject: true,
    args: [MILESTONE_ID, { name: "date", summary: 'the new date as YYYY-MM-DD; "" clears it' }],
    flags: [MILESTONE_IF_MATCH],
    check: async (line) => (await import("../handlers/milestones.ts")).checkMilestoneId(line),
    run: async (call) => (await import("../handlers/milestones.ts")).milestoneDate(call),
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
    check: async (line) => (await import("../handlers/milestones.ts")).checkMilestoneId(line),
    run: async (call) => (await import("../handlers/milestones.ts")).milestoneDescribe(call),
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
    check: async (line) => (await import("../handlers/milestones.ts")).checkMilestoneMove(line),
    run: async (call) => (await import("../handlers/milestones.ts")).milestoneMove(call),
  },
  {
    name: "milestone delete",
    summary: "delete a milestone; its tickets are left in none",
    needsProject: true,
    args: [MILESTONE_ID],
    check: async (line) => (await import("../handlers/milestones.ts")).checkMilestoneId(line),
    run: async (call) => (await import("../handlers/milestones.ts")).milestoneDelete(call),
  },
];
