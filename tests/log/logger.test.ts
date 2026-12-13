import { describe, expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { HacopaError } from "../../src/core/errors.ts";
import { isProjectId } from "../../src/core/ids.ts";
import { commandName, createLogger, logFileName } from "../../src/log/logger.ts";
import { expectHacopaError } from "../hacopa-error.ts";

const NOW = new Date("2026-11-22T12:00:00.000Z");
const DAY_MS = 86_400_000;
const MiB = 1024 * 1024;
const clock = () => NOW;

function tempFolder(): string {
  const home = process.env.HACOPA_HOME;
  if (home === undefined) throw new Error("tests/preload.ts sets HACOPA_HOME");
  return mkdtempSync(join(home, "log-"));
}

function daysAgo(days: number): string {
  return logFileName(new Date(NOW.getTime() - days * DAY_MS));
}

function movedName(date: Date): string {
  return logFileName(date).replace(".jsonl", ".1.jsonl");
}

function lines(path: string): Record<string, unknown>[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line));
}

function sparseFile(path: string, size: number): void {
  writeFileSync(path, "", { flag: "a" });
  truncateSync(path, size);
}

function logFiles(folder: string): string[] {
  return readdirSync(folder).sort();
}

describe("a log line", () => {
  test("carries the time, level, process id, front end, project and event", () => {
    const folder = tempFolder();
    const logger = createLogger({ folder, front: "cli", clock });
    const id = Bun.randomUUIDv7();
    if (!isProjectId(id)) throw new Error("not a project id");
    logger.info("cli.call", { command: commandName("ticket list"), durationMs: 12, exitCode: 0 });
    logger.setProject(id);
    logger.warn("cli.call", { code: "not-found" });
    expect(lines(logger.file())).toEqual([
      {
        time: NOW.toISOString(),
        level: "info",
        pid: process.pid,
        front: "cli",
        project: null,
        event: "cli.call",
        command: "ticket list",
        durationMs: 12,
        exitCode: 0,
      },
      {
        time: NOW.toISOString(),
        level: "warn",
        pid: process.pid,
        front: "cli",
        project: id,
        event: "cli.call",
        code: "not-found",
      },
    ]);
  });

  test("goes to a file named by the UTC date", () => {
    const folder = tempFolder();
    const late = new Date("2026-11-22T23:30:00.000-05:00");
    const logger = createLogger({ folder, front: "tui", clock: () => late });
    logger.info("tui.start");
    expect(logFiles(folder)).toEqual(["2026-11-23.jsonl"]);
  });

  test("a HacopaError carries its code, name and frames, never its message", () => {
    const folder = tempFolder();
    const logger = createLogger({ folder, front: "cli", clock });
    const message = 'a project named "ZZMARKER" exists; /Users/ZZMARKER/code';
    logger.logError("cli.failed", new HacopaError("name-taken", message, { name: "ZZMARKER" }));
    const [line] = lines(logger.file());
    expect(readFileSync(logger.file(), "utf8")).not.toContain("ZZMARKER");
    expect(line?.level).toBe("error");
    expect(line?.code).toBe("name-taken");
    const rows = String(line?.stack).split("\n");
    expect(rows[0]).toBe("HacopaError");
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows.slice(1)) expect(row).toMatch(/^\s+at /);
  });

  test("an error's cause follows its frames, name and frames only, and a HacopaError's number details are fields", () => {
    const folder = tempFolder();
    const logger = createLogger({ folder, front: "cli", clock });
    const cause = new RangeError("ZZMARKER inside");
    const details = {
      found: 1,
      expected: 3,
      step: 2,
      path: "/ZZMARKER/project.db",
      pid: -1,
      time: 0,
      ratio: Number.NaN,
    };
    logger.logError("cli.failed", new HacopaError("unexpected", "ZZMARKER", details, { cause }), {
      command: commandName("ticket list"),
    });
    const [line] = lines(logger.file());
    expect(readFileSync(logger.file(), "utf8")).not.toContain("ZZMARKER");
    expect(line).toMatchObject({ code: "unexpected", found: 1, expected: 3, step: 2 });
    expect(line).not.toHaveProperty("path");
    expect(line).not.toHaveProperty("ratio");
    expect(line).toMatchObject({ pid: process.pid, time: clock().toISOString() });
    const [own, caused] = String(line?.stack).split("\nCaused by: ");
    expect(own).toStartWith("HacopaError\n    at ");
    expect(caused).toStartWith("RangeError\n    at ");
    for (const row of String(caused).split("\n").slice(1)) expect(row).toMatch(/^\s+at /);
  });

  test("any other error keeps its name and frames, never its message", () => {
    const folder = tempFolder();
    const logger = createLogger({ folder, front: "cli", clock });
    const message = "ZZMARKER one\n    at fake (ZZMARKER.ts:1:1)\nZZMARKER three";
    logger.logError("cli.failed", new TypeError(message));
    logger.logError("cli.failed", new Error("ZZMARKER"));
    const [multiline, single] = lines(logger.file());
    expect(readFileSync(logger.file(), "utf8")).not.toContain("ZZMARKER");
    expect(multiline?.code).toBeUndefined();
    const rows = String(multiline?.stack).split("\n");
    expect(rows[0]).toBe("TypeError");
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows.slice(1)) expect(row).toMatch(/^\s+at /);
    expect(String(single?.stack)).toStartWith("Error\n    at ");
  });

  test("captured console output is written as text", () => {
    const folder = tempFolder();
    const logger = createLogger({ folder, front: "tui", clock });
    logger.logConsole("warn", "a renderer warning");
    expect(lines(logger.file())).toMatchObject([
      { level: "warn", event: "console.output", text: "a renderer warning" },
    ]);
  });

  test("a command name is lower-case words, or dotted ones", () => {
    expect<string>(commandName("ticket list")).toBe("ticket list");
    expectHacopaError(() => commandName("Fix the login bug!"), {
      code: "validation",
      details: { rule: "command-name" },
    });
    expect<string>(commandName("app.refresh")).toBe("app.refresh");
    for (const name of [
      "app.Refresh",
      "my secret.note",
      "app.quit now",
      "app..quit",
      "ticket  list",
    ]) {
      expectHacopaError(() => commandName(name), {
        code: "validation",
        details: { rule: "command-name" },
      });
    }
  });
});

describe("appends", () => {
  test("8 processes append 5,000 lines each to one file", async () => {
    const folder = tempFolder();
    const worker = join(import.meta.dir, "append-worker.ts");
    const processes = Array.from({ length: 8 }, () =>
      Bun.spawn([process.execPath, worker, folder, "5000", NOW.toISOString()], {
        stderr: "inherit",
      }),
    );
    expect(await Promise.all(processes.map((child) => child.exited))).toEqual(Array(8).fill(0));

    const text = readFileSync(join(folder, logFileName(NOW)), "utf8");
    const rows = text.split("\n");
    expect(rows.pop()).toBe("");
    const parsed = rows.map((row) => JSON.parse(row));
    const perProcess = new Map<number, number>();
    for (const row of parsed) perProcess.set(row.pid, (perProcess.get(row.pid) ?? 0) + 1);
    expect(parsed.length).toBe(40_000);
    expect([...perProcess.values()]).toEqual(Array(8).fill(5000));
  }, 30_000);

  test("the mirror writes each line to stderr as well", async () => {
    const folder = tempFolder();
    const worker = join(import.meta.dir, "append-worker.ts");
    const child = Bun.spawn([process.execPath, worker, folder, "2", NOW.toISOString(), "mirror"], {
      stderr: "pipe",
    });
    expect(await child.exited).toBe(0);
    const stderr = await new Response(child.stderr).text();
    expect(stderr).toBe(readFileSync(join(folder, logFileName(NOW)), "utf8"));
  });
});

describe("files", () => {
  test("a new log file has mode 0600 and a new log folder 0700", () => {
    const folder = join(tempFolder(), "new");
    const logger = createLogger({ folder, front: "cli", clock });
    logger.info("cli.call");
    expect((statSync(logger.file()).mode & 0o777).toString(8)).toBe("600");
    expect((statSync(folder).mode & 0o777).toString(8)).toBe("700");
  });

  test("with a read-only log folder, a log call returns normally", () => {
    const folder = tempFolder();
    chmodSync(folder, 0o500);
    try {
      const logger = createLogger({ folder, front: "cli", clock });
      expect(() => logger.info("cli.call", { exitCode: 0 })).not.toThrow();
      expect(() => logger.logError("cli.failed", new Error("boom"))).not.toThrow();
      expect(() => logger.prune()).not.toThrow();
      expect(existsSync(logger.file())).toBe(false);
    } finally {
      chmodSync(folder, 0o700);
    }
  });
});

describe("levels", () => {
  test("at level info, a debug call writes nothing", () => {
    const folder = tempFolder();
    const logger = createLogger({ folder, front: "cli", clock });
    logger.debug("cli.parse", { words: 2 });
    expect(existsSync(logger.file())).toBe(false);
    logger.info("cli.call");
    expect(lines(logger.file()).map((line) => line.level)).toEqual(["info"]);
  });

  test("at level debug, every level writes", () => {
    const folder = tempFolder();
    const logger = createLogger({ folder, front: "cli", level: "debug", clock });
    logger.debug("cli.parse");
    logger.info("cli.call");
    logger.warn("cli.slow");
    logger.error("cli.failed");
    expect(lines(logger.file()).map((line) => line.level)).toEqual([
      "debug",
      "info",
      "warn",
      "error",
    ]);
  });

  test("at level warn, info and debug write nothing", () => {
    const folder = tempFolder();
    const logger = createLogger({ folder, front: "cli", level: "warn", clock });
    logger.debug("cli.parse");
    logger.info("cli.call");
    logger.warn("cli.slow");
    expect(lines(logger.file()).map((line) => line.level)).toEqual(["warn"]);
  });
});

describe("pruning", () => {
  test("20 daily files become 14, the newest 14, only when the caller prunes", () => {
    const folder = tempFolder();
    for (let days = 1; days < 20; days++) writeFileSync(join(folder, daysAgo(days)), "{}\n");
    const logger = createLogger({ folder, front: "cli", clock });
    logger.info("cli.call");
    expect(logFiles(folder)).toHaveLength(20);

    logger.prune();
    const newest = Array.from({ length: 14 }, (_, days) => daysAgo(days)).sort();
    expect(logFiles(folder)).toEqual(newest);
  });

  test("a folder of 60 MB is pruned oldest-first to 50 MB or less, and today's file stays", () => {
    const folder = tempFolder();
    for (let days = 1; days <= 10; days++) sparseFile(join(folder, daysAgo(days)), 5 * MiB);
    const logger = createLogger({ folder, front: "cli", clock });
    logger.info("cli.call");
    sparseFile(logger.file(), 10 * MiB);
    const total = () =>
      logFiles(folder).reduce((sum, name) => sum + statSync(join(folder, name)).size, 0);
    expect(total()).toBe(60 * MiB);

    logger.prune();
    expect(total()).toBeLessThanOrEqual(50 * MiB);
    expect(logFiles(folder)).not.toContain(daysAgo(10));
    expect(logFiles(folder)).not.toContain(daysAgo(9));
    expect(logFiles(folder)).toContain(daysAgo(8));
    expect(logFiles(folder)).toContain(logFileName(NOW));
  });

  test("today's files stay even when they alone are over the cap", () => {
    const folder = tempFolder();
    writeFileSync(join(folder, daysAgo(1)), "{}\n");
    const logger = createLogger({ folder, front: "cli", clock });
    logger.info("cli.call");
    sparseFile(join(folder, movedName(NOW)), 26 * MiB);
    sparseFile(logger.file(), 26 * MiB);
    logger.prune();
    expect(logFiles(folder)).toEqual([movedName(NOW), logFileName(NOW)]);
  });

  test("a moved-aside file is kept and expires with its day", () => {
    const folder = tempFolder();
    const day13 = new Date(NOW.getTime() - 13 * DAY_MS);
    const day14 = new Date(NOW.getTime() - 14 * DAY_MS);
    for (const date of [day13, day14]) {
      writeFileSync(join(folder, movedName(date)), "{}\n");
      writeFileSync(join(folder, logFileName(date)), "{}\n");
    }
    const logger = createLogger({ folder, front: "cli", clock });
    logger.info("cli.call");
    logger.prune();
    expect(logFiles(folder)).toEqual([movedName(day13), logFileName(day13), logFileName(NOW)]);
  });
});

describe("a day's file", () => {
  test("that reaches 25 MiB is moved aside, and the next line starts a new one", () => {
    const folder = tempFolder();
    const logger = createLogger({ folder, front: "tui", clock });
    logger.info("tui.start");
    sparseFile(logger.file(), 25 * MiB - 100);
    logger.logConsole("warn", "x".repeat(200));
    expect(logFiles(folder)).toEqual([movedName(NOW)]);
    expect(statSync(join(folder, movedName(NOW))).size).toBeGreaterThan(25 * MiB);

    logger.info("tui.next");
    expect(logFiles(folder)).toEqual([movedName(NOW), logFileName(NOW)]);
    expect(lines(logger.file()).map((line) => line.event)).toEqual(["tui.next"]);
    expect((statSync(logger.file()).mode & 0o777).toString(8)).toBe("600");
  });

  test("that another process moved aside while this one wrote to it is not moved again", () => {
    const folder = tempFolder();
    const self = createLogger({ folder, front: "tui", clock });
    const other = createLogger({ folder, front: "cli", clock });
    other.info("cli.call");
    sparseFile(other.file(), 25 * MiB - 100);
    const write = fs.writeSync;
    const late = (fd: number, line: string) => {
      spy.mockRestore();
      // Between this logger's open and its write, the other fills the file, moves it aside and
      // starts a new one.
      other.logConsole("warn", "x".repeat(200));
      other.info("cli.next");
      return write(fd, line);
    };
    const spy = spyOn(fs, "writeSync").mockImplementation(late as typeof write);
    try {
      self.info("tui.late");
    } finally {
      spy.mockRestore();
    }
    expect(logFiles(folder)).toEqual([movedName(NOW), logFileName(NOW)]);
    expect(statSync(join(folder, movedName(NOW))).size).toBeGreaterThan(25 * MiB);
    expect(lines(self.file()).map((line) => line.event)).toEqual(["cli.next"]);
  });

  test("a day that fills its file twice keeps only the last one moved aside, under 50 MiB", () => {
    const folder = tempFolder();
    const logger = createLogger({ folder, front: "tui", clock });
    logger.info("tui.start");
    sparseFile(logger.file(), 25 * MiB - 100);
    logger.logConsole("warn", "first");
    logger.info("tui.next");
    sparseFile(logger.file(), 25 * MiB - 100);
    logger.logConsole("warn", "second");
    const text = "x".repeat(10 * 1024);
    logger.logConsole("warn", text);

    expect(logFiles(folder)).toEqual([movedName(NOW), logFileName(NOW)]);
    const moved = readFileSync(join(folder, movedName(NOW)), "utf8");
    expect(moved).toContain('"text":"second"');
    expect(moved).not.toContain('"text":"first"');
    const sizes = logFiles(folder).map((name) => statSync(join(folder, name)).size);
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBeLessThanOrEqual(50 * MiB);
    expect(lines(logger.file())).toEqual([
      expect.objectContaining({ event: "console.output", text }),
    ]);
  });

  test("moved aside prunes the oldest days down to the cap", () => {
    const folder = tempFolder();
    for (let days = 1; days <= 10; days++) sparseFile(join(folder, daysAgo(days)), 5 * MiB);
    writeFileSync(join(folder, logFileName(NOW)), "");
    const logger = createLogger({ folder, front: "tui", clock });
    logger.info("tui.start");
    sparseFile(logger.file(), 25 * MiB);
    logger.info("tui.next");
    const total = logFiles(folder).reduce(
      (sum, name) => sum + statSync(join(folder, name)).size,
      0,
    );
    expect(total).toBeLessThanOrEqual(50 * MiB);
    expect(logFiles(folder)).toContain(movedName(NOW));
    expect(logFiles(folder)).toContain(daysAgo(1));
    expect(logFiles(folder)).not.toContain(daysAgo(6));
  });

  test("no pruning happens when today's file already exists", () => {
    const folder = tempFolder();
    for (let days = 0; days <= 20; days++) writeFileSync(join(folder, daysAgo(days)), "{}\n");
    const logger = createLogger({ folder, front: "cli", clock });
    logger.info("cli.call");
    logger.prune();
    expect(logFiles(folder)).toHaveLength(21);
  });

  test("files that are not daily log files are left alone", () => {
    const folder = tempFolder();
    writeFileSync(join(folder, "notes.txt"), "");
    writeFileSync(join(folder, "2020-01-01.jsonl"), "");
    const logger = createLogger({ folder, front: "cli", clock });
    logger.info("cli.call");
    logger.prune();
    expect(logFiles(folder)).toEqual([logFileName(NOW), "notes.txt"]);
  });
});
