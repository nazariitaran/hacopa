import type { ArgSpec, CommandSpec } from "../registry.ts";

const STATUS_ARG: ArgSpec = { name: "name", summary: "the status's name" };

export const STATUS_COMMANDS: readonly CommandSpec[] = [
  {
    name: "status list",
    summary: "list the statuses in order, with their categories and the starting status",
    needsProject: true,
    run: async (call) => (await import("../handlers/statuses.ts")).statusList(call),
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
    run: async (call) => (await import("../handlers/statuses.ts")).statusAdd(call),
  },
  {
    name: "status rename",
    summary: "rename a status; its tickets keep it",
    needsProject: true,
    args: [STATUS_ARG, { name: "new name", summary: "its new name" }],
    run: async (call) => (await import("../handlers/statuses.ts")).statusRename(call),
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
    check: async (line) => (await import("../handlers/statuses.ts")).checkStatusMove(line),
    run: async (call) => (await import("../handlers/statuses.ts")).statusMove(call),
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
    run: async (call) => (await import("../handlers/statuses.ts")).statusRemove(call),
  },
  {
    name: "status default",
    summary: "make a status the one new tickets start in",
    needsProject: true,
    args: [STATUS_ARG],
    run: async (call) => (await import("../handlers/statuses.ts")).statusDefault(call),
  },
];
