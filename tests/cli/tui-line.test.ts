import { describe, expect, test } from "bun:test";
import { COMMANDS } from "../../src/cli/commands.ts";
import { tuiLine } from "../../src/cli/tui-line.ts";

const line = (...argv: string[]) => tuiLine(argv, COMMANDS);

describe("the line the TUI runs in a terminal", () => {
  test("no arguments, or only --project", () => {
    expect(line()).toEqual({});
    expect(line("--project", "demo")).toEqual({ project: "demo" });
    expect(line("--project=demo")).toEqual({ project: "demo" });
    expect(line("--project", "--")).toEqual({ project: "--" });
  });

  test("an open command, with --project anywhere", () => {
    expect(line("ticket", "open", "12")).toEqual({ open: { kind: "ticket", id: 12 } });
    expect(line("--project", "demo", "page", "open", "Install Guide")).toEqual({
      project: "demo",
      open: { kind: "page", name: "Install Guide" },
    });
    expect(line("plan", "open", "Rollout", "--project=demo")).toEqual({
      project: "demo",
      open: { kind: "plan", name: "Rollout" },
    });
    expect(line("milestone", "open", "--", "-beta")).toEqual({
      open: { kind: "milestone", name: "-beta" },
    });
  });

  test("any other line is the CLI's, a malformed one included", () => {
    for (const argv of [
      ["--project"],
      ["--project", ""],
      ["--project", "demo", "--"],
      ["--"],
      ["--json"],
      ["ticket"],
      ["ticket", "show", "12"],
      ["ticket", "open"],
      ["ticket", "open", "x"],
      ["ticket", "open", "0"],
      ["ticket", "open", "12", "13"],
      ["ticket", "open", "12", "--json"],
      ["ticket", "open", "12", "--help"],
      ["ticket", "open", "12", "--debug"],
      ["page", "open", "Guide", "--version"],
      ["nope"],
    ]) {
      expect({ argv, line: line(...argv) }).toEqual({ argv, line: undefined });
    }
  });
});
