import { expect, test } from "bun:test";
import { COMMANDS } from "../../src/cli/commands.ts";
import { type CommandSpec, createRegistry, type FlagSpec } from "../../src/cli/registry.ts";
import { TEST_COMMANDS } from "./harness.ts";

const run = () => ({ value: {} });

function command(name: string, flags: FlagSpec[] = []): CommandSpec {
  return { name, summary: name, flags, run };
}

test("the shipped commands make a valid registry", () => {
  expect(() => createRegistry(COMMANDS)).not.toThrow();
});

test("lookup by path, groups and the commands under a path", () => {
  const registry = createRegistry(TEST_COMMANDS);
  expect(registry.find(["ticket", "show"])?.name).toBe("ticket show");
  expect(registry.find(["ticket"])).toBeUndefined();
  expect(registry.isGroup(["ticket"])).toBe(true);
  expect(registry.isGroup(["ticket", "show"])).toBe(false);
  expect(registry.isGroup([])).toBe(false);
  expect(registry.under(["ticket"]).map((c) => c.name)).toEqual(["ticket create", "ticket show"]);
});

test.each([
  ["a name registered twice", [command("init"), command("init")], "is registered twice"],
  [
    "a command that starts another",
    [command("ticket"), command("ticket show")],
    "is also the start",
  ],
  ["a malformed word", [command("Ticket show")], "must match"],
  ["a double space", [command("ticket  show")], "must match"],
  [
    "a global flag name",
    [command("logs", [{ name: "project", kind: "string", summary: "" }])],
    "is a global flag",
  ],
  [
    "a flag listed twice",
    [
      command("init", [
        { name: "name", kind: "string", summary: "" },
        { name: "name", kind: "string", summary: "" },
      ]),
    ],
    "is listed twice",
  ],
  [
    "a body flag that is not a string flag",
    [command("init", [{ name: "body", kind: "strings", summary: "", body: true }])],
    "must be a string flag",
  ],
  [
    "a required boolean flag",
    [command("init", [{ name: "top", kind: "boolean", summary: "", required: true }])],
    "cannot be required",
  ],
] as const)("refuses %s", (_, commands, message) => {
  expect(() => createRegistry(commands)).toThrow(message);
});
