import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { AGENT_IDS, SKILL_TOPICS } from "../../src/core/agent-skill.ts";
import { freshHome, workFolder } from "../workspace.ts";
import { ALL_COMMANDS, run as runWith } from "./harness.ts";

const SKILL = join(import.meta.dir, "../../src/core/skill");
const STUB = readFileSync(join(SKILL, "SKILL.md"), "utf8");

interface Place {
  readonly home: string;
  /** The user's home folder, where the agents' folders are. */
  readonly user: string;
}

function place(...agentFolders: string[]): Place {
  const user = workFolder("user");
  for (const folder of agentFolders) mkdirSync(join(user, folder), { recursive: true });
  return { home: freshHome(), user };
}

async function call(at: Place, ...argv: string[]) {
  const result = await runWith([...argv, "--json"], {
    home: at.home,
    env: { HOME: at.user },
    commands: ALL_COMMANDS,
  });
  return {
    exitCode: result.exitCode,
    ...(result.stdout === "" ? {} : { stdout: JSON.parse(result.stdout) }),
    ...(result.stderr === "" ? {} : { stderr: JSON.parse(result.stderr).error }),
  };
}

async function text(at: Place, ...argv: string[]): Promise<string> {
  const result = await runWith(argv, {
    home: at.home,
    env: { HOME: at.user },
    commands: ALL_COMMANDS,
  });
  expect(result.stderr).toBe("");
  return result.stdout;
}

function stubAt(at: Place, ...skills: string[]): string | undefined {
  const path = join(at.user, ...skills, "hacopa", "SKILL.md");
  return existsSync(path) ? readFileSync(path, "utf8") : undefined;
}

function installedOf(stdout: { agent: string; installed: boolean }[]): string[] {
  return stdout.filter((target) => target.installed).map((target) => target.agent);
}

function agentSkills(at: Place): unknown {
  const path = join(at.home, "settings.json");
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")).agentSkills : undefined;
}

describe("skill show", () => {
  test("prints the core, or a topic, as the files hold them, with no project", async () => {
    const at = place();
    const core = readFileSync(join(SKILL, "core.md"), "utf8");
    expect(await call(at, "skill", "show")).toEqual({
      exitCode: 0,
      stdout: { topic: "core", text: core },
    });
    for (const topic of SKILL_TOPICS) {
      const shown = readFileSync(join(SKILL, `${topic}.md`), "utf8");
      expect((await call(at, "skill", "show", topic)).stdout).toEqual({ topic, text: shown });
    }
    expect(await text(at, "skill", "show")).toBe(`${core.trimEnd()}\n`);
  });

  test("an unknown topic is usage, naming the topics", async () => {
    const result = await call(place(), "skill", "show", "nope");
    expect([result.exitCode, result.stderr.code, result.stderr.details]).toEqual([
      2,
      "usage",
      { argument: "topic", topics: [...SKILL_TOPICS] },
    ]);
  });

  test("rewrites an installed stub that differs, and leaves one removed by hand removed", async () => {
    const at = place(".claude", ".codex");
    await call(at, "skill", "install");
    const old = join(at.user, ".claude", "skills", "hacopa", "SKILL.md");
    writeFileSync(old, STUB.replace("# hacopa", "# hacopa, an older stub"));
    unlinkSync(join(at.user, ".agents", "skills", "hacopa", "SKILL.md"));
    expect((await call(at, "skill", "show")).exitCode).toBe(0);
    expect(stubAt(at, ".claude", "skills")).toBe(STUB);
    expect(stubAt(at, ".agents", "skills")).toBeUndefined();
  });

  test("a stub that cannot be rewritten keeps none of the others from it", async () => {
    const at = place(".claude", ".codex");
    await call(at, "skill", "install");
    const older = STUB.replace("# hacopa", "# hacopa, an older stub");
    for (const skills of [".claude", ".agents"]) {
      writeFileSync(join(at.user, skills, "skills", "hacopa", "SKILL.md"), older);
    }
    const locked = join(at.user, ".claude", "skills", "hacopa");
    chmodSync(locked, 0o500);
    try {
      expect((await call(at, "skill", "show")).exitCode).toBe(0);
    } finally {
      chmodSync(locked, 0o700);
    }
    expect(stubAt(at, ".claude", "skills")).toBe(older);
    expect(stubAt(at, ".agents", "skills")).toBe(STUB);
  });
});

describe("skill list", () => {
  test("lists every place, which are found and which hold the skill", async () => {
    const at = place(".codex", ".config/opencode");
    const result = await call(at, "skill", "list");
    expect(result.stdout.map((target: { agent: string }) => target.agent)).toEqual([...AGENT_IDS]);
    expect(result.stdout[1]).toEqual({
      agent: "agents",
      name: "Codex and others",
      path: join(at.user, ".agents", "skills", "hacopa"),
      found: true,
      installed: false,
    });
    const found = result.stdout.filter((target: { found: boolean }) => target.found);
    expect(found.map((target: { agent: string }) => target.agent)).toEqual(["agents", "opencode"]);
  });

  test("text shows a row per place with its state", async () => {
    const at = place(".claude");
    await call(at, "skill", "install");
    const lines = (await text(at, "skill", "list")).trimEnd().split("\n");
    expect(lines.length).toBe(AGENT_IDS.length);
    expect(lines[0]?.split(/ {2,}/).slice(0, 3)).toEqual(["installed", "claude", "Claude Code"]);
    expect(lines[1]?.split(/ {2,}/).slice(0, 2)).toEqual(["-", "agents"]);
  });
});

describe("skill install", () => {
  test("installs the stub for every agent found and stores where", async () => {
    const at = place(".claude", ".codex");
    const result = await call(at, "skill", "install");
    expect(installedOf(result.stdout)).toEqual(["claude", "agents"]);
    expect(stubAt(at, ".claude", "skills")).toBe(STUB);
    expect(stubAt(at, ".agents", "skills")).toBe(STUB);
    expect(agentSkills(at)).toEqual(["claude", "agents"]);
  });

  test("--agent installs where it is named, found or not, beside what is installed", async () => {
    const at = place(".claude");
    await call(at, "skill", "install");
    const result = await call(at, "skill", "install", "--agent", "kiro", "--agent", "pi");
    expect(installedOf(result.stdout)).toEqual(["claude", "pi", "kiro"]);
    expect(stubAt(at, ".kiro", "skills")).toBe(STUB);
    expect(stubAt(at, ".pi", "agent", "skills")).toBe(STUB);
    expect(agentSkills(at)).toEqual(["claude", "pi", "kiro"]);
  });

  test("refusals name their rule and change nothing", async () => {
    const none = place();
    const noAgent = await call(none, "skill", "install");
    expect([noAgent.exitCode, noAgent.stderr.details]).toEqual([
      1,
      { rule: "no-agent-found", agents: [...AGENT_IDS] },
    ]);
    const unknown = await call(none, "skill", "install", "--agent", "claude", "--agent", "nope");
    expect([unknown.exitCode, unknown.stderr.details]).toEqual([
      1,
      { rule: "unknown-agent", agents: [...AGENT_IDS] },
    ]);
    expect(stubAt(none, ".claude", "skills")).toBeUndefined();
    expect(agentSkills(none)).toBeUndefined();
  });

  test("a skill hacopa did not write is left alone, and stops the install there", async () => {
    const at = place(".claude", ".codex");
    const own = join(at.user, ".agents", "skills", "hacopa");
    mkdirSync(own, { recursive: true });
    writeFileSync(join(own, "SKILL.md"), "---\nname: hacopa\n---\nMine.\n");
    const result = await call(at, "skill", "install");
    expect([result.exitCode, result.stderr.details]).toEqual([
      1,
      { rule: "skill-folder", path: own },
    ]);
    expect(readFileSync(join(own, "SKILL.md"), "utf8")).toBe("---\nname: hacopa\n---\nMine.\n");
    expect(stubAt(at, ".claude", "skills")).toBe(STUB);
    expect(agentSkills(at)).toEqual(["claude"]);
  });

  test("a link in the skill's place is left alone", async () => {
    const at = place(".claude");
    const link = join(at.user, ".claude", "skills", "hacopa");
    mkdirSync(join(at.user, ".claude", "skills"), { recursive: true });
    symlinkSync(SKILL, link);
    const result = await call(at, "skill", "install");
    expect(result.stderr?.details).toEqual({ rule: "skill-folder", path: link });
    // A refusal that installed nothing is no answer, so the TUI still asks.
    expect(agentSkills(at)).toBeUndefined();
    await call(at, "skill", "remove", "--agent", "claude");
    expect(readlinkSync(link)).toBe(SKILL);
  });

  test("a link in place of SKILL.md, even to a stub, is the user's", async () => {
    const at = place(".claude");
    const folder = join(at.user, ".claude", "skills", "hacopa");
    mkdirSync(folder, { recursive: true });
    symlinkSync(join(SKILL, "SKILL.md"), join(folder, "SKILL.md"));
    const result = await call(at, "skill", "install");
    expect(result.stderr?.details).toEqual({ rule: "skill-folder", path: folder });
    expect(readlinkSync(join(folder, "SKILL.md"))).toBe(join(SKILL, "SKILL.md"));
  });

  test("a place that cannot be read is refused as skill-folder", async () => {
    const at = place(".agents");
    writeFileSync(join(at.user, ".agents", "skills"), "not a folder");
    const result = await call(at, "skill", "install");
    expect([result.exitCode, result.stderr.details]).toEqual([
      1,
      { rule: "skill-folder", path: join(at.user, ".agents", "skills", "hacopa") },
    ]);
  });

  test("a stub removed by hand comes back only when its agent is named", async () => {
    const at = place(".claude", ".codex");
    await call(at, "skill", "install");
    unlinkSync(join(at.user, ".claude", "skills", "hacopa", "SKILL.md"));
    await call(at, "skill", "install", "--agent", "kiro");
    expect(stubAt(at, ".claude", "skills")).toBeUndefined();
    await call(at, "skill", "install", "--agent", "claude");
    expect(stubAt(at, ".claude", "skills")).toBe(STUB);
  });
});

describe("skill remove", () => {
  test("--agent removes it there, and no flag removes it everywhere", async () => {
    const at = place(".claude", ".codex", ".gemini");
    await call(at, "skill", "install");
    const one = await call(at, "skill", "remove", "--agent", "agents");
    expect(installedOf(one.stdout)).toEqual(["claude", "gemini"]);
    expect(existsSync(join(at.user, ".agents", "skills", "hacopa"))).toBe(false);
    expect(existsSync(join(at.user, ".agents", "skills"))).toBe(true);
    const all = await call(at, "skill", "remove");
    expect(installedOf(all.stdout)).toEqual([]);
    expect(stubAt(at, ".claude", "skills")).toBeUndefined();
    expect(agentSkills(at)).toEqual([]);
  });

  test("a file the user put beside the stub keeps the folder", async () => {
    const at = place(".claude");
    await call(at, "skill", "install");
    const folder = join(at.user, ".claude", "skills", "hacopa");
    writeFileSync(join(folder, "notes.md"), "mine\n");
    await call(at, "skill", "remove");
    expect(existsSync(join(folder, "SKILL.md"))).toBe(false);
    expect(readFileSync(join(folder, "notes.md"), "utf8")).toBe("mine\n");
  });

  test("a place the user took over keeps no other place from being removed", async () => {
    const at = place(".claude", ".codex");
    await call(at, "skill", "install");
    const own = join(at.user, ".claude", "skills", "hacopa", "SKILL.md");
    writeFileSync(own, "---\nname: hacopa\n---\nMine now.\n");
    const result = await call(at, "skill", "remove", "--agent", "agents");
    expect(installedOf(result.stdout)).toEqual(["claude"]);
    expect(stubAt(at, ".agents", "skills")).toBeUndefined();
    expect(readFileSync(own, "utf8")).toBe("---\nname: hacopa\n---\nMine now.\n");
  });

  test("an unknown agent is refused before anything is removed", async () => {
    const at = place(".claude");
    await call(at, "skill", "install");
    const result = await call(at, "skill", "remove", "--agent", "nope");
    expect(result.stderr.details.rule).toBe("unknown-agent");
    expect(stubAt(at, ".claude", "skills")).toBe(STUB);
  });
});
