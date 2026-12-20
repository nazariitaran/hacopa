import { describe, expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { COMMANDS } from "../../src/cli/commands/index.ts";
import { isProjectId, type ProjectId } from "../../src/core/ids.ts";
import { type CommandName, commandName, createLogger, logFileName } from "../../src/log/logger.ts";
import { addProject } from "../../src/store/registry.ts";
import { run as runWith, TEST_COMMANDS } from "./harness.ts";

const ESC = "\x1b";
const DAY_MS = 86_400_000;

function freshHome(): string {
  const home = process.env.HACOPA_HOME;
  if (home === undefined) throw new Error("tests/preload.ts sets HACOPA_HOME");
  return mkdtempSync(join(home, "logs-"));
}

function newId(): ProjectId {
  const id = Bun.randomUUIDv7();
  if (!isProjectId(id)) throw new Error("not a project id");
  return id;
}

function logger(home: string, daysAgo = 0) {
  const now = new Date(Date.now() - daysAgo * DAY_MS);
  return createLogger({
    folder: join(home, "logs"),
    front: "tui",
    level: "debug",
    clock: () => now,
  });
}

function run(home: string, argv: string[]) {
  return runWith(argv, { home, commands: [...COMMANDS, ...TEST_COMMANDS] });
}

async function events(home: string, argv: string[]): Promise<string[]> {
  const result = await run(home, [...argv, "--json"]);
  expect(result.exitCode).toBe(0);
  return JSON.parse(result.stdout).map((line: { event: string }) => line.event);
}

describe("hacopa logs", () => {
  test("prints every kept line oldest first, across day files, including debug by default", async () => {
    const home = freshHome();
    logger(home, 0).info("test.today");
    logger(home, 2).info("test.older");
    logger(home, 1).debug("test.yesterday");
    expect(await events(home, ["logs"])).toEqual(["test.older", "test.yesterday", "test.today"]);
  });

  test("prints a day's moved-aside file before its current one", async () => {
    const home = freshHome();
    const log = logger(home);
    log.info("test.current");
    const moved = join(home, "logs", logFileName(new Date()).replace(".jsonl", ".1.jsonl"));
    appendFileSync(
      moved,
      `${JSON.stringify({ ...JSON.parse(readFileSync(log.file(), "utf8")), event: "test.moved" })}\n`,
    );
    expect(await events(home, ["logs"])).toEqual(["test.moved", "test.current"]);
  });

  test("prints a line readably, with the stack on indented lines", async () => {
    const home = freshHome();
    const log = logger(home);
    log.info("cli.call", { command: commandName("ticket list"), durationMs: 12, exitCode: 0 });
    const error = new Error("boom");
    error.stack = "Error: boom\n    at here (a.ts:1:1)";
    log.logError("cli.unexpected", error);
    const result = await run(home, ["logs"]);
    expect(result.exitCode).toBe(0);
    const pid = process.pid;
    expect(result.stdout).toMatch(
      new RegExp(
        `^\\S+Z info  tui ${pid} - cli\\.call command=ticket list durationMs=12 exitCode=0\n` +
          `\\S+Z error tui ${pid} - cli\\.unexpected\n` +
          "  Error\n      at here \\(a\\.ts:1:1\\)\n$",
      ),
    );
  });

  test("--level warn prints only warn and error lines", async () => {
    const home = freshHome();
    const log = logger(home);
    log.debug("test.debug");
    log.info("test.info");
    log.warn("test.warn");
    log.error("test.error");
    expect(await events(home, ["logs", "--level", "warn"])).toEqual(["test.warn", "test.error"]);
    const human = await run(home, ["logs", "--level", "warn"]);
    const levels = human.stdout
      .trimEnd()
      .split("\n")
      .map((line) => line.split(" ")[1]);
    expect(levels).toEqual(["warn", "error"]);
    const all = await events(home, ["logs", "--level", "debug"]);
    expect(all.filter((event) => event.startsWith("test."))).toHaveLength(4);
  });

  test("an unknown level is a validation error that lists the levels", async () => {
    const result = await run(freshHome(), ["logs", "--level", "loud", "--json"]);
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stderr).error).toMatchObject({
      code: "validation",
      details: { rule: "log-level", levels: ["error", "warn", "info", "debug"] },
    });
  });

  test("--project prints only the lines that carry that project's id", async () => {
    const home = freshHome();
    const a = newId();
    const b = newId();
    addProject({ id: a, name: "a", folders: [] }, { env: { HACOPA_HOME: home } });
    addProject({ id: b, name: "b", folders: [] }, { env: { HACOPA_HOME: home } });
    const log = logger(home);
    log.info("test.none");
    log.setProject(a);
    log.info("test.a");
    log.setProject(b);
    log.info("test.b");
    log.setProject(a);
    log.warn("test.a-again");
    expect(await events(home, ["logs", "--project", "a"])).toEqual(["test.a", "test.a-again"]);
    expect(await events(home, ["logs", "--project", "A", "--level", "warn"])).toEqual([
      "test.a-again",
    ]);
    const human = await run(home, ["logs", "--project", "a"]);
    for (const line of human.stdout.trimEnd().split("\n")) expect(line).toContain(` ${a} `);
  });

  test("--project with an unknown name exits 1 with not-found and lists the names", async () => {
    const home = freshHome();
    addProject({ id: newId(), name: "a", folders: [] }, { env: { HACOPA_HOME: home } });
    const result = await run(home, ["logs", "--project", "nope", "--json"]);
    expect(result).toMatchObject({ exitCode: 1, stdout: "" });
    expect(JSON.parse(result.stderr).error).toMatchObject({
      code: "not-found",
      details: { name: "nope", projects: ["a"] },
    });
  });

  test("its own call line carries no project", async () => {
    const home = freshHome();
    addProject({ id: newId(), name: "a", folders: [] }, { env: { HACOPA_HOME: home } });
    await run(home, ["logs", "--project", "a"]);
    const result = await run(home, ["logs", "--json"]);
    expect(JSON.parse(result.stdout)).toMatchObject([
      { event: "cli.call", command: "logs", project: null },
    ]);
  });

  test("an ESC character in a field prints with no ESC byte", async () => {
    const home = freshHome();
    const log = logger(home);
    log.info("test.escape", { command: `${ESC}[31mred${ESC}]52;c;aGk=\x07` as CommandName });
    log.logConsole("warn", `${ESC}[2Jcleared`);
    const human = await run(home, ["logs"]);
    expect(human.stdout).toContain("command=red");
    expect(human.stdout).toContain("  cleared");
    const json = await run(home, ["logs", "--json"]);
    for (const output of [human.stdout, json.stdout]) {
      expect(output).not.toContain(ESC);
      expect(output).not.toContain("\x07");
    }
    expect(JSON.parse(json.stdout)[0].command).toStartWith(`${ESC}[31m`);
  });

  test("skips a line that does not parse", async () => {
    const home = freshHome();
    const log = logger(home);
    log.info("test.first");
    appendFileSync(log.file(), 'not json\n{"event":"no.fields"}\n');
    log.info("test.second");
    expect(await events(home, ["logs"])).toEqual(["test.first", "test.second"]);
  });

  test("with no log folder prints nothing", async () => {
    const result = await run(freshHome(), ["logs"]);
    expect(result).toMatchObject({ exitCode: 0, stdout: "", stderr: "" });
    expect((await run(freshHome(), ["logs", "--json"])).stdout).toBe("[]\n");
  });

  test("ignores files that are not day files", async () => {
    const home = freshHome();
    logger(home).info("test.kept");
    appendFileSync(join(home, "logs", "notes.txt"), '{"event":"x"}\n');
    appendFileSync(join(home, "logs", `${logFileName(new Date())}.bak`), "junk\n");
    expect(await events(home, ["logs"])).toEqual(["test.kept"]);
  });
});
