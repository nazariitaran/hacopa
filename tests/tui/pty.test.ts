import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { createPage } from "../../src/service/pages.ts";
import { createPlan } from "../../src/service/plans.ts";
import { createProject, listProjects, openProject } from "../../src/service/projects.ts";
import { createTicket } from "../../src/service/tickets.ts";
import { projectDatabasePath } from "../../src/store/paths.ts";
import { SCHEMA_VERSION } from "../../src/store/sqlite/database.ts";
import { git, listTree, workFolder } from "../workspace.ts";
import {
  cellsWritten,
  type PtyOptions,
  type PtyRun,
  runPty,
  stripSequences,
  textByForeground,
  timeOf,
  untilQuiet,
} from "./pty.ts";

const REPO = join(import.meta.dir, "../..");
const MAIN = join(REPO, "src/main.ts");
// The rule under the header is drawn in one piece even when the first frame comes as a change to a
// blank one.
const FIRST_FRAME = "─".repeat(8);
const KITTY_PUSH = "\x1b[>5u";
const CTRL_C = "\x03";
const TIMEOUT = 20_000;

interface TuiRun extends PtyRun {
  home: string;
  logFiles: string[];
  log: Record<string, unknown>[];
}

/** Up and drawn, with the Kitty protocol pushed when the terminal speaks it. */
function ready(kitty: boolean): string[] {
  return kitty ? [FIRST_FRAME, KITTY_PUSH] : [FIRST_FRAME];
}

function send(kitty: boolean, data: string): NonNullable<PtyOptions["actions"]> {
  return [{ after: ready(kitty), delay: 50, run: (session) => session.write(data) }];
}

function newHome(): string {
  const base = process.env.HACOPA_HOME;
  if (base === undefined) throw new Error("tests/preload.ts sets HACOPA_HOME");
  return mkdtempSync(join(base, "tui-"));
}

/** A folder that opens the project `name` in the data folder. */
async function registeredFolder(home: string, name = "demo"): Promise<string> {
  const cwd = workFolder(name);
  await createProject({ cwd, env: { HACOPA_HOME: home }, name });
  return cwd;
}

/** Runs hacopa with `args`, in a folder that opens a project unless `cwd` is given. */
async function runTui(options: {
  kitty: boolean;
  env?: Record<string, string>;
  actions?: PtyOptions["actions"];
  before?: (home: string) => void;
  home?: string;
  cwd?: string;
  args?: string[];
  /** Runs `src/main.ts` as a program, through its shebang, as `bun link` installs it. */
  shebang?: boolean;
}): Promise<TuiRun> {
  const home = options.home ?? newHome();
  options.before?.(home);
  const cwd = options.cwd ?? (await registeredFolder(home));
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "DEV") env[key] = value;
  }
  env.HACOPA_HOME = home;
  const run = await runPty({
    argv: [...(options.shebang === true ? [] : [process.execPath]), MAIN, ...(options.args ?? [])],
    env: { ...env, ...options.env },
    cwd,
    kittyReplies: options.kitty,
    ...(options.actions === undefined ? {} : { actions: options.actions }),
  });
  const logs = join(home, "logs");
  const logFiles = existsSync(logs)
    ? readdirSync(logs)
        .filter((name) => name.endsWith(".jsonl"))
        .map((name) => join(logs, name))
    : [];
  const log = logFiles
    .flatMap((file) => readFileSync(file, "utf8").trim().split("\n"))
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line));
  return { ...run, home, logFiles, log };
}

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
  if (kitty) expect(output).toContain(KITTY_PUSH);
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
        const run = await runTui({ kitty, actions: send(kitty, CTRL_C) });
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
        const run = await runTui({ kitty, actions: send(kitty, CTRL_C) });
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
      const run = await runTui({ kitty: true, actions: send(true, CTRL_C), before: old });
      expect(run.exitCode).toBe(0);
      expect(existsSync(join(run.home, "logs", "2000-01-01.jsonl"))).toBe(false);
    },
    TIMEOUT,
  );
});

describe("refresh", () => {
  for (const kitty of [true, false]) {
    const terminal = kitty ? "a Kitty-protocol terminal" : "a terminal that answers no query";

    test(
      `in ${terminal}, ctrl+r writes every cell of the frame and stays on the alternate screen`,
      async () => {
        let from = 0;
        let to = 0;
        const run = await runTui({
          kitty,
          actions: [
            {
              after: [...ready(kitty), "Pages"],
              run: async (session) => {
                await untilQuiet(session);
                from = session.outputLength();
                session.write("\x12");
                await untilQuiet(session, { from });
                to = session.outputLength();
                session.write(CTRL_C);
              },
            },
          ],
        });
        expect(run.exitCode).toBe(0);
        const repaint = run.output.slice(from, to);
        const cells = cellsWritten(repaint, 80);
        expect(cells.size).toBe(80 * 24);
        const rows = Array.from({ length: 24 }, (_, row) =>
          Array.from({ length: 80 }, (_, col) => cells.get(`${row + 1},${col + 1}`)).join(""),
        );
        const shown = cellsWritten(run.output.slice(0, from), 80);
        const footer = Array.from({ length: 80 }, (_, col) => shown.get(`24,${col + 1}`)).join("");
        expect(rows[0]).toStartWith(" demo  │  Docs");
        expect(rows[1]).toMatch(/^─+━+─+$/);
        expect(footer).toMatch(/^ \S/);
        expect(rows[23]).toBe(footer);
        expect(repaint).not.toContain("\x1b[?1049l");
        expect(repaint).not.toContain("\x1b[?1049h");
      },
      TIMEOUT,
    );
  }
});

describe("the theme", () => {
  test(
    "with the light theme in settings.json, the first frame is painted on its background, with no white text",
    async () => {
      const light = (home: string) => {
        writeFileSync(join(home, "settings.json"), '{ "theme": "light" }\n');
      };
      const run = await runTui({ kitty: false, actions: send(false, CTRL_C), before: light });
      expect(run.exitCode).toBe(0);
      const first = run.output.slice(0, run.output.indexOf(FIRST_FRAME));
      // The light theme's background is #fbfaf7.
      expect(first).toContain("48;2;251;250;247");
      // OpenTUI fills a box's blank cells with its default white foreground, which a space never shows.
      const runs = textByForeground(run.output);
      expect(runs.map((piece) => piece.text).join("")).toContain("Refresh");
      const white = runs.filter((piece) => piece.fg === "255;255;255" && piece.text.trim() !== "");
      expect(white).toEqual([]);
    },
    TIMEOUT,
  );

  test(
    "the terminal's own background takes the theme's while the app runs, and is reset on quit",
    async () => {
      const light = (home: string) => {
        writeFileSync(join(home, "settings.json"), '{ "theme": "light" }\n');
      };
      const run = await runTui({ kitty: false, actions: send(false, CTRL_C), before: light });
      const set = run.output.indexOf("\x1b]11;rgb:fb/fa/f7\x07");
      expect(set).toBeGreaterThan(run.output.indexOf("\x1b[?1049h"));
      expect(set).toBeLessThan(run.output.indexOf(FIRST_FRAME));
      expect(run.output.lastIndexOf("\x1b]111\x07")).toBeGreaterThan(
        run.output.lastIndexOf("\x1b[?1049l"),
      );
    },
    TIMEOUT,
  );
});

describe("key bindings", () => {
  test(
    "a key-binding clash in settings.json shows its notice, logs a warning and keeps the default quit key",
    async () => {
      const clash = (home: string) => {
        writeFileSync(
          join(home, "settings.json"),
          JSON.stringify({ keyBindings: { "app.quit": ["ctrl+r"] } }),
        );
      };
      const run = await runTui({
        kitty: false,
        before: clash,
        actions: [
          {
            after: [...ready(false), "keyBindings:"],
            delay: 50,
            run: (session) => session.write("q"),
          },
        ],
      });
      expect(run.exitCode).toBe(0);
      expect(stripSequences(run.output)).toContain("keyBindings: ctrl+r for app.quit");
      expect(events(run, "tui.key-binding-clash")).toMatchObject([
        { level: "warn", command: "app.quit", other: "app.refresh" },
      ]);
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
          actions: [{ after: ready(true), delay: 50, run: (s) => s.kill(signal) }],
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
        const run = await runTui({
          kitty: true,
          env: { HACOPA_TEST_CRASH: mode },
          actions: send(true, "x"),
        });
        expect(run.exitCode).toBe(1);
        expectRestored(run, true);
        const printed = printedAfterExit(run.output);
        expect(printed).toHaveLength(1);
        expect(run.logFiles).toHaveLength(1);
        expect(printed[0]).toContain(run.logFiles[0] ?? "no log file");
        const [crash] = events(run, "tui.crash");
        expect(String(crash?.stack)).toContain("src/tui/test-crash.tsx");
        expect(events(run, "tui.exit")).toMatchObject([{ exitCode: 1 }]);
      },
      TIMEOUT,
    );
  }
});

describe("a project that does not open", () => {
  test(
    "restores the terminal, prints the whole message after it and exits 1",
    async () => {
      const home = newHome();
      const cwd = await registeredFolder(home);
      const [project] = listProjects({ HACOPA_HOME: home });
      if (project === undefined) throw new Error("the project was created");
      const db = new Database(projectDatabasePath(project.id, { HACOPA_HOME: home }));
      db.run(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
      db.close();
      const run = await runTui({ kitty: true, home, cwd });
      expect(run.exitCode).toBe(1);
      expectRestored(run, true);
      expect(printedAfterExit(run.output)).toEqual([
        `hacopa: the project database has schema version ${SCHEMA_VERSION + 1} and this hacopa reads version ${SCHEMA_VERSION}; upgrade hacopa to open it, or restart it if it was upgraded`,
      ]);
      expect(events(run, "tui.error")).toMatchObject([{ code: "schema-version" }]);
      expect(events(run, "tui.exit")).toMatchObject([{ exitCode: 1 }]);
    },
    TIMEOUT,
  );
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
            after: ready(true),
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
      expect(Number.isFinite(timeOf(run, FIRST_FRAME))).toBe(true);
      expect(sockets).toBe("");
      // The binding warns with this name when DEV is set and the import fails.
      expect(run.output).not.toContain("react-devtools-core");
      const consoleText = events(run, "console.output").map((line) => String(line.text));
      expect(consoleText.filter((text) => text.includes("react-devtools-core"))).toEqual([]);
      expect(existsSync(join(REPO, "node_modules/react-devtools-core"))).toBe(false);
    },
    TIMEOUT,
  );
});

describe("React build", () => {
  test(
    "run through its shebang, the TUI runs production React, leaves no performance measures and reads no .env file",
    async () => {
      const home = newHome();
      const report = join(home, "react-build.json");
      const cwd = await registeredFolder(home);
      for (const name of [".env", ".env.production", ".env.development"]) {
        writeFileSync(join(cwd, name), "HACOPA_PROBE_DOTENV=loaded\n");
      }
      const run = await runTui({
        kitty: true,
        home,
        cwd,
        shebang: true,
        env: {
          NODE_ENV: "development",
          PATH: `${dirname(process.execPath)}:${process.env.PATH ?? ""}`,
          BUN_OPTIONS: `--preload ${join(import.meta.dir, "react-build-probe.ts")}`,
          HACOPA_PROBE_REPORT: report,
        },
        actions: [
          { after: ready(true), delay: 50, run: (session) => session.write("j".repeat(40)) },
          { after: ready(true), delay: 400, run: (session) => session.write(CTRL_C) },
        ],
      });
      expect(run.exitCode).toBe(0);
      const probe = JSON.parse(readFileSync(report, "utf8"));
      expect(probe.reactFiles.length).toBeGreaterThan(0);
      expect(probe.reactFiles.filter((file: string) => file.includes(".development."))).toEqual([]);
      expect(probe.measures).toBe(0);
      expect(probe.dotenv).toBeNull();
    },
    TIMEOUT,
  );
});

describe("the entry point", () => {
  test(
    "with an unusable data folder, prints one line and exits 1 before touching the terminal",
    async () => {
      const run = await runTui({ kitty: true, env: { HACOPA_HOME: "relative/home" } });
      expect(run.exitCode).toBe(1);
      expect(run.output).not.toContain("\x1b[22;0t");
      expect(run.output).not.toContain("\x1b[?1049h");
      const printed = stripSequences(run.output)
        .split(/\r?\n/)
        .filter((line) => line.trim() !== "");
      expect(printed).toEqual(["hacopa: HACOPA_HOME must be an absolute path"]);
      expect(existsSync(join(REPO, "relative"))).toBe(false);
    },
    TIMEOUT,
  );

  test("with no command and a stdout that is not a terminal, prints help and exits 2", () => {
    const result = Bun.spawnSync([process.execPath, MAIN], {
      env: { ...process.env },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.exitCode).toBe(2);
    expect(result.stdout.toString()).toStartWith("hacopa ");
  });

  for (const args of [["--project", "nope"], ["--project=nope"]]) {
    test(
      `hacopa ${args.join(" ")} exits 1, lists the project names and writes no terminal control sequence`,
      async () => {
        const home = newHome();
        await registeredFolder(home, "alpha");
        const run = await runTui({
          kitty: true,
          home,
          cwd: await registeredFolder(home, "beta"),
          args,
        });
        expect(run.exitCode).toBe(1);
        expect(run.output).not.toContain("\x1b");
        expect(run.output.split(/\r?\n/).filter((line) => line !== "")).toEqual([
          'hacopa: no project is named "nope"; the projects: alpha, beta',
        ]);
        expect(events(run, "tui.exit")).toMatchObject([{ exitCode: 1, code: "not-found" }]);
        const logText = run.logFiles.map((file) => readFileSync(file, "utf8")).join("");
        expect(logText).not.toBe("");
        for (const name of ["nope", "alpha", "beta"]) expect(logText).not.toContain(name);
      },
      TIMEOUT,
    );
  }

  test(
    "in a working directory that was removed, prints one line and exits 1 before touching the terminal",
    async () => {
      const home = newHome();
      const env: Record<string, string> = {};
      for (const [key, value] of Object.entries(process.env)) {
        if (value !== undefined && key !== "DEV") env[key] = value;
      }
      env.HACOPA_HOME = home;
      const gone = workFolder("gone");
      const removeThenRun = 'cd "$1" && rmdir "$1" && exec "$2" "$3"';
      const run = await runPty({
        argv: ["/bin/sh", "-c", removeThenRun, "sh", gone, process.execPath, MAIN],
        env,
        cwd: REPO,
        kittyReplies: true,
      });
      expect(existsSync(gone)).toBe(false);
      expect(run.exitCode).toBe(1);
      expect(run.output).not.toContain("\x1b");
      const printed = run.output.split(/\r?\n/).filter((line) => line !== "");
      expect(printed).toHaveLength(1);
      expect(printed[0]).toStartWith("hacopa: an unexpected error stopped the app; see ");
    },
    TIMEOUT,
  );

  /** Runs hacopa under a pty, so stdout is a terminal, with output lines as the terminal got them. */
  async function underPty(args: string[]) {
    const run = await runTui({ kitty: false, cwd: workFolder("repo"), args });
    return { exitCode: run.exitCode, text: run.output.replace(/\r\n/g, "\n") };
  }

  function helpText(): string {
    return Bun.spawnSync([process.execPath, MAIN, "--help"], {
      env: { ...process.env },
      stdout: "pipe",
    }).stdout.toString();
  }

  test(
    "hacopa --project with no value goes to the CLI: one usage line, exit 2",
    async () => {
      const { exitCode, text } = await underPty(["--project"]);
      expect(exitCode).toBe(2);
      expect(text).toBe('hacopa: the flag "--project" needs a value; see "hacopa --help"\n');
    },
    TIMEOUT,
  );

  test(
    "hacopa --project= goes to the CLI: the help, exit 2",
    async () => {
      const { exitCode, text } = await underPty(["--project="]);
      expect(exitCode).toBe(2);
      expect(text).toBe(helpText());
    },
    TIMEOUT,
  );

  test(
    "hacopa --project alpha --debug goes to the CLI: the help and its call line, exit 2",
    async () => {
      const { exitCode, text } = await underPty(["--project", "alpha", "--debug"]);
      expect(exitCode).toBe(2);
      const help = helpText();
      expect(text).toStartWith(help);
      const rest = text
        .slice(help.length)
        .split("\n")
        .filter((line) => line !== "");
      expect(rest).toHaveLength(1);
      expect(JSON.parse(rest[0] ?? "")).toMatchObject({
        front: "cli",
        event: "cli.call",
        command: "help",
        exitCode: 2,
        code: "usage",
      });
    },
    TIMEOUT,
  );

  test("hacopa --project alpha with a stdout that is not a terminal goes to the CLI: the help, exit 2", () => {
    const result = Bun.spawnSync([process.execPath, MAIN, "--project", "alpha"], {
      env: { ...process.env },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(result.exitCode).toBe(2);
    expect(result.stdout.toString()).toBe(helpText());
    expect(result.stderr.toString()).toBe("");
  });

  test(
    "--project with a known name opens that project from a folder that opens none",
    async () => {
      const home = newHome();
      await registeredFolder(home, "alpha");
      const run = await runTui({
        kitty: true,
        home,
        cwd: workFolder("elsewhere"),
        args: ["--project", "alpha"],
        // The name is drawn once the project has loaded, after the first frame.
        actions: [{ after: [...ready(true), "alpha"], delay: 50, run: (s) => s.write(CTRL_C) }],
      });
      expect(run.exitCode).toBe(0);
      expect(stripSequences(run.output)).toContain("alpha");
      expect(events(run, "tui.exit")).toMatchObject([{ exitCode: 0 }]);
    },
    TIMEOUT,
  );
});

describe("an open command", () => {
  test(
    "opens the page over the startup page from any folder, and escape goes to that page",
    async () => {
      const home = newHome();
      const env = { HACOPA_HOME: home };
      const { project } = await createProject({ cwd: workFolder("repo"), env, name: "demo" });
      const handle = await openProject(project, env);
      try {
        await createPage(handle, { name: "Install", body: "Run the installer twice." });
      } finally {
        await handle.close();
      }
      let escaped = 0;
      const run = await runTui({
        kitty: false,
        home,
        cwd: workFolder("elsewhere"),
        args: ["page", "open", "install", "--project", "demo"],
        actions: [
          {
            after: [...ready(false), "Run the installer twice."],
            delay: 50,
            run: async (session) => {
              escaped = session.outputLength();
              session.write("\x1b");
              await untilQuiet(session, { from: escaped });
              session.write(CTRL_C);
            },
          },
        ],
      });
      expect(run.exitCode).toBe(0);
      expect(stripSequences(run.output.slice(escaped))).toContain("Pages");
      expect(events(run, "tui.exit")).toMatchObject([{ exitCode: 0 }]);
    },
    TIMEOUT,
  );
});

describe("a web link", () => {
  test(
    "is written as an OSC 8 hyperlink to its URL when the terminal supports them",
    async () => {
      const home = newHome();
      const env = { HACOPA_HOME: home };
      const cwd = workFolder("repo");
      const { project } = await createProject({ cwd, env, name: "demo" });
      const handle = await openProject(project, env);
      try {
        await createPage(handle, {
          name: "Links",
          body: "Read [docs](https://example.com) first.",
        });
      } finally {
        await handle.close();
      }
      const run = await runTui({
        kitty: false,
        home,
        cwd,
        // OpenTUI turns hyperlinks on for a terminal it knows has them, here from TERM alone.
        env: { TERM: "xterm-ghostty" },
        args: ["page", "open", "Links"],
        actions: [
          {
            after: [...ready(false), "first."],
            delay: 50,
            run: (session) => session.write(CTRL_C),
          },
        ],
      });
      expect(run.exitCode).toBe(0);
      // What each hyperlink to the URL draws, up to the sequence that ends it.
      const linked = run.output
        .split("\x1b]8;")
        .filter((part) => part.split(";")[1]?.startsWith("https://example.com\x1b\\") === true)
        .map((part) => stripSequences(`\x1b]8;${part}`));
      expect(linked).toEqual(["docs"]);
    },
    TIMEOUT,
  );
});

describe("the plan view", () => {
  /** The rows the output from `from` writes, at `cols` columns, joined by line breaks. */
  function rowsWritten(text: string, cols: number, rows: number): string {
    const cells = cellsWritten(text, cols);
    return Array.from({ length: rows }, (_, row) =>
      Array.from({ length: cols }, (_, col) => cells.get(`${row + 1},${col + 1}`) ?? " ").join(""),
    ).join("\n");
  }

  test(
    "a resize draws the plan again at the new size, at the density that fits it",
    async () => {
      const home = newHome();
      writeFileSync(join(home, "settings.json"), '{ "icons": "unicode" }\n');
      const env = { HACOPA_HOME: home };
      const cwd = workFolder("repo");
      const { project } = await createProject({ cwd, env, name: "demo" });
      const handle = await openProject(project, env);
      try {
        await createTicket(handle, { title: "Root", status: "Done" });
        await createTicket(handle, { title: "Upper", dependsOn: [1] });
        await createTicket(handle, { title: "Lower", dependsOn: [1] });
        await createTicket(handle, { title: "Next", dependsOn: [2] });
        await createPlan(handle, { name: "Launch" });
      } finally {
        await handle.close();
      }
      const marks: number[] = [];
      const run = await runTui({
        kitty: false,
        home,
        cwd,
        actions: [
          {
            after: [...ready(false), "Pages"],
            delay: 50,
            run: async (session) => {
              const write = async (data: string) => {
                const from = session.outputLength();
                session.write(data);
                await untilQuiet(session, { from });
              };
              // The palette's Plans command, then the plan under the Plans page's cursor.
              await write("\x0b");
              await write("plans");
              await write("\r");
              marks.push(session.outputLength());
              await write("\r");
              const opened = session.outputLength();
              marks.push(opened);
              session.resize(120, 30);
              await untilQuiet(session, { from: opened });
              marks.push(session.outputLength());
              session.write(CTRL_C);
            },
          },
        ],
      });
      expect(run.exitCode).toBe(0);
      const [, opened = 0, resized = 0] = marks;
      // Opened at 80 columns, the plan opens at compact (the middle density).
      const before = rowsWritten(run.output.slice(0, opened), 80, 24);
      expect(before).toContain(" Launch ");
      expect(before).toContain("▌ ● #1 Root");
      expect(before).toMatch(/▌ ● #1 Root +─/);
      // At 120 columns every cell is written again, and the plan fits with its largest cards.
      const after = rowsWritten(run.output.slice(opened, resized), 120, 30);
      const rows = after.split("\n");
      expect(rows[0]).toMatch(/^ demo +│ +Docs .* ‹ Plans $/);
      expect(rows[1]).toMatch(/^─+━+─+$/);
      expect(rows[1]?.indexOf("━")).toBe((rows[0]?.indexOf("Plans") ?? 0) - 1);
      expect(after).toContain("▌ Root");
      expect(after).toContain("▌ ● #1 · done");
      expect(after).toContain("▌ ⊘ #4 · blocked");
    },
    TIMEOUT,
  );
});

describe("start-up", () => {
  /** Every file in the data folder but the logs. */
  function dataFiles(home: string): string[] {
    return listTree(home).filter((path) => path !== "logs" && !path.startsWith("logs/"));
  }

  test(
    "quit and start again: the startup page opens, the data folder's files stay the same, and git sees no change in the working directory",
    async () => {
      const home = newHome();
      const cwd = workFolder("repo");
      git(cwd, "init", "--quiet");
      git(cwd, "commit", "--quiet", "--allow-empty", "--message", "first");
      await createProject({ cwd, env: { HACOPA_HOME: home }, name: "demo" });
      const before = dataFiles(home);
      const quitOnDocs: PtyOptions["actions"] = [
        { after: [...ready(true), "Pages"], delay: 50, run: (s) => s.write(CTRL_C) },
      ];
      for (const round of [1, 2]) {
        const run = await runTui({ kitty: true, home, cwd, actions: quitOnDocs });
        expect([round, run.exitCode]).toEqual([round, 0]);
        expect(stripSequences(run.output)).toContain("Pages");
        expect(dataFiles(home)).toEqual(before);
        expect(git(cwd, "status", "--porcelain")).toBe("");
      }
    },
    TIMEOUT,
  );

  test(
    "in a folder with no project, it creates one named after the folder, opens it and writes nothing to the folder",
    async () => {
      const home = newHome();
      const cwd = workFolder("repo");
      const run = await runTui({
        kitty: true,
        home,
        cwd,
        actions: [{ after: [...ready(true), "Pages"], delay: 50, run: (s) => s.write(CTRL_C) }],
      });
      expect(run.exitCode).toBe(0);
      expectRestored(run, true);
      expect(stripSequences(run.output)).toContain("repo");
      expect(listProjects({ HACOPA_HOME: home }).map((project) => project.name)).toEqual(["repo"]);
      expect(listTree(cwd)).toEqual([]);
    },
    TIMEOUT,
  );
});
