import type { CommandSpec, FlagSpec } from "./registry.ts";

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
