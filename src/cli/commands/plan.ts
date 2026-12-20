import type { ArgSpec, CommandSpec, FlagSpec } from "../registry.ts";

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

export const PLAN_COMMANDS: readonly CommandSpec[] = [
  {
    name: "plan list",
    summary: "list the plans by name, with their ticket counts",
    needsProject: true,
    run: async (call) => (await import("../handlers/plans.ts")).planList(call),
  },
  {
    name: "plan open",
    summary:
      "in a terminal, open the TUI on the plan over the startup page; else check that it exists",
    needsProject: true,
    args: [PLAN_REF],
    run: async (call) => (await import("../handlers/open.ts")).openCheck(call, "plan"),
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
    check: async (line) => (await import("../handlers/plans.ts")).checkPlanCreate(line),
    run: async (call) => (await import("../handlers/plans.ts")).planCreate(call),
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
    check: async (line) => (await import("../handlers/plans.ts")).checkPlanUpdate(line),
    run: async (call) => (await import("../handlers/plans.ts")).planUpdate(call),
  },
  {
    name: "plan rename",
    summary: "rename a plan",
    needsProject: true,
    args: [PLAN_ID, { name: "new name", summary: "its new name" }],
    flags: [PLAN_IF_MATCH],
    check: async (line) => (await import("../handlers/plans.ts")).checkPlanId(line),
    run: async (call) => (await import("../handlers/plans.ts")).planRename(call),
  },
  {
    name: "plan delete",
    summary: "delete a plan; its tickets stay",
    needsProject: true,
    args: [PLAN_ID],
    check: async (line) => (await import("../handlers/plans.ts")).checkPlanId(line),
    run: async (call) => (await import("../handlers/plans.ts")).planDelete(call),
  },
  {
    name: "plan trace",
    summary: "list what a ticket of the plan depends on and what it blocks",
    needsProject: true,
    args: [PLAN_REF, { name: "ticket id", summary: "the ticket's id" }],
    check: async (line) => (await import("../handlers/plans.ts")).checkPlanTrace(line),
    run: async (call) => (await import("../handlers/plans.ts")).planTrace(call),
  },
];
