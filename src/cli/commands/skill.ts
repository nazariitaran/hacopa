import type { CommandSpec, FlagSpec } from "../registry.ts";

const AGENT_FLAG: FlagSpec = {
  name: "agent",
  kind: "strings",
  value: "agent",
  summary: "an agent, as skill list names it; repeat it for more",
};

export const SKILL_COMMANDS: readonly CommandSpec[] = [
  {
    name: "skill show",
    summary: "print how an agent uses hacopa: the core, or one topic",
    args: [{ name: "topic", summary: "plans, docs or admin; omit for the core", optional: true }],
    check: async (line) => (await import("../handlers/skill.ts")).checkSkillShow(line),
    run: async (call) => (await import("../handlers/skill.ts")).skillShow(call),
  },
  {
    name: "skill list",
    summary: "list the coding agents' skills folders, and where the hacopa skill is installed",
    run: async (call) => (await import("../handlers/skill.ts")).skillList(call),
  },
  {
    name: "skill install",
    summary: "install the hacopa skill for every coding agent found, or for those named",
    flags: [AGENT_FLAG],
    run: async (call) => (await import("../handlers/skill.ts")).skillInstall(call),
  },
  {
    name: "skill remove",
    summary: "remove the hacopa skill from every coding agent, or from those named",
    flags: [AGENT_FLAG],
    run: async (call) => (await import("../handlers/skill.ts")).skillRemove(call),
  },
];
