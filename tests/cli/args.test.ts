import { describe, expect, test } from "bun:test";
import { checkComplete, type ParsedLine, parseLine } from "../../src/cli/args.ts";
import { createRegistry } from "../../src/cli/registry.ts";
import { HacopaError } from "../../src/core/errors.ts";
import { TEST_COMMANDS } from "./harness.ts";

const registry = createRegistry(TEST_COMMANDS);

function parse(...argv: string[]): ParsedLine {
  return parseLine(argv, registry);
}

function usageOf(run: () => unknown): HacopaError {
  try {
    run();
  } catch (error) {
    if (error instanceof HacopaError && error.code === "usage") return error;
    throw error;
  }
  throw new Error("expected a usage error");
}

describe("command path", () => {
  test("a multi-word command is matched from the leading words", () => {
    const line = parse("ticket", "show", "12");
    expect(line.command?.name).toBe("ticket show");
    expect(line.path).toEqual(["ticket", "show"]);
    expect(line.args).toEqual(["12"]);
  });

  test("a group alone parses, and needs a command to run", () => {
    const line = parse("ticket");
    expect(line.command).toBeUndefined();
    expect(line.path).toEqual(["ticket"]);
    const error = usageOf(() => checkComplete(line));
    expect(error.message).toBe('"ticket" needs a command; see "hacopa ticket --help"');
  });

  test("an unknown command names the words", () => {
    expect(usageOf(() => parse("nope")).message).toBe(
      'unknown command "nope"; see "hacopa --help"',
    );
    const inGroup = usageOf(() => parse("ticket", "nope"));
    expect(inGroup.message).toBe('unknown command "ticket nope"; see "hacopa ticket --help"');
    expect(inGroup.details).toEqual({ command: "ticket nope" });
  });

  test("words after the command are arguments, even when they name a command", () => {
    expect(parse("echo", "ticket").args).toEqual(["ticket"]);
  });
});

describe("flags", () => {
  test("--flag value and --flag=value", () => {
    expect(parse("ticket", "create", "--title", "a b").flags.get("title")).toBe("a b");
    expect(parse("ticket", "create", "--title=a=b").flags.get("title")).toBe("a=b");
    expect(parse("ticket", "create", "--title=").flags.get("title")).toBe("");
  });

  test("a string flag takes the next token even when it starts with a dash", () => {
    expect(parse("ticket", "create", "--title", "-1").flags.get("title")).toBe("-1");
    expect(parse("ticket", "create", "--title", "--json").flags.get("title")).toBe("--json");
    expect(parse("ticket", "create", "--title", "--json").globals.json).toBe(false);
  });

  test("a lone dash is a value", () => {
    expect(parse("ticket", "create", "--description", "-").flags.get("description")).toBe("-");
    expect(parse("echo", "-").args).toEqual(["-"]);
  });

  test("a repeatable flag collects its values in order", () => {
    const line = parse("ticket", "create", "--tag", "a", "--tag=b", "--tag", "a");
    expect(line.flags.get("tag")).toEqual(["a", "b", "a"]);
  });

  test("a boolean flag is true when given", () => {
    expect(parse("ticket", "create", "--top").flags.get("top")).toBe(true);
    expect(parse("ticket", "create").flags.has("top")).toBe(false);
  });

  test("-- ends the flags", () => {
    const line = parse("echo", "--", "--json");
    expect(line.args).toEqual(["--json"]);
    expect(line.globals.json).toBe(false);
  });

  test("a missing value is a usage error", () => {
    const error = usageOf(() => parse("ticket", "create", "--title"));
    expect(error.message).toBe(
      'the flag "--title" needs a value; see "hacopa ticket create --help"',
    );
    expect(error.details).toEqual({ flag: "--title" });
  });

  test("an unknown flag names the flag and not its value", () => {
    const error = usageOf(() => parse("ticket", "create", "--bogus=secret"));
    expect(error.message).toBe('unknown flag "--bogus"; see "hacopa ticket create --help"');
    expect(error.details).toEqual({ flag: "--bogus" });
  });

  test("a single-dash flag is unknown", () => {
    expect(usageOf(() => parse("-h")).details).toEqual({ flag: "-h" });
  });

  test("a command's flag before its command is unknown", () => {
    expect(usageOf(() => parse("ticket", "--title", "x", "create")).details).toEqual({
      flag: "--title",
    });
  });

  test("a boolean flag given a value is a usage error", () => {
    expect(usageOf(() => parse("--json=yes")).message).toBe(
      'the flag "--json" takes no value; see "hacopa --help"',
    );
  });

  test("a string flag given twice is a usage error", () => {
    const error = usageOf(() => parse("ticket", "create", "--title", "a", "--title", "b"));
    expect(error.details).toEqual({ flag: "--title" });
  });
});

describe("global flags", () => {
  test("stand anywhere on the line", () => {
    const before = parse("--json", "--project", "p", "ticket", "show", "1");
    const after = parse("ticket", "show", "1", "--json", "--project=p");
    const between = parse("ticket", "--debug", "show", "--json", "1");
    for (const line of [before, after]) {
      expect(line.command?.name).toBe("ticket show");
      expect(line.args).toEqual(["1"]);
      expect(line.globals).toEqual({
        project: "p",
        json: true,
        debug: false,
        help: false,
        version: false,
      });
    }
    expect(between.globals.debug).toBe(true);
    expect(between.args).toEqual(["1"]);
  });

  test("--project given twice is a usage error", () => {
    expect(usageOf(() => parse("--project", "a", "--project", "b")).details).toEqual({
      flag: "--project",
    });
  });
});

describe("completeness", () => {
  test("a missing argument names it", () => {
    const error = usageOf(() => checkComplete(parse("status", "rename", "Todo")));
    expect(error.message).toBe('missing argument <new name>; see "hacopa status rename --help"');
    expect(error.details).toEqual({ argument: "new name" });
  });

  test("an extra argument names it", () => {
    const error = usageOf(() => checkComplete(parse("ticket", "show", "1", "2")));
    expect(error.message).toBe('unexpected argument "2"; see "hacopa ticket show --help"');
  });

  test("a missing required flag names it", () => {
    const error = usageOf(() => checkComplete(parse("ticket", "create")));
    expect(error.message).toBe('missing flag "--title"; see "hacopa ticket create --help"');
  });

  test("a complete line returns its command", () => {
    expect(checkComplete(parse("status", "rename", "Todo", "Next")).name).toBe("status rename");
  });
});
