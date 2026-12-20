import type { ArgSpec, CommandSpec } from "../registry.ts";

const TAG_ARG: ArgSpec = { name: "name", summary: "the tag's name" };

export const TAG_COMMANDS: readonly CommandSpec[] = [
  {
    name: "tag list",
    summary: "list the tags with how many tickets have each",
    needsProject: true,
    run: async (call) => (await import("../handlers/tags.ts")).tagList(call),
  },
  {
    name: "tag rename",
    summary: "rename a tag on every ticket that has it",
    needsProject: true,
    args: [TAG_ARG, { name: "new name", summary: "its new name" }],
    run: async (call) => (await import("../handlers/tags.ts")).tagRename(call),
  },
  {
    name: "tag delete",
    summary: "take a tag off every ticket that has it",
    needsProject: true,
    args: [TAG_ARG],
    run: async (call) => (await import("../handlers/tags.ts")).tagDelete(call),
  },
];
