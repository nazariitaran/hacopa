import type { CommandSpec, FlagSpec } from "../registry.ts";

const SCOPE_FLAG: FlagSpec = {
  name: "scope",
  kind: "string",
  value: "scope",
  summary: "user or project; needed for a key that both scopes have",
};

export const SETTINGS_COMMANDS: readonly CommandSpec[] = [
  {
    name: "settings list",
    summary: "list the user settings and the project's, or those of one scope",
    flags: [SCOPE_FLAG],
    needsProject: async (call) => (await import("../handlers/settings.ts")).listNeedsProject(call),
    run: async (call) => (await import("../handlers/settings.ts")).settingsList(call),
  },
  {
    name: "settings get",
    summary: "print one setting",
    args: [{ name: "key", summary: "the setting, as settings list names it" }],
    flags: [SCOPE_FLAG],
    needsProject: async (call) => (await import("../handlers/settings.ts")).keyNeedsProject(call),
    run: async (call) => (await import("../handlers/settings.ts")).settingsGet(call),
  },
  {
    name: "settings set",
    summary: "change one setting; an empty value puts it back to its default",
    args: [
      { name: "key", summary: "the setting, as settings list names it" },
      { name: "value", summary: "the new value; keyBindings takes a JSON object" },
    ],
    flags: [SCOPE_FLAG],
    needsProject: async (call) => (await import("../handlers/settings.ts")).keyNeedsProject(call),
    run: async (call) => (await import("../handlers/settings.ts")).settingsSet(call),
  },
];
