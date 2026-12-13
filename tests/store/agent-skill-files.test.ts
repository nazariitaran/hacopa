import { describe, expect, test } from "bun:test";
import { agentHome } from "../../src/store/agent-skill-files.ts";

describe("agentHome", () => {
  test("is the environment's HOME, else the process's, which the preload set", () => {
    expect(agentHome({ HOME: "/somewhere" })).toBe("/somewhere");
    expect(agentHome({})).toBe(process.env.HOME ?? "");
    expect(agentHome({ HOME: "" })).toBe(process.env.HOME ?? "");
  });
});
