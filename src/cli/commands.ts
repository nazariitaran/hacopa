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
];
