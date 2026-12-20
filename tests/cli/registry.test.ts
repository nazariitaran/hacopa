import { expect, test } from "bun:test";
import { COMMANDS } from "../../src/cli/commands/index.ts";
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
  expect(registry.find(["sample", "show"])?.name).toBe("sample show");
  expect(registry.find(["sample"])).toBeUndefined();
  expect(registry.isGroup(["sample"])).toBe(true);
  expect(registry.isGroup(["sample", "show"])).toBe(false);
  expect(registry.isGroup([])).toBe(false);
  expect(registry.under(["sample"]).map((c) => c.name)).toEqual([
    "sample create",
    "sample show",
    "sample rename",
    "sample sort",
  ]);
});

test.each([
  ["a name registered twice", [command("init"), command("init")], "is registered twice"],
  [
    "a command that starts another",
    [command("sample"), command("sample show")],
    "is also the start",
  ],
  ["a malformed word", [command("Ticket show")], "must match"],
  ["a built-in name", [command("help")], "starts with a built-in"],
  ["a built-in group", [command("version show")], "starts with a built-in"],
  ["a built-in alias", [command("h")], "starts with a built-in"],
  [
    "a short form on a command's flag",
    [command("logs", [{ name: "tail", short: "t", kind: "boolean", summary: "" }])],
    "only a global flag has",
  ],
  ["a double space", [command("sample  show")], "must match"],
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
