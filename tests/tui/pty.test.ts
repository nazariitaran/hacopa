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
import { type PtyOptions, type PtyRun, runPty, stripSequences, timeOf } from "./pty.ts";

const REPO = join(import.meta.dir, "../..");
const MAIN = join(REPO, "src/main.ts");
// The title is drawn in one piece even when the first frame comes as a change to a blank one.
const FIRST_FRAME = "hacopa";
const CTRL_C = "\x03";
const TIMEOUT = 20_000;

interface TuiRun extends PtyRun {
  home: string;
  log: Record<string, unknown>[];
}

async function runTui(options: {
  kitty: boolean;
  env?: Record<string, string>;
  actions?: PtyOptions["actions"];
  before?: (home: string) => void;
}): Promise<TuiRun> {
  const base = process.env.HACOPA_HOME;
  if (base === undefined) throw new Error("tests/preload.ts sets HACOPA_HOME");
  const home = mkdtempSync(join(base, "tui-"));
  options.before?.(home);
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "DEV") env[key] = value;
  }
  const run = await runPty({
    argv: [process.execPath, MAIN],
    env: { ...env, HACOPA_HOME: home, ...options.env },
    cwd: REPO,
    kittyReplies: options.kitty,
    ...(options.actions === undefined ? {} : { actions: options.actions }),
  });
  const logs = join(home, "logs");
  const log = readdirSync(logs)
    .filter((name) => name.endsWith(".jsonl"))
    .flatMap((name) => readFileSync(join(logs, name), "utf8").trim().split("\n"))
    .map((line) => JSON.parse(line));
  return { ...run, home, log };
}

const quit = [
  { after: FIRST_FRAME, delay: 50, run: (s: { write(d: string): void }) => s.write(CTRL_C) },
];

// A mode turned on at start, and the sequence that turns it off.
const MODES = [
  { name: "alternate screen", on: "\x1b[?1049h", off: "\x1b[?1049l" },
  { name: "mouse 1000", on: "\x1b[?1000h", off: "\x1b[?1000l" },
  { name: "mouse 1002", on: "\x1b[?1002h", off: "\x1b[?1002l" },
  { name: "mouse 1003", on: "\x1b[?1003h", off: "\x1b[?1003l" },
  { name: "mouse sgr 1006", on: "\x1b[?1006h", off: "\x1b[?1006l" },
  { name: "bracketed paste", on: "\x1b[?2004h", off: "\x1b[?2004l" },
  { name: "graphemes 2027", on: "\x1b[?2027h", off: "\x1b[?2027l" },
  { name: "theme reports 2031", on: "\x1b[?2031h", off: "\x1b[?2031l" },
  { name: "hidden cursor", on: "\x1b[?25l", off: "\x1b[?25h" },
  { name: "modifyOtherKeys", on: "\x1b[>4;1m", off: "\x1b[>4;0m" },
  { name: "kitty keyboard", on: "\x1b[>5u", off: "\x1b[<u" },
];

function leftOn(output: string): string[] {
  return MODES.filter(({ on, off }) => output.lastIndexOf(on) > output.lastIndexOf(off)).map(
    ({ name }) => name,
  );
}

function expectRestored(run: TuiRun, kitty: boolean): void {
  const { output } = run;
  expect(leftOn(output)).toEqual([]);
  for (const off of ["\x1b[?1049l", "\x1b[?1000l", "\x1b[?1002l", "\x1b[?1003l", "\x1b[?25h"]) {
    expect(output).toContain(off);
  }
  if (kitty) expect(output).toContain("\x1b[>5u");
  // OpenTUI empties the title on exit; the saved one comes back after it.
  expect(output.lastIndexOf("\x1b[23;0t")).toBeGreaterThan(output.lastIndexOf("\x1b]0;"));
}

function printedAfterExit(output: string): string[] {
  const text = stripSequences(output.slice(output.lastIndexOf("\x1b[?1049l")));
  return text.split(/\r?\n/).filter((line) => line.trim() !== "");
}

function events(run: TuiRun, event: string): Record<string, unknown>[] {
  return run.log.filter((line) => line.event === event);
}

describe("start and quit", () => {
  for (const kitty of [true, false]) {
    const terminal = kitty ? "a Kitty-protocol terminal" : "a terminal that answers no query";

    test(
      `in ${terminal}, ctrl+c restores the terminal and exits 0`,
      async () => {
        const run = await runTui({ kitty, actions: quit });
        expect(run.exitCode).toBe(0);
        expectRestored(run, kitty);
        expect(printedAfterExit(run.output)).toEqual([]);
        expect(events(run, "tui.start")).toHaveLength(1);
        const [exit] = events(run, "tui.exit");
        expect(exit).toMatchObject({ level: "info", front: "tui", exitCode: 0 });
        expect(exit?.durationMs).toBeNumber();
        expect(exit).not.toHaveProperty("signal");
      },
      TIMEOUT,
    );

    test(
      `in ${terminal}, only the saved title comes before the alternate screen`,
      async () => {
        const run = await runTui({ kitty, actions: quit });
        expect(run.output.slice(0, run.output.indexOf("\x1b[?1049h"))).toBe("\x1b[22;0t");
      },
      TIMEOUT,
    );
  }

  test(
    "the log is pruned once the app is up",
    async () => {
      const old = (home: string) => {
        mkdirSync(join(home, "logs"), { recursive: true, mode: 0o700 });
        writeFileSync(join(home, "logs", "2000-01-01.jsonl"), "{}\n");
      };
      const run = await runTui({ kitty: true, actions: quit, before: old });
      expect(run.exitCode).toBe(0);
      expect(existsSync(join(run.home, "logs", "2000-01-01.jsonl"))).toBe(false);
    },
    TIMEOUT,
  );
});

describe("signals", () => {
  const cases = [
    { signal: "SIGINT", exitCode: 130 },
    { signal: "SIGTERM", exitCode: 143 },
    { signal: "SIGHUP", exitCode: 129 },
  ] as const;

  for (const { signal, exitCode } of cases) {
    test(
      `${signal} restores the terminal, exits ${exitCode} and names the signal in the log`,
      async () => {
        const run = await runTui({
          kitty: true,
          actions: [{ after: FIRST_FRAME, delay: 50, run: (s) => s.kill(signal) }],
        });
        expect(run.exitCode).toBe(exitCode);
        expectRestored(run, true);
        expect(events(run, "tui.exit")).toMatchObject([{ exitCode, signal }]);
      },
      TIMEOUT,
    );
  }
});

describe("a crash", () => {
  for (const mode of ["component", "timer", "promise"]) {
    test(
      `in a ${mode} restores the terminal, prints one line with the log path and exits 1`,
      async () => {
        const run = await runTui({ kitty: true, env: { HACOPA_TEST_CRASH: mode } });
        expect(run.exitCode).toBe(1);
        expectRestored(run, true);
        const printed = printedAfterExit(run.output);
        expect(printed).toHaveLength(1);
        const logFile = join(run.home, "logs", `${new Date().toISOString().slice(0, 10)}.jsonl`);
        expect(printed[0]).toContain(logFile);
        const [crash] = events(run, "tui.crash");
        expect(String(crash?.stack)).toContain("src/tui/test-crash.tsx");
        expect(events(run, "tui.exit")).toMatchObject([{ exitCode: 1 }]);
      },
      TIMEOUT,
    );
  }
});

describe("React DevTools", () => {
  test(
    "with DEV=true the app starts, opens no socket and loads no react-devtools-core",
    async () => {
      let sockets = "not checked";
      const run = await runTui({
        kitty: true,
        env: { DEV: "true" },
        actions: [
          {
            after: FIRST_FRAME,
            delay: 50,
            run: (session) => {
              const lsof = Bun.spawnSync(["lsof", "-a", "-p", String(session.pid), "-i"]);
              sockets = lsof.stdout.toString();
              session.write(CTRL_C);
            },
          },
        ],
      });
      expect(run.exitCode).toBe(0);
      expect(timeOf(run, FIRST_FRAME)).toBeNumber();
      expect(sockets).toBe("");
      // The binding prints this name when DEV is set and the import fails.
      expect(run.output).not.toContain("react-devtools-core");
      expect(existsSync(join(REPO, "node_modules/react-devtools-core"))).toBe(false);
    },
    TIMEOUT,
  );
});

describe("the entry point", () => {
  test("with no command and a stdout that is not a terminal, prints help", () => {
    const result = Bun.spawnSync([process.execPath, MAIN], {
      env: { ...process.env },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toStartWith("hacopa ");
  });
});
