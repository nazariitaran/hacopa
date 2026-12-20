import { describe, expect, test } from "bun:test";
import pkg from "../../package.json" with { type: "json" };
import { encodeJson } from "../../src/cli/output.ts";
import type { CallLine, CommandSpec } from "../../src/cli/registry.ts";
import { freshHome, workFolder } from "../workspace.ts";
import { run, TEST_COMMANDS } from "./harness.ts";
import { newerSchemaProject } from "./project-calls.ts";

const ESC = "\x1b";
const OSC52 = `${ESC}]52;c;aGk=\x07`;

function errorOf(stderr: string): { code: string; message: string; details: object } {
  const lines = stderr.split("\n").filter((line) => line !== "");
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0] ?? "").error;
}

describe("version and help", () => {
  test("--version prints the version and exits 0", async () => {
    const result = await run(["--version"]);
    expect(result).toMatchObject({ exitCode: 0, stdout: `${pkg.version}\n`, stderr: "" });
    expect(result.command).toBe("--version");
  });

  test("--version --json prints one object", async () => {
    const result = await run(["--version", "--json"]);
    expect(JSON.parse(result.stdout)).toEqual({ version: pkg.version });
  });

  test("--help lists every registered command with its summary", async () => {
    const result = await run(["--help"]);
    expect(result.exitCode).toBe(0);
    for (const command of TEST_COMMANDS.filter((listed) => listed.hidden !== true)) {
      expect(result.stdout).toMatch(new RegExp(`\\n  ${command.name} +${command.summary}\\n`));
    }
    for (const flag of ["--project <name>", "--json", "--debug", "-h, --help", "--version"]) {
      expect(result.stdout).toContain(`  ${flag}`);
    }
  });

  test("no command prints the same help and exits 2", async () => {
    const [none, help] = await Promise.all([run([]), run(["--help"])]);
    expect(none).toMatchObject({ exitCode: 2, stdout: help.stdout, stderr: "" });
    const json = await run(["--json"]);
    expect(json).toMatchObject({ exitCode: 2, stderr: "" });
    expect(JSON.parse(json.stdout).commands).toBeArray();
  });

  test("a group's help lists only its commands", async () => {
    const result = await run(["sample", "--help"]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Usage: hacopa sample <command> [flags]");
    expect(result.stdout).toContain("sample create");
    expect(result.stdout).toContain("sample show");
    expect(result.stdout).toContain("sample rename");
    expect(result.stdout).not.toContain("print the text back");
  });

  test("a hidden command is left out of every listing, yet runs and has its own help", async () => {
    const [root, group, json] = await Promise.all([
      run(["--help"]),
      run(["sample", "--help"]),
      run(["sample", "--help", "--json"]),
    ]);
    expect(root.stdout).not.toContain("sample sort");
    expect(group.stdout).not.toContain("sample sort");
    const listed = (JSON.parse(json.stdout) as { commands: { name: string }[] }).commands;
    expect(listed.map((command) => command.name)).not.toContain("sample sort");
    expect(JSON.parse((await run(["sample", "sort", "--json"])).stdout)).toEqual({ sorted: true });
    expect((await run(["help", "sample", "sort"])).stdout).toStartWith(
      "Usage: hacopa sample sort\n",
    );
  });

  test("a command's help shows its arguments and flags, and skips its checks", async () => {
    const result = await run(["sample", "create", "--help"]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toStartWith(
      "Usage: hacopa sample create --title <title> [--description -] [--note -] [--status <s>] [--tag <tag>]... [--top]\n",
    );
    expect(result.stdout).toContain("  --title <title>  the title (required)\n");
    expect(result.stdout).toContain(`  --description -  the description ("-" reads stdin)\n`);
    expect(result.stdout).toContain("  --tag <tag>      a tag (repeatable)\n");
    const rename = await run(["sample", "rename", "--help"]);
    expect(rename.stdout).toStartWith("Usage: hacopa sample rename <name> <new name>\n");
  });

  test("help with --json is one document", async () => {
    const root = JSON.parse((await run(["--help", "--json"])).stdout);
    expect(root.commands[0]).toMatchObject({ name: "help", alias: "h" });
    expect(root.globalFlags).toContainEqual(expect.objectContaining({ name: "help", short: "h" }));
    expect(root.commands.map((c: { name: string }) => c.name)).toEqual([
      "help",
      "version",
      ...TEST_COMMANDS.filter((c) => c.hidden !== true).map((c) => c.name),
    ]);
    const show = JSON.parse((await run(["sample", "show", "--help", "--json"])).stdout);
    expect(show).toMatchObject({ command: "sample show", args: [{ name: "id" }] });
    const create = JSON.parse((await run(["sample", "create", "--help", "--json"])).stdout);
    expect(create).toMatchObject({
      command: "sample create",
      flags: [
        { name: "title", kind: "string", value: "title", required: true, body: false },
        { name: "description", kind: "string", value: "-", required: false, body: true },
        { name: "note", kind: "string", value: "-", required: false, body: true },
        { name: "status", kind: "string", value: "s", required: false, body: false },
        { name: "tag", kind: "strings", value: "tag", required: false, body: false },
        { name: "top", kind: "boolean", required: false, body: false },
      ],
    });
  });
});

describe("the help and version commands", () => {
  test("version prints what --version prints, and runs as it", async () => {
    for (const json of [[], ["--json"]]) {
      const [word, flag] = await Promise.all([
        run(["version", ...json]),
        run(["--version", ...json]),
      ]);
      expect({ ...word, durationMs: 0 }).toEqual({ ...flag, durationMs: 0 });
    }
  });

  test("help prints what --help prints for the words after it", async () => {
    const cases: [string[], string[]][] = [
      [[], []],
      [["sample"], []],
      [["sample", "create"], ["--json"]],
      [["help"], []],
      [["version"], ["--json"]],
    ];
    for (const [words, json] of cases) {
      const [word, alias, short, flag] = await Promise.all([
        run(["help", ...words, ...json]),
        run(["h", ...words, ...json]),
        run([...words, "-h", ...json]),
        run([...words, "--help", ...json]),
      ]);
      const expected = { words, ...flag, durationMs: 0 };
      expect({ words, ...word, durationMs: 0 }).toEqual(expected);
      expect({ words, ...alias, durationMs: 0 }).toEqual(expected);
      expect({ words, ...short, durationMs: 0 }).toEqual(expected);
      expect(word.exitCode).toBe(0);
    }
  });

  test("the listing names both first; each has its own help", async () => {
    const root = await run(["help"]);
    expect(root.stdout).toContain(
      "\n  help, h        show help for hacopa, a group or a command, as -h or --help does\n  version        print the version, as --version does\n",
    );
    expect(root.stdout).toContain("\n  -h, --help        show help\n");
    expect(root.stdout).toContain('Run "hacopa help <command>" for');
    const help = await run(["help", "help"]);
    expect(help.stdout).toStartWith("Usage: hacopa help [<command>]\n");
    expect(help.stdout).toContain('\nAlso "hacopa h".\n');
    const helpJson = JSON.parse((await run(["help", "help", "--json"])).stdout);
    expect(helpJson).toMatchObject({ command: "help", alias: "h" });
    const version = JSON.parse((await run(["help", "version", "--json"])).stdout);
    expect(version).toMatchObject({ command: "version", usage: "hacopa version", args: [] });
  });

  test("help over an unknown command, and version with an argument, are usage errors", async () => {
    const unknown = await run(["help", "nope", "--json"]);
    expect(unknown.exitCode).toBe(2);
    expect(errorOf(unknown.stderr)).toMatchObject({ code: "usage", details: { command: "nope" } });
    const extra = await run(["version", "now", "--json"]);
    expect(extra.exitCode).toBe(2);
    expect(errorOf(extra.stderr)).toMatchObject({ code: "usage", details: { argument: "now" } });
  });
});

describe("usage errors", () => {
  test("an unknown command exits 2 and names the command", async () => {
    const human = await run(["nope"]);
    expect(human).toMatchObject({ exitCode: 2, stdout: "" });
    expect(human.stderr).toBe('hacopa: unknown command "nope"; see "hacopa --help"\n');
    expect(human.command).toBeUndefined();

    const json = await run(["nope", "--json"]);
    expect(json).toMatchObject({ exitCode: 2, stdout: "" });
    expect(errorOf(json.stderr)).toEqual({
      code: "usage",
      message: 'unknown command "nope"; see "hacopa --help"',
      details: { command: "nope" },
    });
  });

  test("an unknown flag exits 2 and names the flag", async () => {
    const result = await run(["--json", "sample", "show", "1", "--bogus"]);
    expect(result).toMatchObject({ exitCode: 2, stdout: "" });
    expect(errorOf(result.stderr)).toMatchObject({
      code: "usage",
      message: 'unknown flag "--bogus"; see "hacopa sample show --help"',
    });
  });

  test("a parse error before --json is still reported as JSON", async () => {
    const result = await run(["--bogus", "--json"]);
    expect(errorOf(result.stderr).code).toBe("usage");
  });

  test("a group with no command exits 2", async () => {
    expect((await run(["sample"])).exitCode).toBe(2);
  });

  test("a missing argument exits 2", async () => {
    const result = await run(["sample", "show", "--json"]);
    expect(result.exitCode).toBe(2);
    expect(errorOf(result.stderr).details).toEqual({ argument: "id" });
  });

  test("check, needsProject and run know the command's path", async () => {
    const seen: (readonly string[])[] = [];
    const note = (line: CallLine) => {
      seen.push(line.commandPath);
      return false;
    };
    const command: CommandSpec = {
      name: "sample deep show",
      summary: "show a sample",
      check: (line) => {
        note(line);
      },
      needsProject: note,
      run: (call) => {
        note(call);
        return { value: {} };
      },
    };
    await run(["--json", "sample", "deep", "show"], { commands: [command] });
    expect(seen).toEqual(Array(3).fill(["sample", "deep", "show"]));
  });
});

describe("output", () => {
  test("a command gets its arguments, flags and context", async () => {
    const create = await run([
      "sample",
      "create",
      "--title",
      "First",
      "--tag",
      "a",
      "--tag",
      "b",
      "--top",
      "--json",
    ]);
    expect(create.exitCode).toBe(0);
    expect(create.command).toBe("sample create");
    expect(JSON.parse(create.stdout)).toEqual({
      title: "First",
      description: null,
      note: null,
      status: null,
      tags: ["a", "b"],
      top: true,
    });

    const context = await run(["context", "--project", "demo", "--debug", "--json"]);
    expect(JSON.parse(context.stdout)).toEqual({
      cwd: "/work/here",
      home: process.env.HACOPA_HOME ?? null,
      project: "demo",
      debug: true,
    });

    const rename = await run(["sample", "rename", "In progress", "Doing", "--json"]);
    expect(JSON.parse(rename.stdout)).toEqual({ from: "In progress", to: "Doing" });
  });

  test("--json writes exactly one document and a newline", async () => {
    const result = await run(["sample", "show", "7", "--json"]);
    expect(result.stdout).toBe('{"id":"7"}\n');
  });

  test("human output prints the text form", async () => {
    expect((await run(["sample", "show", "7"])).stdout).toBe("ticket 7\n");
  });

  test("without a text form, human output is indented JSON", async () => {
    const result = await run(["sample", "rename", "a", "b"]);
    expect(result.stdout).toBe('{\n  "from": "a",\n  "to": "b"\n}\n');
  });

  test("human output holds no escape sequence", async () => {
    const result = await run(["echo", `before${OSC52}${ESC}[31mred${ESC}[0m\x9b2Jafter`]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("beforeredafter\n");
    expect(result.stdout).not.toContain(ESC);
  });

  test("JSON output escapes every control character", async () => {
    const text = `${OSC52}\x9b2J\x7f\u0085`;
    const result = await run(["echo", text, "--json"]);
    expect(result.stdout).toBe('{"text":"\\u001b]52;c;aGk=\\u0007\\u009b2J\\u007f\\u0085"}\n');
    expect(JSON.parse(result.stdout)).toEqual({ text });
  });

  test("encodeJson escapes DEL and C1 only inside strings", () => {
    expect(encodeJson({ "\x9b": ["\x7f", 1, null] })).toBe('{"\\u009b":["\\u007f",1,null]}\n');
  });
});

describe("command errors", () => {
  test("a HacopaError with --json: one object on stderr, nothing on stdout, exit 1", async () => {
    const result = await run(["fail", "--json"]);
    expect(result).toMatchObject({ exitCode: 1, stdout: "" });
    expect(errorOf(result.stderr)).toEqual({
      code: "not-found",
      message: "no ticket 7",
      details: { id: 7 },
    });
  });

  test("a HacopaError without --json is one readable line", async () => {
    const result = await run(["fail"]);
    expect(result).toMatchObject({ exitCode: 1, stdout: "", stderr: "hacopa: no ticket 7\n" });
  });

  test("any other error is unexpected, exits 1, and leaves its message out", async () => {
    for (const argv of [["crash"], ["crash", "--json"]]) {
      const result = await run(argv);
      expect(result).toMatchObject({ exitCode: 1, stdout: "" });
      expect(result.stderr).not.toContain("ZZMARKER");
    }
    const json = await run(["crash", "--json"]);
    expect(errorOf(json.stderr).code).toBe("unexpected");
  });

  test("an error message prints with no escape sequence and on one line", async () => {
    const result = await run([`no${ESC}[2J\npe`]);
    expect(result.stderr).toBe('hacopa: unknown command "no pe"; see "hacopa --help"\n');
  });

  test("a value that cannot become JSON is unexpected and writes nothing to stdout", async () => {
    const result = await run(["loop", "--json"], {
      commands: [
        {
          name: "loop",
          summary: "return a value with a cycle",
          run: () => {
            const value: { self?: object } = {};
            value.self = value;
            return { value };
          },
        },
      ],
    });
    expect(result).toMatchObject({ exitCode: 1, stdout: "" });
    expect(errorOf(result.stderr).code).toBe("unexpected");
  });

  test("a malformed registry is unexpected", async () => {
    const twice = { name: "init", summary: "", run: () => ({ value: {} }) };
    const result = await run(["init"], { commands: [twice, twice] });
    expect(result.exitCode).toBe(1);
  });

  test("a needsProject command with no project fails with no-project", async () => {
    const place = { home: freshHome(), cwd: workFolder() };
    const json = await run(["where", "--json"], place);
    expect(json).toMatchObject({ exitCode: 1, stdout: "" });
    expect(errorOf(json.stderr)).toMatchObject({ code: "no-project", details: { projects: [] } });
    const human = await run(["where"], place);
    expect(human).toMatchObject({ exitCode: 1, stdout: "" });
    expect(human.stderr).toMatch(/^hacopa: [^\n]+\n$/);
  });

  test("a needsProject command on a newer database schema fails with schema-version", async () => {
    const place = await newerSchemaProject();
    const json = await run(["where", "--json"], place);
    expect(json).toMatchObject({ exitCode: 1, stdout: "" });
    expect(errorOf(json.stderr)).toMatchObject({ code: "schema-version" });
    const human = await run(["where"], place);
    expect(human).toMatchObject({ exitCode: 1, stdout: "" });
    expect(human.stderr).toMatch(/^hacopa: [^\n]+\n$/);
  });
});

describe("body from stdin", () => {
  test("a body flag given - reads stdin exactly", async () => {
    const body = "\uFEFFBody\r\nline 2\n\n";
    const result = await run(["sample", "create", "--title", "t", "--description", "-", "--json"], {
      stdin: body,
    });
    expect(JSON.parse(result.stdout).description).toBe(body);
  });

  test("a body flag given text keeps the text, and stdin is not read", async () => {
    const result = await run(["sample", "create", "--title", "t", "--description=-x", "--json"], {
      stdin: "unused",
    });
    expect(JSON.parse(result.stdout).description).toBe("-x");
  });

  test("a flag that is not a body flag keeps -", async () => {
    const result = await run(["sample", "create", "--title", "-", "--json"], { stdin: "unused" });
    expect(JSON.parse(result.stdout).title).toBe("-");
  });

  test("two body flags given - are a usage error", async () => {
    const result = await run(
      ["sample", "create", "--title", "t", "--description", "-", "--note", "-", "--json"],
      { stdin: "x" },
    );
    expect(result).toMatchObject({ exitCode: 2, stdout: "" });
    expect(errorOf(result.stderr)).toMatchObject({
      code: "usage",
      details: { flags: ["--description", "--note"] },
    });
  });

  test("a body that is not UTF-8 is a validation error", async () => {
    const result = await run(["sample", "create", "--title", "t", "--description", "-", "--json"], {
      stdin: new Uint8Array([0x61, 0xff, 0x62]),
    });
    expect(result.exitCode).toBe(1);
    expect(errorOf(result.stderr)).toMatchObject({
      code: "validation",
      details: { rule: "body-utf8" },
    });
  });
});

test("the outcome carries the command, the exit code and the duration", async () => {
  const result = await run(["sample", "show", "1"]);
  expect(result.command).toBe("sample show");
  expect(result.exitCode).toBe(0);
  expect(result.durationMs).toBeGreaterThanOrEqual(0);
});
