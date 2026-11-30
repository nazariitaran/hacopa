import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isProjectId, type ProjectId } from "../../src/core/ids.ts";
import { commandName, createLogger } from "../../src/log/logger.ts";
import { logFolder, readLog } from "../../src/service/logs.ts";
import { freshHome } from "../workspace.ts";

function projectId(): ProjectId {
  const id = Bun.randomUUIDv7();
  if (!isProjectId(id)) throw new Error("expected a project id");
  return id;
}

describe("service/logs", () => {
  test("logFolder returns the logs folder inside HACOPA_HOME and readLog returns empty when missing", () => {
    const home = freshHome();
    const env = { HACOPA_HOME: home };
    expect(logFolder(env)).toBe(join(home, "logs"));
    expect(readLog(env, { level: "debug" })).toEqual([]);
  });

  test("readLog reads days in chronological order and filters by level and project", () => {
    const env = { HACOPA_HOME: freshHome() };
    const folder = logFolder(env);
    const p1 = projectId();
    const p2 = projectId();

    const day1 = createLogger({
      folder,
      front: "cli",
      level: "debug",
      clock: () => new Date("2026-11-20T10:00:00.000Z"),
    });
    day1.setProject(p1);
    day1.debug("cli.parse", { words: 2 });
    day1.info("cli.call", { command: commandName("ticket list"), exitCode: 0 });
    day1.warn("cli.warn", { code: "not-found" });

    const day2 = createLogger({
      folder,
      front: "tui",
      level: "debug",
      clock: () => new Date("2026-11-21T10:00:00.000Z"),
    });
    day2.setProject(p2);
    day2.error("tui.crash", { code: "unexpected" });
    day2.setProject(null);
    day2.info("tui.exit", { signal: "SIGINT" });

    // Non-log files are ignored.
    writeFileSync(join(folder, "notes.txt"), '{"not":"a log"}\n');

    expect(readLog(env, { level: "debug" }).map((line) => line.event)).toEqual([
      "cli.parse",
      "cli.call",
      "cli.warn",
      "tui.crash",
      "tui.exit",
    ]);
    expect(readLog(env, { level: "info" }).map((line) => line.event)).toEqual([
      "cli.call",
      "cli.warn",
      "tui.crash",
      "tui.exit",
    ]);
    expect(readLog(env, { level: "warn" }).map((line) => line.event)).toEqual([
      "cli.warn",
      "tui.crash",
    ]);
    expect(readLog(env, { level: "error" }).map((line) => line.event)).toEqual(["tui.crash"]);

    expect(readLog(env, { level: "debug", project: p1 }).map((line) => line.event)).toEqual([
      "cli.parse",
      "cli.call",
      "cli.warn",
    ]);
    expect(readLog(env, { level: "debug", project: p2 }).map((line) => line.event)).toEqual([
      "tui.crash",
    ]);
  });

  test("readLog skips malformed JSON and lines with missing or invalid required fields", () => {
    const env = { HACOPA_HOME: freshHome() };
    const folder = logFolder(env);
    mkdirSync(folder, { recursive: true });
    const valid = JSON.stringify({
      time: "2026-11-22T12:00:00.000Z",
      level: "info",
      pid: 123,
      front: "cli",
      project: null,
      event: "cli.call",
    });
    const content = [
      "{not json",
      "[]",
      "null",
      JSON.stringify({
        time: "t",
        level: "bogus",
        pid: 1,
        front: "cli",
        project: null,
        event: "a.b",
      }),
      JSON.stringify({
        time: "t",
        level: "info",
        pid: "nope",
        front: "cli",
        project: null,
        event: "a.b",
      }),
      JSON.stringify({ time: "t", level: "info", pid: 1, front: "cli", project: 42, event: "a.b" }),
      "",
      valid,
      "",
    ].join("\n");
    writeFileSync(join(folder, "2026-11-22.jsonl"), content);

    const lines = readLog(env, { level: "debug" });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ event: "cli.call", pid: 123, front: "cli" });
  });
});
