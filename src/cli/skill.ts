import { isSkillTopic, SKILL_TOPICS, type SkillTopic } from "../core/agent-skill.ts";
import ADMIN from "../core/skill/admin.md" with { type: "text" };
import CORE from "../core/skill/core.md" with { type: "text" };
import DOCS from "../core/skill/docs.md" with { type: "text" };
import PLANS from "../core/skill/plans.md" with { type: "text" };
import {
  type AgentSkillTarget,
  agentSkillTargets,
  installAgentSkills,
  refreshAgentSkills,
  removeAgentSkills,
} from "../service/agent-skills.ts";
import { shortPath } from "../service/user-settings.ts";
import { usageError } from "./args.ts";
import type { Call, CallLine, CommandOutput } from "./registry.ts";

const TOPICS: { readonly [K in SkillTopic]: string } = { plans: PLANS, docs: DOCS, admin: ADMIN };

function topicOf(call: CallLine): SkillTopic | undefined {
  const topic = call.optionalArg("topic");
  if (topic === undefined || isSkillTopic(topic)) return topic;
  throw usageError(`the topics are ${SKILL_TOPICS.join(", ")}`, ["skill", "show"], {
    argument: "topic",
    topics: [...SKILL_TOPICS],
  });
}

export function checkSkillShow(call: CallLine): void {
  topicOf(call);
}

/** Prints the core or a topic, and brings the installed stubs up to this version's. */
export function skillShow(call: Call): CommandOutput {
  const topic = topicOf(call);
  try {
    refreshAgentSkills(call.env);
  } catch (error) {
    call.log.logError("skill.refresh", error);
  }
  const text = topic === undefined ? CORE : TOPICS[topic];
  return { value: { topic: topic ?? "core", text }, text };
}

function listText(targets: readonly AgentSkillTarget[]): string {
  const rows = targets.map((target) => [
    target.installed ? "installed" : target.found ? "found" : "-",
    target.agent,
    target.name,
    shortPath(target.path),
  ]);
  const widths = [0, 1, 2].map((column) =>
    Math.max(...rows.map((row) => row[column]?.length ?? 0)),
  );
  return rows
    .map((row) =>
      row
        .map((cell, i) => (i < widths.length ? cell.padEnd(widths[i] ?? 0) : cell))
        .join("  ")
        .trimEnd(),
    )
    .join("\n");
}

function output(targets: readonly AgentSkillTarget[]): CommandOutput {
  return { value: [...targets], text: listText(targets) };
}

function agents(call: CallLine): readonly string[] | undefined {
  const named = call.strings("agent");
  return named.length === 0 ? undefined : named;
}

export function skillList(call: Call): CommandOutput {
  return output(agentSkillTargets(call.env));
}

export function skillInstall(call: Call): CommandOutput {
  return output(installAgentSkills(call.env, agents(call)));
}

export function skillRemove(call: Call): CommandOutput {
  return output(removeAgentSkills(call.env, agents(call)));
}
