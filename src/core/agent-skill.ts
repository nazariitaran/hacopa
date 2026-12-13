import { HacopaError } from "./errors.ts";

/** A skills folder in the home folder that coding agents load the hacopa skill from. */
export interface AgentTarget {
  readonly id: string;
  /** The agents that read the folder, as the user knows them. */
  readonly label: string;
  /** The skills folder, as path parts under the home folder. */
  readonly skills: readonly string[];
  /** Folders under the home folder, any of which shows that one of the agents is set up. */
  readonly signs: readonly (readonly string[])[];
}

/**
 * Each agent's own folder, from its vendor's documentation. Several agents also read
 * `~/.agents/skills`, so the `agents` target reaches them all; one agent that reads two of these
 * folders loads one copy, as its documentation says.
 */
export const AGENT_TARGETS: readonly AgentTarget[] = [
  { id: "claude", label: "Claude Code", skills: [".claude", "skills"], signs: [[".claude"]] },
  {
    id: "agents",
    label: "Codex and others",
    skills: [".agents", "skills"],
    signs: [[".agents"], [".codex"]],
  },
  { id: "cursor", label: "Cursor", skills: [".cursor", "skills"], signs: [[".cursor"]] },
  {
    id: "gemini",
    label: "Gemini, Antigravity",
    skills: [".gemini", "skills"],
    signs: [[".gemini"]],
  },
  { id: "copilot", label: "GitHub Copilot", skills: [".copilot", "skills"], signs: [[".copilot"]] },
  {
    id: "opencode",
    label: "OpenCode",
    skills: [".config", "opencode", "skills"],
    signs: [[".config", "opencode"]],
  },
  { id: "pi", label: "Pi", skills: [".pi", "agent", "skills"], signs: [[".pi"]] },
  {
    id: "devin",
    label: "Devin (Windsurf)",
    skills: [".config", "devin", "skills"],
    signs: [
      [".config", "devin"],
      [".codeium", "windsurf"],
    ],
  },
  { id: "kiro", label: "Kiro", skills: [".kiro", "skills"], signs: [[".kiro"]] },
];

export const AGENT_IDS: readonly string[] = AGENT_TARGETS.map((target) => target.id);

/** The skill's folder name in a skills folder. */
export const SKILL_NAME = "hacopa";

/** What `hacopa skill show` prints besides the core. */
export const SKILL_TOPICS = ["plans", "docs", "admin"] as const;
export type SkillTopic = (typeof SKILL_TOPICS)[number];

export function isSkillTopic(value: string): value is SkillTopic {
  return (SKILL_TOPICS as readonly string[]).includes(value);
}

/** The line every installed stub holds, so hacopa removes or rewrites only a skill it wrote. */
export const STUB_MARK = "<!-- Installed by hacopa.";

export function isHacopaStub(text: string): boolean {
  return text.includes(STUB_MARK);
}

export function agentTarget(id: string): AgentTarget | undefined {
  return AGENT_TARGETS.find((target) => target.id === id);
}

function unknownAgent(id: string): HacopaError {
  return new HacopaError("validation", `"${id}" is not an agent hacopa installs its skill for`, {
    rule: "unknown-agent",
    agents: [...AGENT_IDS],
  });
}

/** The targets the ids name, in the order of `AGENT_TARGETS`; an unknown id is refused. */
export function agentTargetsOf(ids: readonly string[]): AgentTarget[] {
  for (const id of ids) {
    if (agentTarget(id) === undefined) throw unknownAgent(id);
  }
  return AGENT_TARGETS.filter((target) => ids.includes(target.id));
}

/**
 * The stored value of `agentSkills`: the ids of the targets the skill is installed in, each once. A
 * stored id no target has is kept, so a file written by another version still reads; a new value
 * names known targets only.
 */
export function checkAgentSkills(value: unknown, known: boolean): string[] {
  const rule = "agent-skills";
  if (!Array.isArray(value) || !value.every((id) => typeof id === "string" && id !== "")) {
    throw new HacopaError("validation", "agentSkills is a list of agent ids", { rule });
  }
  const ids = value as string[];
  if (new Set(ids).size !== ids.length) {
    throw new HacopaError("validation", "agentSkills names each agent once", { rule });
  }
  if (known) agentTargetsOf(ids);
  return [...ids];
}
