// Proves a built hacopa binary works: the CLI and the TUI, in a temporary data folder and working
// folder, never the real ones. It stops at the first step that fails and names it.
// Usage: bun scripts/smoke-binary.ts <binary>
// It also runs compiled, on a machine with no Bun: the version it expects is built in.
import { Database } from "bun:sqlite";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import pkg from "../package.json" with { type: "json" };
import { SCHEMA_VERSION } from "../src/store/sqlite/database.ts";
import projectV1 from "../tests/fixtures/databases/project-v1.db" with { type: "file" };
import { runPty } from "../tests/tui/pty.ts";

/** Every file of `tests/fixtures/databases/`, built in so a compiled run has them. */
export const RELEASED_DATABASES: readonly { readonly file: string; readonly path: string }[] = [
  { file: "project-v1.db", path: projectV1 },
];

// The rule under the header is drawn in one piece, so it marks the first frame.
const FIRST_FRAME = "─".repeat(8);
const TICKET = "Smoke ticket";
const NEWER = "99.0.0";
/** Nothing listens on the discard port, so a check pointed at it finds the network down. */
const NO_NETWORK = "http://127.0.0.1:9/latest.json http://127.0.0.1:9/latest";

class StepFailed extends Error {}

interface Output {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

function check(holds: boolean, what: string, output?: Output): void {
  if (holds) return;
  const shown = output === undefined ? "" : `\n${`${output.stdout}${output.stderr}`.trim()}`;
  throw new StepFailed(`${what}${shown}`);
}

/**
 * A data folder holding only a copy of `database`, registered with no folder, so `--project` opens
 * it; the copy's `user_version` is `stamp` when given.
 */
async function dataFolderWith(
  root: string,
  database: string,
  stamp?: number,
): Promise<{ home: string; name: string; path: string }> {
  const home = mkdtempSync(join(root, "data-"));
  const staged = join(home, "staged.db");
  await Bun.write(staged, Bun.file(database));
  const db = new Database(staged);
  let id: string;
  let name: string;
  try {
    const setting = (key: string) =>
      db.query<{ value: string }, [string]>("SELECT value FROM setting WHERE key = ?").get(key)
        ?.value ?? "";
    id = setting("project-id");
    name = setting("project-name");
    if (stamp !== undefined) db.run(`PRAGMA user_version = ${stamp}`);
  } finally {
    db.close();
  }
  const folder = join(home, "projects", id);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const path = join(folder, "project.db");
  await Bun.write(path, Bun.file(staged));
  rmSync(staged);
  const registry = { version: 1, projects: [{ id, name, folders: [] }] };
  writeFileSync(join(home, "registry.json"), `${JSON.stringify(registry)}\n`);
  return { home, name, path };
}

function userVersionOf(path: string): number {
  const db = new Database(path, { readonly: true });
  try {
    return db.query<{ user_version: number }, []>("PRAGMA user_version").get()?.user_version ?? 0;
  } finally {
    db.close();
  }
}

function json(output: Output, stream: "stdout" | "stderr" = "stdout"): unknown {
  try {
    return JSON.parse(output[stream]);
  } catch {
    throw new StepFailed(`${stream} is not JSON\n${output[stream]}`);
  }
}

async function main(argv: readonly string[]): Promise<void> {
  if (argv.length !== 1 || argv[0] === "" || argv[0]?.startsWith("-")) {
    process.stderr.write("usage: bun scripts/smoke-binary.ts <binary>\n");
    process.exit(2);
  }
  const binary = resolve(argv[0] as string);
  const version = pkg.version;

  const root = mkdtempSync(join(tmpdir(), "hacopa-smoke-"));
  const home = join(root, "data");
  const work = join(root, "work");
  const user = join(root, "home");
  // The TUI writes OpenTUI's native library into TMPDIR on its first run, which this run is.
  const temp = join(root, "tmp");
  for (const folder of [work, user, temp]) mkdirSync(folder);
  // Bait for the autoloading a compiled Bun binary does by default: the working folder is the
  // user's project, whose `.env` and `bunfig.toml` preload must not reach hacopa.
  const preloaded = join(root, "preload-ran");
  // A log level of error would keep every call's info line out of the log.
  writeFileSync(join(work, ".env"), "HACOPA_LOG_LEVEL=error\n");
  writeFileSync(
    join(work, "preload.ts"),
    `require("node:fs").writeFileSync(${JSON.stringify(preloaded)}, "");\n`,
  );
  writeFileSync(join(work, "bunfig.toml"), 'preload = ["./preload.ts"]\n');
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: user,
    TMPDIR: temp,
    TERM: "xterm-256color",
    HACOPA_HOME: home,
    // The TUI's update check never reaches the real network from here.
    HACOPA_TEST_UPDATE_SOURCES: NO_NETWORK,
  };

  function cli(args: readonly string[], stdin?: string, dataHome = home): Output {
    const result = Bun.spawnSync([binary, ...args], {
      cwd: work,
      env: { ...env, HACOPA_HOME: dataHome },
      stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(stdin),
      stdout: "pipe",
      stderr: "pipe",
    });
    return {
      exitCode: result.exitCode,
      stdout: result.stdout.toString(),
      stderr: result.stderr.toString(),
    };
  }

  const steps: [string, () => void | Promise<void>][] = [
    [
      "--version prints the package.json version",
      () => {
        const out = cli(["--version"]);
        check(out.exitCode === 0 && out.stdout.trim() === version, `expected ${version}`, out);
      },
    ],
    [
      "a folder with no project is no-project",
      () => {
        const out = cli(["ticket", "list", "--json"]);
        const error = (json(out, "stderr") as { error?: { code?: string } }).error;
        check(out.exitCode === 1 && error?.code === "no-project", "expected no-project", out);
      },
    ],
    [
      "init makes a project",
      () => {
        const out = cli(["init", "--name", "smoke", "--json"]);
        check(out.exitCode === 0, "init failed", out);
      },
    ],
    [
      "ticket create takes its description on stdin",
      () => {
        const body = "A body from stdin, with **markdown**.";
        const args = ["ticket", "create", "--title", TICKET, "--description", "-", "--tag", "cli"];
        const out = cli([...args, "--json"], body);
        const ticket = json(out) as { id?: number; description?: string };
        check(
          out.exitCode === 0 && ticket.id === 1 && ticket.description === body,
          "wrong ticket",
          out,
        );
      },
    ],
    [
      "ticket list lists it",
      () => {
        const out = cli(["ticket", "list", "--json"]);
        const titles = (json(out) as { title: string }[]).map((ticket) => ticket.title);
        check(out.exitCode === 0 && titles.join() === TICKET, "wrong list", out);
      },
    ],
    [
      "page check reads a page with a link and a diagram",
      () => {
        const body = "# Notes\n\nSee [[#1]].\n\n```mermaid\nflowchart TD\n  A --> B\n```\n";
        check(
          cli(["page", "create", "Notes", "--body", "-", "--json"], body).exitCode === 0,
          "page create failed",
        );
        const out = cli(["page", "check", "Notes", "--json"]);
        const problems = (json(out) as { problems?: unknown[] }).problems;
        check(out.exitCode === 0 && problems?.length === 0, "expected no problems", out);
      },
    ],
    [
      "page check finds a broken link",
      () => {
        const out = cli(["page", "check", "--body", "-", "--json"], "See [[Missing]].\n");
        const error = (json(out, "stderr") as { error?: { details?: { rule?: string } } }).error;
        check(
          out.exitCode === 1 && error?.details?.rule === "page-problems",
          "expected page-problems",
          out,
        );
      },
    ],
    [
      "syntax prints the embedded reference",
      () => {
        const out = cli(["syntax"]);
        check(
          out.exitCode === 0 && out.stdout.includes("::ticket-list"),
          "no ::ticket-list in it",
          out,
        );
      },
    ],
    [
      "skill show prints the embedded skill, and skill install writes its stub",
      () => {
        const shown = cli(["skill", "show", "docs"]);
        check(
          shown.exitCode === 0 && shown.stdout.includes("# hacopa: pages"),
          "no docs topic in it",
          shown,
        );
        const installed = cli(["skill", "install", "--agent", "claude", "--json"]);
        const stub = join(user, ".claude", "skills", "hacopa", "SKILL.md");
        check(
          installed.exitCode === 0 &&
            existsSync(stub) &&
            readFileSync(stub, "utf8").includes("hacopa skill show"),
          "no stub in the agent's folder",
          installed,
        );
      },
    ],
    [
      "project list names the project",
      () => {
        const out = cli(["project", "list", "--json"]);
        const names = (json(out) as { name: string }[]).map((project) => project.name);
        check(out.exitCode === 0 && names.includes("smoke"), "smoke is not listed", out);
      },
    ],
    [
      "the working folder's .env and bunfig.toml stay out",
      () => {
        check(!existsSync(preloaded), "the bunfig.toml preload ran");
        // `--version` logs before the log level is read, so the line looked for is init's.
        const out = cli(["logs", "--json"]);
        const calls = (json(out) as { event: string; command?: string }[]).filter(
          (line) => line.event === "cli.call" && line.command === "init",
        );
        check(out.exitCode === 0 && calls.length === 1, "the .env log level was read", out);
      },
    ],
    [
      "it opens a copy of each released database at this build's schema version",
      async () => {
        for (const released of RELEASED_DATABASES) {
          const copy = await dataFolderWith(root, released.path);
          const out = cli(
            ["ticket", "list", "--project", copy.name, "--json"],
            undefined,
            copy.home,
          );
          const tickets = out.exitCode === 0 ? (json(out) as unknown[]) : [];
          check(tickets.length > 0, `${released.file} did not open with its tickets`, out);
          check(
            userVersionOf(copy.path) === SCHEMA_VERSION,
            `${released.file} is not at schema version ${SCHEMA_VERSION}`,
          );
        }
      },
    ],
    [
      "it refuses a database newer than itself with schema-version",
      async () => {
        const newer = SCHEMA_VERSION + 1;
        const [released] = RELEASED_DATABASES;
        if (released === undefined) throw new StepFailed("no released database is built in");
        const copy = await dataFolderWith(root, released.path, newer);
        const out = cli(["ticket", "list", "--project", copy.name, "--json"], undefined, copy.home);
        const error = (json(out, "stderr") as { error?: { code?: string } }).error;
        check(
          out.exitCode === 1 && error?.code === "schema-version",
          "expected schema-version",
          out,
        );
        check(userVersionOf(copy.path) === newer, "the newer database was changed");
        const files = readdirSync(join(copy.path, ".."));
        check(!files.some((file) => file.startsWith("project-v")), "the newer database got a copy");
      },
    ],
    [
      "the TUI draws the ticket and quits on ctrl+c",
      async () => {
        const set = cli(["settings", "set", "startupPage", "board", "--json"]);
        check(set.exitCode === 0, "settings set failed", set);
        const run = await runPty({
          argv: [binary],
          env,
          cwd: work,
          cols: 100,
          rows: 30,
          timeoutMs: 15_000,
          actions: [
            { after: [FIRST_FRAME, TICKET], delay: 200, run: (session) => session.write("\x03") },
          ],
        });
        check(run.output.includes(TICKET), "the ticket was never drawn");
        check(run.exitCode === 0, `the TUI exited ${run.exitCode ?? run.signalCode}`);
        const out = cli(["logs", "--json"]);
        const events = (json(out) as { event: string }[]).map((line) => line.event);
        check(
          events.includes("tui.start") && events.includes("tui.exit"),
          "no tui.start and tui.exit in the log",
          out,
        );
      },
    ],
    [
      "the TUI shows a newer release, then asks again only after a day",
      async () => {
        const asked: string[] = [];
        const server = Bun.serve({
          port: 0,
          hostname: "127.0.0.1",
          fetch(request) {
            asked.push(`${request.method} ${new URL(request.url).pathname}`);
            return Response.json({ version: NEWER });
          },
        });
        const cache = join(home, "update-check.json");
        rmSync(cache, { force: true });
        const base = `http://127.0.0.1:${server.port}`;
        const shown = `hacopa ${NEWER} is available`;
        const start = () =>
          runPty({
            argv: [binary],
            env: { ...env, HACOPA_TEST_UPDATE_SOURCES: `${base}/latest.json ${base}/latest` },
            cwd: work,
            cols: 100,
            rows: 30,
            timeoutMs: 15_000,
            actions: [
              { after: [FIRST_FRAME, shown], delay: 200, run: (session) => session.write("\x03") },
            ],
          });
        try {
          for (const run of ["first", "second"]) {
            const ran = await start();
            check(ran.output.includes(shown), `the ${run} start showed no newer release`);
            check(ran.exitCode === 0, `the TUI exited ${ran.exitCode ?? ran.signalCode}`);
            check(asked.join(", ") === "GET /latest.json", `the server saw ${asked.join(", ")}`);
          }
        } finally {
          server.stop(true);
        }
        const kept = JSON.parse(readFileSync(cache, "utf8")) as { latest?: unknown };
        check(kept.latest === NEWER, `update-check.json holds ${JSON.stringify(kept)}`);
      },
    ],
  ];

  try {
    for (const [name, step] of steps) {
      try {
        await step();
      } catch (error) {
        if (!(error instanceof StepFailed)) throw error;
        process.stderr.write(`smoke-binary: ${name}: ${error.message}\n`);
        process.exitCode = 1;
        return;
      }
      process.stdout.write(`ok  ${name}\n`);
    }
    process.stdout.write(`${binary} works\n`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

if (import.meta.main) await main(process.argv.slice(2));
