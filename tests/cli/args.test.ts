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
    const line = parse("sample", "show", "12");
    expect(line.command?.name).toBe("sample show");
    expect(line.path).toEqual(["sample", "show"]);
    expect(line.args).toEqual(["12"]);
  });

  test("a group alone parses, and needs a command to run", () => {
    const line = parse("sample");
    expect(line.command).toBeUndefined();
    expect(line.path).toEqual(["sample"]);
    const error = usageOf(() => checkComplete(line));
    expect(error.message).toBe('"sample" needs a command; see "hacopa sample --help"');
  });

  test("an unknown command names the words", () => {
    expect(usageOf(() => parse("nope")).message).toBe(
      'unknown command "nope"; see "hacopa --help"',
    );
    const inGroup = usageOf(() => parse("sample", "nope"));
    expect(inGroup.message).toBe('unknown command "sample nope"; see "hacopa sample --help"');
    expect(inGroup.details).toEqual({ command: "sample nope" });
  });

  test("words after the command are arguments, even when they name a command", () => {
    expect(parse("echo", "sample").args).toEqual(["sample"]);
  });
});

describe("built-in commands", () => {
  test("a leading help reads as --help, over the words after it", () => {
    expect(parse("help")).toMatchObject({ path: [], globals: { help: true } });
    const line = parse("help", "sample", "show", "--json");
    expect(line).toMatchObject({ path: ["sample", "show"], globals: { help: true, json: true } });
    expect(line.command?.name).toBe("sample show");
    expect(parse("help", "sample")).toMatchObject({ path: ["sample"], command: undefined });
    expect(parse("--json", "help").globals.help).toBe(true);
  });

  test("a leading h reads as help, and help over h names help", () => {
    expect(parse("h")).toMatchObject({ path: [], globals: { help: true } });
    expect(parse("h", "sample", "show")).toMatchObject({
      path: ["sample", "show"],
      globals: { help: true },
    });
    expect(parse("help", "h")).toMatchObject({ path: ["help"], command: undefined });
    expect(parse("h", "--help")).toMatchObject({ path: ["help"], globals: { help: true } });
    expect(parse("echo", "h").args).toEqual(["h"]);
    expect(parse("h", "version")).toMatchObject({ path: ["version"], globals: { version: false } });
    expect(usageOf(() => parse("version", "h")).details).toEqual({ argument: "h" });
  });

  test("help over a built-in names it", () => {
    expect(parse("help", "help")).toMatchObject({ path: ["help"], command: undefined });
    expect(parse("help", "version")).toMatchObject({
      path: ["version"],
      globals: { help: true, version: false },
    });
  });

  test("a leading version reads as --version and takes no argument", () => {
    expect(parse("version", "--json")).toMatchObject({
      path: [],
      globals: { version: true, json: true },
    });
    const error = usageOf(() => parse("version", "sample"));
    expect(error.message).toBe('unexpected argument "sample"; see "hacopa version --help"');
    expect(error.details).toEqual({ argument: "sample" });
  });

  test("with --help, a built-in is the path it shows help for", () => {
    for (const argv of [
      ["version", "--help"],
      ["--help", "version"],
      ["version", "now", "--help"],
    ]) {
      expect({ argv, ...parse(...argv) }).toMatchObject({
        argv,
        path: ["version"],
        globals: { help: true, version: false },
      });
    }
    expect(parse("help", "--help")).toMatchObject({ path: ["help"], globals: { help: true } });
    expect(parse("version", "--help", "--version").globals.version).toBe(true);
  });

  test("help over an unknown command names it", () => {
    expect(usageOf(() => parse("help", "nope")).details).toEqual({ command: "nope" });
    expect(usageOf(() => parse("help", "help", "sample")).details).toEqual({
      command: "help sample",
    });
  });

  test("help and version later on the line are words, not built-ins", () => {
    expect(parse("echo", "help").args).toEqual(["help"]);
    expect(usageOf(() => parse("sample", "version")).details).toEqual({
      command: "sample version",
    });
  });
});

describe("flags", () => {
  test("--flag value and --flag=value", () => {
    expect(parse("sample", "create", "--title", "a b").flags.get("title")).toBe("a b");
    expect(parse("sample", "create", "--title=a=b").flags.get("title")).toBe("a=b");
    expect(parse("sample", "create", "--title=").flags.get("title")).toBe("");
  });

  test("a string flag takes the next token even when it starts with a dash", () => {
    expect(parse("sample", "create", "--title", "-1").flags.get("title")).toBe("-1");
    expect(parse("sample", "create", "--title", "--json").flags.get("title")).toBe("--json");
    expect(parse("sample", "create", "--title", "--json").globals.json).toBe(false);
  });

  test("a lone dash is a value", () => {
    expect(parse("sample", "create", "--description", "-").flags.get("description")).toBe("-");
    expect(parse("echo", "-").args).toEqual(["-"]);
  });

  test("a repeatable flag collects its values in order", () => {
    const line = parse("sample", "create", "--tag", "a", "--tag=b", "--tag", "a");
    expect(line.flags.get("tag")).toEqual(["a", "b", "a"]);
  });

  test("a boolean flag is true when given", () => {
    expect(parse("sample", "create", "--top").flags.get("top")).toBe(true);
    expect(parse("sample", "create").flags.has("top")).toBe(false);
  });

  test("-- ends the flags", () => {
    const line = parse("echo", "--", "--json");
    expect(line.args).toEqual(["--json"]);
    expect(line.globals.json).toBe(false);
  });

  test("a missing value is a usage error", () => {
    const error = usageOf(() => parse("sample", "create", "--title"));
    expect(error.message).toBe(
      'the flag "--title" needs a value; see "hacopa sample create --help"',
    );
    expect(error.details).toEqual({ flag: "--title" });
  });

  test("an unknown flag names the flag and not its value", () => {
    const error = usageOf(() => parse("sample", "create", "--bogus=secret"));
    expect(error.message).toBe('unknown flag "--bogus"; see "hacopa sample create --help"');
    expect(error.details).toEqual({ flag: "--bogus" });
  });

  test("-h is --help, anywhere on the line", () => {
    expect(parse("-h")).toMatchObject({ path: [], globals: { help: true } });
    expect(parse("sample", "create", "-h")).toMatchObject({
      path: ["sample", "create"],
      globals: { help: true },
    });
    expect(usageOf(() => parse("-h=1")).details).toEqual({ flag: "-h" });
  });

  test("-h after -- or as a string flag's value is not --help", () => {
    expect(parse("echo", "--", "-h")).toMatchObject({ args: ["-h"], globals: { help: false } });
    expect(parse("--project", "-h")).toMatchObject({ globals: { project: "-h", help: false } });
  });

  test("any other single-dash flag is unknown", () => {
    expect(usageOf(() => parse("-x")).details).toEqual({ flag: "-x" });
    expect(usageOf(() => parse("-hh")).details).toEqual({ flag: "-hh" });
    expect(usageOf(() => parse("sample", "create", "-t", "x")).details).toEqual({ flag: "-t" });
  });

  test("a command's flag before its command is unknown", () => {
    expect(usageOf(() => parse("sample", "--title", "x", "create")).details).toEqual({
      flag: "--title",
    });
  });

  test("a boolean flag given a value is a usage error", () => {
    expect(usageOf(() => parse("--json=yes")).message).toBe(
      'the flag "--json" takes no value; see "hacopa --help"',
    );
  });

  test("a string flag given twice is a usage error", () => {
    const error = usageOf(() => parse("sample", "create", "--title", "a", "--title", "b"));
    expect(error.details).toEqual({ flag: "--title" });
  });
});

describe("global flags", () => {
  test("stand anywhere on the line", () => {
    const before = parse("--json", "--project", "p", "sample", "show", "1");
    const after = parse("sample", "show", "1", "--json", "--project=p");
    const between = parse("sample", "--debug", "show", "--json", "1");
    for (const line of [before, after]) {
      expect(line.command?.name).toBe("sample show");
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
    const error = usageOf(() => checkComplete(parse("sample", "rename", "To do")));
    expect(error.message).toBe('missing argument <new name>; see "hacopa sample rename --help"');
    expect(error.details).toEqual({ argument: "new name" });
  });

  test("an extra argument names it", () => {
    const error = usageOf(() => checkComplete(parse("sample", "show", "1", "2")));
    expect(error.message).toBe('unexpected argument "2"; see "hacopa sample show --help"');
  });

  test("a missing required flag names it", () => {
    const error = usageOf(() => checkComplete(parse("sample", "create")));
    expect(error.message).toBe('missing flag "--title"; see "hacopa sample create --help"');
  });

  test("a complete line returns its command", () => {
    expect(checkComplete(parse("sample", "rename", "To do", "Next")).name).toBe("sample rename");
  });

  test("optional trailing arguments may be omitted or given, and required ones cannot follow them", () => {
    const optRegistry = createRegistry([
      {
        name: "check",
        summary: "check",
        args: [
          { name: "first", summary: "first" },
          { name: "second", summary: "second", optional: true },
        ],
        run: () => ({ value: {} }),
      },
    ]);
    expect(checkComplete(parseLine(["check", "a"], optRegistry)).name).toBe("check");
    expect(checkComplete(parseLine(["check", "a", "b"], optRegistry)).name).toBe("check");
    expect(usageOf(() => checkComplete(parseLine(["check"], optRegistry))).details).toEqual({
      argument: "first",
    });
    expect(
      usageOf(() => checkComplete(parseLine(["check", "a", "b", "c"], optRegistry))).details,
    ).toEqual({
      argument: "c",
    });
    expect(() =>
      createRegistry([
        {
          name: "bad",
          summary: "bad",
          args: [
            { name: "opt", summary: "opt", optional: true },
            { name: "req", summary: "req" },
          ],
          run: () => ({ value: {} }),
        },
      ]),
    ).toThrow(/required argument "req" follows an optional one/);
  });
  test("a rest argument takes the remaining words, joined with a space", () => {
    const restRegistry = createRegistry([
      {
        name: "find",
        summary: "find",
        args: [
          { name: "where", summary: "where" },
          { name: "words", summary: "words", rest: true },
        ],
        flags: [{ name: "all", kind: "boolean", summary: "all" }],
        run: () => ({ value: {} }),
      },
    ]);
    const parse = (...argv: string[]) => parseLine(argv, restRegistry);
    expect(parse("find", "here", "a", "--all", "b c").args).toEqual(["here", "a b c"]);
    expect(parse("find", "here", "one").args).toEqual(["here", "one"]);
    expect(parse("find", "here", "a", "--", "--all").args).toEqual(["here", "a --all"]);
    expect(checkComplete(parse("find", "here", "a", "b")).name).toBe("find");
    expect(usageOf(() => checkComplete(parse("find", "here"))).details).toEqual({
      argument: "words",
    });
    for (const args of [
      [
        { name: "words", summary: "words", rest: true },
        { name: "last", summary: "last" },
      ],
      [{ name: "words", summary: "words", rest: true, body: true }],
    ]) {
      expect(() =>
        createRegistry([{ name: "bad", summary: "bad", args, run: () => ({ value: {} }) }]),
      ).toThrow(/only the last argument, and not a body, can take the rest/);
    }
  });
});
