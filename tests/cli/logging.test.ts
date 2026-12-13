import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { CommandSpec } from "../../src/cli/registry.ts";
import { commandName, logFileName } from "../../src/log/logger.ts";
import { registryOf, workFolder } from "../workspace.ts";
import { ALL_COMMANDS, run, TEST_COMMANDS } from "./harness.ts";
import { expectOutcome, loggedText, newProject } from "./project-calls.ts";

const MAIN = join(import.meta.dir, "../../src/main.ts");
const ENTRY_WITH_TEST_COMMANDS = join(import.meta.dir, "entry.ts");
const DAY_MS = 86_400_000;

function freshHome(): string {
  const home = process.env.HACOPA_HOME;
  if (home === undefined) throw new Error("tests/preload.ts sets HACOPA_HOME");
  return mkdtempSync(join(home, "cli-log-"));
}

function todayFile(home: string): string {
  return join(home, "logs", logFileName(new Date()));
}

function logLines(home: string): Record<string, unknown>[] {
  const path = todayFile(home);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line));
}

async function spawn(script: string, argv: string[], home: string) {
  const child = Bun.spawn([process.execPath, script, ...argv], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, HACOPA_HOME: home },
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, exitCode, pid: child.pid };
}

describe("the call line", () => {
  test("hacopa --version adds one line with the command, a duration, exit code 0, the pid and cli", async () => {
    const home = freshHome();
    await spawn(MAIN, ["--version"], home);
    const before = logLines(home).length;
    const result = await spawn(MAIN, ["--version"], home);
    expect(result.exitCode).toBe(0);
    const lines = logLines(home);
    expect(lines).toHaveLength(before + 1);
    const line = lines.at(-1);
    expect(line).toMatchObject({
      level: "info",
      pid: result.pid,
      front: "cli",
      project: null,
      event: "cli.call",
      command: "version",
      exitCode: 0,
    });
    expect(typeof line?.durationMs).toBe("number");
  });

  test("help logs as help, and a command by its path", async () => {
    const home = freshHome();
    await run(["--help"], { home });
    await run(["sample", "show", "7"], { home });
    expect(logLines(home).map((line) => line.command)).toEqual(["help", "sample show"]);
  });

  test("a line with no command logs as help with its usage code", async () => {
    const home = freshHome();
    await run([], { home });
    expect(logLines(home)).toMatchObject([{ command: "help", exitCode: 2, code: "usage" }]);
  });

  test("a failed call logs its exit code and error code", async () => {
    const home = freshHome();
    await run(["fail"], { home });
    expect(logLines(home)).toMatchObject([{ command: "fail", exitCode: 1, code: "not-found" }]);
  });

  test("an unknown command logs a null command, never the word typed", async () => {
    const home = freshHome();
    const result = await run(["nope"], { home });
    expect(result.exitCode).toBe(2);
    expect(logLines(home)).toMatchObject([{ command: null, exitCode: 2, code: "usage" }]);
  });

  test("a data folder that cannot be resolved does not fail the call", async () => {
    const result = await run(["--version"], { home: "relative/home" });
    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
  });

  test("the call that creates the day's file prunes the days past retention", async () => {
    const home = freshHome();
    const folder = join(home, "logs");
    const old = logFileName(new Date(Date.now() - 30 * DAY_MS));
    mkdirSync(folder);
    writeFileSync(join(folder, old), "");
    await run(["--version"], { home });
    expect(readdirSync(folder)).toEqual([logFileName(new Date())]);
    writeFileSync(join(folder, old), "");
    await run(["--version"], { home });
    expect(readdirSync(folder)).toContain(old);
  });
});

const probe: CommandSpec = {
  name: "probe",
  summary: "write a debug line",
  run: (call) => {
    call.log.debug("test.probe", { command: commandName("probe") });
    return { value: {} };
  },
};

describe("HACOPA_LOG_LEVEL", () => {
  const commands = [...TEST_COMMANDS, probe];
  const events = (home: string) => logLines(home).map((line) => line.event);

  test("set to debug, a call writes debug lines and mirrors nothing", async () => {
    const home = freshHome();
    const probed = await run(["probe"], { home, commands, env: { HACOPA_LOG_LEVEL: "debug" } });
    expect(probed.stderr).toBe("");
    expect(events(home)).toEqual(["test.probe", "cli.call"]);
  });

  test("set to error, an info line is not written; --debug still writes debug lines", async () => {
    const home = freshHome();
    const env = { HACOPA_LOG_LEVEL: "error" };
    await run(["probe"], { home, commands, env });
    expect(events(home)).toEqual([]);
    await run(["probe", "--debug"], { home, commands, env });
    expect(events(home)).toEqual(["test.probe", "cli.call"]);
  });

  test("unset or empty, the level is info", async () => {
    const home = freshHome();
    await run(["probe"], { home, commands });
    await run(["probe"], { home, commands, env: { HACOPA_LOG_LEVEL: "" } });
    expect(events(home)).toEqual(["cli.call", "cli.call"]);
  });

  test("an unknown level fails a command with validation, but not version or help", async () => {
    const home = freshHome();
    const env = { HACOPA_LOG_LEVEL: "verbose" };
    const failed = await run(["probe", "--json"], { home, commands, env });
    expect(failed.exitCode).toBe(1);
    expect(JSON.parse(failed.stderr).error).toMatchObject({
      code: "validation",
      message: "HACOPA_LOG_LEVEL is one of error, warn, info, debug",
      details: { rule: "log-level", levels: ["error", "warn", "info", "debug"] },
    });
    expect((await run(["--version"], { home, commands, env })).exitCode).toBe(0);
    expect((await run(["--help"], { home, commands, env })).exitCode).toBe(0);
    expect((await run(["version"], { home, commands, env })).exitCode).toBe(0);
    expect((await run(["help", "probe"], { home, commands, env })).exitCode).toBe(0);
  });
});

describe("--debug", () => {
  test("raises the level to debug and mirrors the lines to stderr", async () => {
    const home = freshHome();
    const commands = [...TEST_COMMANDS, probe];
    const quiet = await run(["probe"], { home, commands });
    expect(quiet.stderr).toBe("");
    expect(logLines(home).map((line) => line.event)).toEqual(["cli.call"]);
    const loud = await run(["probe", "--debug"], { home, commands });
    const mirrored = loud.stderr.trimEnd().split("\n");
    expect(mirrored.map((line) => JSON.parse(line).event)).toEqual(["test.probe", "cli.call"]);
    expect(logLines(home).map((line) => line.event)).toEqual([
      "cli.call",
      "test.probe",
      "cli.call",
    ]);
  });

  test("with --json, stderr has the log lines and stdout is one JSON document", async () => {
    const home = freshHome();
    const result = await spawn(ENTRY_WITH_TEST_COMMANDS, ["echo", "hi", "--debug", "--json"], home);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ text: "hi" });
    const mirrored = result.stderr.trimEnd().split("\n");
    expect(mirrored.length).toBeGreaterThan(0);
    for (const line of mirrored) {
      expect(JSON.parse(line)).toMatchObject({ pid: result.pid, front: "cli" });
    }
    expect(mirrored.map((line) => JSON.parse(line).event)).toContain("cli.call");
  });
});

describe("an uncaught error", () => {
  test("prints one stderr line with the log path, exits 1 and logs the stack", async () => {
    const home = freshHome();
    const result = await run(["crash"], { home });
    expect(result).toMatchObject({ exitCode: 1, stdout: "" });
    expect(result.stderr).toBe(
      `hacopa: an unexpected error stopped the command; see ${todayFile(home)}\n`,
    );
    const [error, call] = logLines(home);
    expect(error).toMatchObject({ level: "error", event: "cli.unexpected", command: "crash" });
    expect(String(error?.stack)).toContain("logging.test.ts");
    expect(String(error?.stack)).toMatch(/\n\s+at /);
    expect(call).toMatchObject({ event: "cli.call", exitCode: 1, code: "unexpected" });
  });

  test("with --json, the error has code unexpected and the path in details", async () => {
    const home = freshHome();
    const result = await run(["crash", "--json"], { home });
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe("");
    expect(JSON.parse(result.stderr).error).toEqual({
      code: "unexpected",
      message: `an unexpected error stopped the command; see ${todayFile(home)}`,
      details: { logFile: todayFile(home) },
    });
  });

  test("from the process entry, exits 1 with one stderr line", async () => {
    const home = freshHome();
    const result = await spawn(ENTRY_WITH_TEST_COMMANDS, ["crash"], home);
    expect(result.exitCode).toBe(1);
    expect(result.stderr.trimEnd().split("\n")).toEqual([
      `hacopa: an unexpected error stopped the command; see ${todayFile(home)}`,
    ]);
  });
});

describe("argument values", () => {
  const crashLines: CommandSpec = {
    name: "crash-lines",
    summary: "throw an error whose message spans several lines",
    run: () => {
      throw new Error("ZZMARKER one\n    at fake (ZZMARKER.ts:1:1)\nZZMARKER three");
    },
  };

  test("never reach the log folder, at info and at debug", async () => {
    const home = freshHome();
    const commands = [...TEST_COMMANDS, crashLines];
    const lines: string[][] = [
      ["crash"],
      ["crash-lines"],
      ["echo", "ZZMARKER"],
      ["context", "--project", "ZZMARKER"],
      ["sample", "create", "--title", "ZZMARKER", "--tag", "ZZMARKER", "--description", "-"],
      ["sample", "show", "ZZMARKER", "--project=ZZMARKER"],
      ["ZZMARKER"],
      ["echo", "--ZZMARKER"],
    ];
    for (const extra of [[], ["--debug"], ["--json"], ["--debug", "--json"]]) {
      for (const line of lines) {
        await run([...line, ...extra], { home, commands, stdin: "ZZMARKER body" });
      }
    }
    await spawn(ENTRY_WITH_TEST_COMMANDS, ["echo", "ZZMARKER", "--debug"], home);
    await spawn(ENTRY_WITH_TEST_COMMANDS, ["context", "--project", "ZZMARKER"], home);
    await spawn(ENTRY_WITH_TEST_COMMANDS, ["crash", "--project", "ZZMARKER", "--debug"], home);
    const folder = join(home, "logs");
    const logged = logLines(home);
    expect(logged.filter((line) => line.event === "cli.call")).toHaveLength(35);
    expect(logged.filter((line) => line.event === "cli.unexpected")).toHaveLength(9);
    for (const name of readdirSync(folder)) {
      expect(readFileSync(join(folder, name)).includes("ZZMARKER")).toBe(false);
    }
  });

  test("from init, --link, --project and lookup never reach the log folder", async () => {
    const home = freshHome();
    const commands = ALL_COMMANDS;
    const folder = workFolder("ZZMARKER folder");
    const other = workFolder("ZZMARKER other");
    const empty = workFolder("ZZMARKER empty");
    const lines: [string[], string][] = [
      [["init", "--name", "ZZMARKER"], folder],
      [["init", "--name", "ZZMARKER"], other],
      [["init", "--link", "ZZMARKER"], other],
      [["init", "--link", "ZZMARKER-none"], empty],
      [["where"], folder],
      [["where"], empty],
      [["where", "--project", "ZZMARKER"], empty],
      [["where", "--project", "ZZMARKER-none"], empty],
      [["project", "list"], empty],
      [["init"], folder],
    ];
    for (const extra of [[], ["--debug"], ["--json"]]) {
      for (const [line, cwd] of lines) await run([...line, ...extra], { home, commands, cwd });
    }
    await spawn(ENTRY_WITH_TEST_COMMANDS, ["where", "--project", "ZZMARKER", "--debug"], home);
    const logged = logLines(home);
    const [project] = registryOf(home).projects;
    expect(logged.filter((line) => line.event === "cli.call")).toHaveLength(31);
    expect(logged.filter((line) => line.project === project?.id).length).toBeGreaterThan(0);
    const logs = join(home, "logs");
    for (const name of readdirSync(logs)) {
      expect(readFileSync(join(logs, name)).includes("ZZMARKER")).toBe(false);
    }
  });

  test("never reach the log folder across all entity commands, on success or failure", async () => {
    const place = await newProject();
    const calls: readonly [readonly string[], Parameters<typeof expectOutcome>[1], string?][] = [
      // Statuses
      [["status", "add", "ZZMARKER-status", "--category", "started"], null],
      [["status", "add", "ZZMARKER-bad", "--category", "ZZMARKER"], "validation"],
      [["status", "rename", "ZZMARKER-status", "ZZMARKER-status2"], null],
      [["status", "move", "ZZMARKER-status2", "--before", "ZZMARKER-none"], "validation"],
      [["status", "move", "ZZMARKER-status2", "--after", "To do"], null],
      [["status", "default", "ZZMARKER-status2"], null],
      [["status", "default", "To do"], null],
      [["status", "list"], null],
      [["status", "remove", "ZZMARKER-status2", "--move-to", "ZZMARKER-none"], "validation"],
      [["status", "remove", "ZZMARKER-status2", "--move-to", "Done"], null],

      // Milestones
      [
        ["milestone", "create", "ZZMARKER-ms", "--date", "2027-01-01", "--description", "-"],
        null,
        "ZZMARKER ms body",
      ],
      [["milestone", "create", "ZZMARKER-bad", "--date", "ZZMARKER"], "validation"],
      [["milestone", "show", "ZZMARKER-ms"], null],
      [["milestone", "show", "1"], null],
      [["milestone", "show", "ZZMARKER-none"], "not-found"],
      [["milestone", "rename", "1", "ZZMARKER-ms2"], null],
      [["milestone", "rename", "ZZMARKER-none", "x"], "usage"],
      [["milestone", "rename", "9", "x"], "not-found"],
      [["milestone", "describe", "1", "-"], null, "ZZMARKER ms desc"],
      [["milestone", "date", "1", ""], null],
      [["milestone", "move", "1", "--before", "ZZMARKER-none"], "validation"],
      [["milestone", "list"], null],

      // Tickets
      [
        [
          "ticket",
          "create",
          "--title",
          "ZZMARKER title",
          "--description",
          "-",
          "--tag",
          "ZZMARKER-tag",
          "--assignee",
          "ZZMARKER-who",
          "--milestone",
          "ZZMARKER-ms2",
        ],
        null,
        "ZZMARKER body",
      ],
      [["ticket", "show", "1"], null],
      [
        [
          "ticket",
          "list",
          "--tag",
          "ZZMARKER-tag",
          "--assignee",
          "ZZMARKER-who",
          "--milestone",
          "ZZMARKER-ms2",
        ],
        null,
      ],
      [
        [
          "ticket",
          "update",
          "1",
          "--title",
          "ZZMARKER updated",
          "--description",
          "-",
          "--add-tag",
          "ZZMARKER-tag2",
          "--remove-tag",
          "ZZMARKER-tag",
          "--assignee",
          "ZZMARKER-who2",
        ],
        null,
        "ZZMARKER new body",
      ],
      [["ticket", "move", "1", "--top"], null],
      [["ticket", "show", "ZZMARKER"], "not-found"],
      [["ticket", "create", "--title", "T", "--status", "ZZMARKER"], "validation"],
      [["ticket", "create", "--title", "T", "--milestone", "ZZMARKER-none"], "validation"],
      [["ticket", "create", "--title", "T", "--depends-on", "ZZMARKER"], "usage"],
      [["ticket", "update", "1", "--title", "ZZMARKER\x07"], "validation"],
      [["ticket", "update", "1", "--if-match", "ZZMARKER", "--title", "T"], "validation"],
      [["ticket", "move", "1", "--before", "ZZMARKER"], "usage"],

      // Tags
      [["tag", "list"], null],
      [["tag", "rename", "ZZMARKER-tag2", "ZZMARKER-tag3"], null],
      [["tag", "rename", "ZZMARKER-none", "x"], "not-found"],
      [["tag", "rename", "ZZMARKER-tag3", "ZZMARKER\x07"], "validation"],
      [["tag", "delete", "ZZMARKER-none"], "not-found"],
      [["tag", "delete", "ZZMARKER-tag3"], null],

      // Plans
      [
        [
          "plan",
          "create",
          "ZZMARKER-plan",
          "--filter",
          'milestone = "ZZMARKER-ms2" or tag = "ZZMARKER-tag"',
          "--description",
          "-",
        ],
        null,
        "ZZMARKER plan desc",
      ],
      [["plan", "create", "ZZMARKER-bad", "--filter", 'milestone = "ZZMARKER-none"'], "validation"],
      [["plan", "create", "ZZMARKER-bad", "--filter", "ZZMARKER = 1"], "validation"],
      [["plan", "open", "ZZMARKER-plan"], null],
      [["plan", "open", "ZZMARKER-none"], "not-found"],
      [["plan", "update", "1", "--lanes", "assignee"], null],
      [["plan", "trace", "ZZMARKER-plan", "1"], null],
      [["plan", "rename", "1", "ZZMARKER-plan2"], null],
      [["plan", "rename", "ZZMARKER-none", "x"], "usage"],
      [["plan", "rename", "9", "x"], "not-found"],
      [["plan", "list"], null],
      [["plan", "delete", "1"], null],

      // Folders
      [["page-folder", "create", "ZZMARKER-dir/inner"], null],
      [["page-folder", "create", "ZZMARKER-dir//bad"], "validation"],
      [["page-folder", "create", "zzmarker-DIR/INNER"], "name-taken"],
      [["page-folder", "list"], null],
      [["page-folder", "rename", "2", "ZZMARKER-sub"], null],
      [["page-folder", "rename", "ZZMARKER-none", "x"], "usage"],
      [["page-folder", "rename", "9", "x"], "not-found"],
      [["page-folder", "move", "2", "--folder", ""], null],
      [["page-folder", "move", "1", "--folder", "ZZMARKER-sub"], null],
      [["page-folder", "move", "2", "--folder", "ZZMARKER-none"], "validation"],

      // Pages
      [
        ["page", "create", "ZZMARKER page", "--folder", "ZZMARKER-sub", "--body", "-"],
        null,
        "Find ZZMARKER quote here.\n",
      ],
      [["page", "create", "ZZMARKER\x07"], "validation"],
      [["page", "show", "zzmarker-SUB/zzmarker PAGE"], null],
      [["page", "show", "zzmarker PAGE"], "not-found"],
      [["page", "show", "ZZMARKER-none"], "not-found"],
      [["page", "list", "--folder", "ZZMARKER-sub"], null],
      [["page", "update", "1", "--body", "-"], null, "Find ZZMARKER quote updated.\n"],
      [["page", "update", "1", "--body", "ZZMARKER", "--if-match", "ZZMARKER"], "validation"],
      [
        ["page", "update", "1", "--body", "-", "--if-match", "AAAAAA"],
        "conflict",
        "ZZMARKER lost body",
      ],
      [["page", "update", "ZZMARKER page", "--body", "x"], "usage"],
      [["page", "rename", "1", "ZZMARKER renamed"], null],
      [["page", "move", "1", "--folder", ""], null],
      [["page", "move", "1", "--folder", "ZZMARKER-none"], "validation"],
      [["page", "check", "ZZMARKER renamed"], null],

      // Comments (page threads and ticket comments)
      [
        [
          "page-comment",
          "create",
          "ZZMARKER renamed",
          "--quote",
          "ZZMARKER quote",
          "--body",
          "-",
          "--author",
          "ZZMARKER author",
        ],
        null,
        "ZZMARKER comment body",
      ],
      [["page-comment", "list", "--page", "ZZMARKER renamed"], null],
      [["page-comment", "list", "--page", "ZZMARKER-missing"], "not-found"],
      [["page-comment", "list", "--status", "ZZMARKER"], "validation"],
      [["page-comment", "show", "1"], null],
      [["page-comment", "show", "ZZMARKER"], "usage"],
      [
        [
          "page-comment",
          "create",
          "ZZMARKER renamed",
          "--quote",
          "ZZMARKER-missing",
          "--body",
          "-",
        ],
        "validation",
        "ZZMARKER failing body",
      ],
      [
        ["page-comment", "reply", "1", "--body", "-", "--author", "ZZMARKER reply-author"],
        null,
        "ZZMARKER reply body",
      ],
      [["page-comment", "resolve", "1"], null],
      [["page-comment", "reopen", "1"], null],
      [["page-comment", "delete", "1"], null],
      [
        ["ticket", "comment", "add", "1", "--body", "-", "--author", "ZZMARKER ticket-author"],
        null,
        "ZZMARKER ticket body",
      ],
      [
        ["ticket", "comment", "add", "1", "--body", "-", "--author", "ZZMARKER\x07bad"],
        "validation",
        "ZZMARKER failing body",
      ],
      [["ticket", "comment", "list", "1"], null],
      [["ticket", "comment", "delete", "1"], null],

      // Deletes
      [["page", "delete", "1"], null],
      [["page-folder", "delete", "2"], null],
      [["ticket", "delete", "1"], null],
      [["milestone", "delete", "1"], null],

      // Settings
      [["settings", "set", "name", "ZZMARKER-user", "--scope", "user"], null],
      [["settings", "set", "name", "ZZMARKER-proj", "--scope", "project"], null],
      [["settings", "get", "name", "--scope", "user"], null],
      [["settings", "list"], null],
      [["settings", "set", "theme", "ZZMARKER", "--scope", "user"], "validation"],
      [["settings", "set", "keyBindings", '{"ZZMARKER":["ZZMARKER"]}'], null],
      [["settings", "set", "keyBindings", '{"ZZMARKER":"ZZMARKER"}'], "validation"],
      [["settings", "set", "icons", "ZZMARKER"], "validation"],
      [["settings", "get", "ZZMARKER"], "not-found"],
      [["settings", "get", "name", "--scope", "ZZMARKER"], "validation"],
    ];

    for (const [argv, code, stdin] of calls) {
      await expectOutcome([...argv, "--debug", "--json"], code, place, stdin);
    }

    const logged = loggedText(place.home);
    for (const command of [
      "status remove",
      "milestone delete",
      "ticket update",
      "tag rename",
      "plan delete",
      "page-folder move",
      "page update",
      "page-comment create",
      "ticket comment add",
      "settings set",
    ]) {
      expect(logged).toContain(`"command":"${command}"`);
    }
    expect(logged.toLowerCase()).not.toContain("zzmarker");
  });
});
