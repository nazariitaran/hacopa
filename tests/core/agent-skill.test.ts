import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  AGENT_IDS,
  AGENT_TARGETS,
  agentTargetsOf,
  checkAgentSkills,
  isHacopaStub,
} from "../../src/core/agent-skill.ts";
import { expectHacopaError } from "../hacopa-error.ts";

describe("agent targets", () => {
  test("each has its own id and skills folder", () => {
    expect(new Set(AGENT_IDS).size).toBe(AGENT_TARGETS.length);
    const folders = AGENT_TARGETS.map((target) => target.skills.join("/"));
    expect(new Set(folders).size).toBe(AGENT_TARGETS.length);
    for (const target of AGENT_TARGETS) expect(target.skills.at(-1)).toBe("skills");
  });

  test("agentTargetsOf keeps the targets' order and refuses an unknown id", () => {
    expect(agentTargetsOf(["kiro", "claude"]).map((target) => target.id)).toEqual([
      "claude",
      "kiro",
    ]);
    expectHacopaError(() => agentTargetsOf(["claude", "nope"]), {
      code: "validation",
      details: { rule: "unknown-agent", agents: [...AGENT_IDS] },
    });
  });

  test("the stub hacopa installs carries its mark, and a skill without it does not", () => {
    const stub = readFileSync(join(import.meta.dir, "../../src/core/skill/SKILL.md"), "utf8");
    expect(isHacopaStub(stub)).toBe(true);
    expect(isHacopaStub("---\nname: hacopa\n---\n# Mine\n")).toBe(false);
  });
});

describe("agentSkills values", () => {
  test("a stored list keeps ids no target has; a new one names known targets only", () => {
    expect(checkAgentSkills(["claude", "later"], false)).toEqual(["claude", "later"]);
    expect(checkAgentSkills([], true)).toEqual([]);
    expectHacopaError(() => checkAgentSkills(["later"], true), {
      code: "validation",
      rule: "unknown-agent",
    });
    for (const value of ["claude", [1], [""], ["claude", "claude"]]) {
      expectHacopaError(() => checkAgentSkills(value, false), {
        code: "validation",
        rule: "agent-skills",
      });
    }
  });
});
