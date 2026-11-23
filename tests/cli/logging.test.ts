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

describe("--debug", () => {
  const probe: CommandSpec = {
    name: "probe",
    summary: "write a debug line",
    run: (call) => {
      call.log.debug("test.probe", { command: commandName("probe") });
      return { value: {} };
    },
  };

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

  test("from the settings commands, values never reach the log folder", async () => {
    const home = freshHome();
    const commands = ALL_COMMANDS;
    const folder = workFolder();
    await run(["init", "--name", "demo"], { home, commands, cwd: folder });
    await run(["settings", "set", "logLevel", "debug"], { home, commands, cwd: folder });
    const lines: string[][] = [
      ["settings", "set", "name", "ZZMARKER", "--scope", "user"],
      ["settings", "set", "theme", "ZZMARKER", "--scope", "user"],
      ["settings", "set", "keyBindings", '{"ZZMARKER":["ZZMARKER"]}'],
      ["settings", "set", "logLevel", "ZZMARKER"],
      ["settings", "set", "theme", "ZZMARKER", "--scope", "project"],
      ["settings", "set", "name", "ZZMARKER", "--scope", "project"],
      ["settings", "set", "name", "ZZMARKER-again", "--scope", "project", "--project", "ZZMARKER"],
      ["settings", "set", "name", "ZZMARKER", "--scope", "project"],
      ["settings", "get", "ZZMARKER"],
      ["settings", "get", "name", "--scope", "ZZMARKER"],
      ["settings", "list"],
    ];
    for (const extra of [[], ["--debug"], ["--json"]]) {
      for (const line of lines) await run([...line, ...extra], { home, commands, cwd: folder });
    }
    await spawn(ENTRY_WITH_TEST_COMMANDS, ["settings", "list", "--project", "ZZMARKER"], home);
    const logged = logLines(home);
    expect(registryOf(home).projects.map((p) => p.name)).toEqual(["ZZMARKER"]);
    expect(logged.filter((line) => line.event === "cli.call")).toHaveLength(36);
    const logs = join(home, "logs");
    for (const name of readdirSync(logs)) {
      expect(readFileSync(join(logs, name)).includes("ZZMARKER")).toBe(false);
    }
  });
});
