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
];
