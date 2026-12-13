import { AGENT_TARGETS, type AgentTarget, agentTargetsOf } from "../core/agent-skill.ts";
import { HacopaError } from "../core/errors.ts";
import STUB from "../core/skill/SKILL.md" with { type: "text" };
import {
  agentFound,
  removeStub,
  skillFolder,
  skillFolderState,
  writeStub,
} from "../store/agent-skill-files.ts";
import { readUserSettings } from "../store/settings-file.ts";
import { setUserSetting } from "./user-settings.ts";

type Env = Readonly<Record<string, string | undefined>>;

/** One target as the CLI and the settings show it. */
export interface AgentSkillTarget {
  readonly agent: string;
  readonly name: string;
  /** The folder the skill goes in. */
  readonly path: string;
  /** One of its agents is set up for this user. */
  readonly found: boolean;
  /** `agentSkills` names it. */
  readonly installed: boolean;
}

function installedIds(env: Env): readonly string[] {
  return readUserSettings(env).agentSkills ?? [];
}

function targetOf(env: Env, target: AgentTarget, installed: readonly string[]): AgentSkillTarget {
  return {
    agent: target.id,
    name: target.label,
    path: skillFolder(env, target),
    found: agentFound(env, target),
    installed: installed.includes(target.id),
  };
}

/** Every target, in the order the settings list them. */
export function agentSkillTargets(env: Env): AgentSkillTarget[] {
  const installed = installedIds(env);
  return AGENT_TARGETS.map((target) => targetOf(env, target, installed));
}

/** Whether the user has answered whether to install the skill: `agentSkills` is set. */
export function agentSkillsAsked(env: Env): boolean {
  return readUserSettings(env).agentSkills !== undefined;
}

/**
 * Installs the stub in the targets `ids` names and removes it from the others, then stores `ids` as
 * `agentSkills`; an empty list stores the answer no. A target installed before is written again
 * only when `write` names it, so a stub removed by hand stays removed. A folder that refuses the
 * change stops it: the setting then names what was done, and the refusal is thrown.
 */
export function setAgentSkills(
  env: Env,
  ids: readonly string[],
  write: readonly string[] = ids,
): AgentSkillTarget[] {
  const wanted = agentTargetsOf(ids);
  const stored = readUserSettings(env).agentSkills;
  const before = (stored ?? []).filter(known);
  const kept = new Set(before);
  let failure: HacopaError | undefined;
  for (const target of AGENT_TARGETS) {
    const want = wanted.includes(target);
    try {
      if (want && (!kept.has(target.id) || write.includes(target.id))) {
        writeStub(skillFolder(env, target), STUB);
      } else if (!want && kept.has(target.id)) {
        removeStub(skillFolder(env, target));
      }
      if (want) kept.add(target.id);
      else kept.delete(target.id);
    } catch (error) {
      if (!(error instanceof HacopaError)) throw error;
      failure = error;
      break;
    }
  }
  const after = AGENT_TARGETS.filter((target) => kept.has(target.id)).map((target) => target.id);
  // A refused change that did nothing is no answer: an unset setting stays unset.
  if (failure === undefined || after.join() !== before.join()) {
    setUserSetting(env, "agentSkills", after);
  }
  if (failure !== undefined) throw failure;
  return agentSkillTargets(env);
}

/** Adds the targets to those the skill is installed in: those named, else every one found. */
export function installAgentSkills(
  env: Env,
  ids: readonly string[] | undefined,
): AgentSkillTarget[] {
  const chosen =
    ids ?? AGENT_TARGETS.filter((target) => agentFound(env, target)).map((target) => target.id);
  agentTargetsOf(chosen);
  if (chosen.length === 0) {
    throw new HacopaError("validation", "no coding agent was found; name one with --agent", {
      rule: "no-agent-found",
      agents: AGENT_TARGETS.map((target) => target.id),
    });
  }
  const installed = installedIds(env);
  return setAgentSkills(env, [...new Set([...installed, ...chosen])].filter(known), chosen);
}

/** Takes the skill out of the targets named, else out of every one it is in. */
export function removeAgentSkills(
  env: Env,
  ids: readonly string[] | undefined,
): AgentSkillTarget[] {
  if (ids !== undefined) agentTargetsOf(ids);
  const installed = installedIds(env).filter(known);
  const left = ids === undefined ? [] : installed.filter((id) => !ids.includes(id));
  return setAgentSkills(env, left, []);
}

function known(id: string): boolean {
  return AGENT_TARGETS.some((target) => target.id === id);
}

/**
 * Rewrites the installed stubs that differ from this version's, so a release that changes the
 * stub reaches the agents. A stub removed by hand stays removed. A folder that refuses keeps the
 * others from none; the first refusal is thrown at the end.
 */
export function refreshAgentSkills(env: Env): void {
  let failure: unknown;
  for (const target of agentTargetsOf(installedIds(env).filter(known))) {
    const folder = skillFolder(env, target);
    try {
      const state = skillFolderState(folder);
      if (state.kind === "stub" && state.text !== STUB) writeStub(folder, STUB);
    } catch (error) {
      failure ??= error;
    }
  }
  if (failure !== undefined) throw failure;
}
