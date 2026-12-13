import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  statSync,
  unlinkSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type AgentTarget, isHacopaStub, SKILL_NAME } from "../core/agent-skill.ts";
import { HacopaError } from "../core/errors.ts";
import { writeFileAtomically } from "./atomic-file.ts";

type Env = Readonly<Record<string, string | undefined>>;

/**
 * The home folder the agents' folders are under: `HOME`, as the agents read it, else the system's.
 * An environment given without `HOME` falls back to the process's, which tests set to a folder of
 * their own, so no test reaches the real agents' folders.
 */
export function agentHome(env: Env): string {
  for (const home of [env.HOME, process.env.HOME]) {
    if (home !== undefined && home !== "") return home;
  }
  return homedir();
}

/** The folder the skill is installed in for the target. */
export function skillFolder(env: Env, target: AgentTarget): string {
  return join(agentHome(env), ...target.skills, SKILL_NAME);
}

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Whether one of the target's agents is set up for this user. */
export function agentFound(env: Env, target: AgentTarget): boolean {
  const home = agentHome(env);
  return target.signs.some((parts) => isFolder(join(home, ...parts)));
}

/**
 * What the skill folder holds: nothing, a stub hacopa wrote (with its text), or something else, such
 * as a link or a skill of the user's own, which hacopa never changes.
 */
export type SkillFolderState =
  | { readonly kind: "none" }
  | { readonly kind: "stub"; readonly text: string }
  | { readonly kind: "other" };

export function skillFolderState(folder: string): SkillFolderState {
  let stats: ReturnType<typeof lstatSync>;
  try {
    stats = lstatSync(folder);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { kind: "none" };
    throw error;
  }
  if (!stats.isDirectory()) return { kind: "other" };
  // An empty folder, as one whose stub was removed by hand, holds nothing to keep.
  if (readdirSync(folder).length === 0) return { kind: "none" };
  const file = join(folder, "SKILL.md");
  let text: string;
  try {
    // A link or anything but a plain file is the user's, whatever it holds.
    if (!lstatSync(file).isFile()) return { kind: "other" };
    text = readFileSync(file, "utf8");
  } catch {
    return { kind: "other" };
  }
  return isHacopaStub(text) ? { kind: "stub", text } : { kind: "other" };
}

function notWritten(folder: string, why: string): HacopaError {
  return new HacopaError("validation", `the skill was not changed in ${folder}: ${why}`, {
    rule: "skill-folder",
    path: folder,
  });
}

function stateOf(folder: string): SkillFolderState {
  try {
    return skillFolderState(folder);
  } catch {
    throw notWritten(folder, "it cannot be read");
  }
}

/** Writes the stub into the folder, creating it; refuses a folder hacopa did not write. */
export function writeStub(folder: string, stub: string): void {
  const state = stateOf(folder);
  if (state.kind === "other") throw notWritten(folder, "it holds a skill hacopa did not install");
  try {
    mkdirSync(folder, { recursive: true });
    writeFileAtomically(join(folder, "SKILL.md"), stub);
  } catch {
    // An empty folder left behind would read as a skill of the user's next time.
    if (state.kind === "none") removeEmpty(folder);
    throw notWritten(folder, "it cannot be written");
  }
}

/** Removes a stub hacopa wrote, and its folder once empty; anything else is left as it is. */
export function removeStub(folder: string): void {
  if (stateOf(folder).kind !== "stub") return;
  try {
    unlinkSync(join(folder, "SKILL.md"));
  } catch {
    throw notWritten(folder, "it cannot be removed");
  }
  // A file the user put beside the stub keeps the folder.
  removeEmpty(folder);
}

function removeEmpty(folder: string): void {
  try {
    rmdirSync(folder);
  } catch {}
}
