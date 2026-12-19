// The CLI startup budget: each hacopa call's median against a baseline measured in the same run, in
// interleaved rounds of fresh processes, on a 4,000-ticket project in a temporary data folder.
// Usage: bun scripts/bench-cli.ts [rounds] [--binary <path>]
// With --binary, hacopa is that built binary and each baseline is compiled with the release's build
// flags, so both sides pay the same runtime start-up.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createPage } from "../src/service/pages.ts";
import { openProject } from "../src/service/projects.ts";
import { benchPage } from "../tests/fixtures/markdown/bench-page.ts";
import { buildTicketFixture } from "../tests/fixtures/tickets.ts";
import { median } from "../tests/tui/pty.ts";
import { BUILD_FLAGS } from "./build-release.ts";

const REPO = join(import.meta.dir, "..");
const USAGE =
  "usage: bun scripts/bench-cli.ts [rounds] [--binary <path>], where rounds is a positive whole number";
const args = process.argv.slice(2);
const binaryAt = args.indexOf("--binary");
const binaryArgument = binaryAt >= 0 ? args[binaryAt + 1] : undefined;
if (binaryAt >= 0) {
  if (binaryArgument === undefined || binaryArgument === "" || binaryArgument.startsWith("-")) {
    console.error(USAGE);
    process.exit(2);
  }
  args.splice(binaryAt, 2);
}
const roundsArgument = args[0] ?? "30";
if (args.length > 1 || !/^[1-9][0-9]*$/.test(roundsArgument)) {
  console.error(USAGE);
  process.exit(2);
}
const ROUNDS = Number(roundsArgument);
const BINARY = binaryArgument === undefined ? undefined : resolve(binaryArgument);
const TICKETS = 4000;
const MILESTONES = 20;
const BENCH_PAGE_NAME = "Bench";
const BENCH_PAGE_BYTES = 10_000;

interface Program {
  readonly name: string;
  readonly argv: readonly string[];
  readonly allowedExits?: readonly number[];
}

interface Budget {
  readonly program: Program;
  readonly baseline: Program;
  readonly budgetMs: number;
}

interface Stats {
  readonly median: number;
  readonly min: number;
  readonly max: number;
}

const home = mkdtempSync(join(tmpdir(), "hacopa-bench-cli-"));
const cleanUp = () => rmSync(home, { recursive: true, force: true });

let running: Bun.Subprocess | undefined;
let stopping: Promise<never> | undefined;

// A hacopa child that is still running writes its log into the data folder, so it is stopped
// before the folder is removed.
async function stop(exitCode: number): Promise<never> {
  const child = running;
  if (child !== undefined) {
    child.kill("SIGKILL");
    await child.exited;
  }
  cleanUp();
  process.exit(exitCode);
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.once(signal, () => {
    stopping ??= stop(128 + constants.signals[signal]);
  });
}

const env: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) {
  if (value !== undefined && key !== "DEV" && !key.startsWith("HACOPA_")) env[key] = value;
}
env.HACOPA_HOME = home;

async function run(
  program: Program,
): Promise<{ ms: number; stdout: Uint8Array; stderr: Uint8Array; exitCode: number }> {
  if (stopping !== undefined) await stopping;
  const start = performance.now();
  const child = Bun.spawn([...program.argv], {
    cwd: REPO,
    env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  running = child;
  const [stdout, stderr, exitCode] = await Promise.all([
    child.stdout.bytes(),
    child.stderr.bytes(),
    child.exited,
  ]);
  running = undefined;
  if (stopping !== undefined) await stopping;
  const ms = performance.now() - start;
  const allowed = program.allowedExits ?? [0];
  if (!allowed.includes(exitCode)) {
    throw new Error(`${program.name} exited ${exitCode}: ${new TextDecoder().decode(stderr)}`);
  }
  return { ms, stdout, stderr, exitCode };
}

function shuffled<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let n = copy.length - 1; n > 0; n--) {
    const other = Math.floor(Math.random() * (n + 1));
    [copy[n], copy[other]] = [copy[other] as T, copy[n] as T];
  }
  return copy;
}

/** One warm-up round, then `ROUNDS` rounds, each running every program once in a new order. */
async function measure(programs: readonly Program[]): Promise<Map<Program, Stats>> {
  for (const program of programs) await run(program);
  const times = new Map(programs.map((program) => [program, [] as number[]]));
  for (let round = 0; round < ROUNDS; round++) {
    for (const program of shuffled(programs)) times.get(program)?.push((await run(program)).ms);
  }
  const stats = new Map<Program, Stats>();
  for (const [program, values] of times) {
    stats.set(program, {
      median: median(values),
      min: Math.min(...values),
      max: Math.max(...values),
    });
  }
  return stats;
}

const ms = (n: number) => n.toFixed(1).padStart(7);

function printStats(stats: Map<Program, Stats>): void {
  console.log(
    `  ${"".padEnd(26)} ${"median".padStart(7)} ${"min".padStart(7)} ${"max".padStart(7)}`,
  );
  for (const [program, s] of stats) {
    console.log(`  ${program.name.padEnd(26)} ${ms(s.median)} ${ms(s.min)} ${ms(s.max)} ms`);
  }
}

/** Prints the gap of each budget measured in `stats` and returns the budgets it missed. */
function printGaps(budgets: readonly Budget[], stats: Map<Program, Stats>): Budget[] {
  const missed: Budget[] = [];
  for (const budget of budgets) {
    const gap =
      (stats.get(budget.program)?.median ?? Number.NaN) -
      (stats.get(budget.baseline)?.median ?? Number.NaN);
    const met = gap <= budget.budgetMs;
    if (!met) missed.push(budget);
    const label = `${budget.program.name} - ${budget.baseline.name}`;
    console.log(
      `  ${label.padEnd(44)} ${ms(gap)} ms, budget ${budget.budgetMs} ms: ${met ? "met" : "missed"}`,
    );
  }
  return missed;
}

type Baseline = "empty" | "list-tickets" | "check-page";

function fromSource(name: Baseline, ...rest: string[]): string[] {
  return [process.execPath, `scripts/bench-cli/${name}.ts`, ...rest];
}

/** Each baseline compiled as the release compiles hacopa, in the data folder, which goes at the end. */
async function compiledBaselines(): Promise<(name: Baseline, ...rest: string[]) => string[]> {
  const folder = join(home, "baselines");
  mkdirSync(folder);
  for (const name of ["empty", "list-tickets", "check-page"] as const) {
    const entry = join(REPO, "scripts/bench-cli", `${name}.ts`);
    if (stopping !== undefined) await stopping;
    const build = Bun.spawn([process.execPath, "build", ...BUILD_FLAGS, entry, "--outfile", name], {
      cwd: folder,
      stdout: "pipe",
      stderr: "pipe",
    });
    running = build;
    const exitCode = await build.exited;
    running = undefined;
    if (stopping !== undefined) await stopping;
    if (exitCode !== 0) {
      throw new Error(`compiling ${name}.ts failed: ${await new Response(build.stderr).text()}`);
    }
  }
  return (name, ...rest) => [join(folder, name), ...rest];
}

let failed: Budget[] = [];
const started = performance.now();
try {
  const fixture = await buildTicketFixture({
    home,
    tickets: TICKETS,
    dependencies: TICKETS / 2,
    milestones: MILESTONES,
  });
  const pageBody = benchPage(BENCH_PAGE_BYTES);
  const project = await openProject(
    { id: fixture.id, name: fixture.name, folders: [] },
    fixture.env,
  );
  try {
    await createPage(project, { name: BENCH_PAGE_NAME, body: pageBody });
  } finally {
    await project.close();
  }

  const baseline = BINARY === undefined ? fromSource : await compiledBaselines();
  const hacopa = (...rest: string[]) =>
    BINARY === undefined ? [process.execPath, "src/main.ts", ...rest] : [BINARY, ...rest];
  const empty: Program = { name: "empty script", argv: baseline("empty") };
  const bare: Program = {
    name: "bare list",
    argv: baseline("list-tickets", fixture.databasePath),
  };
  const bareCheck: Program = {
    name: "bare page check",
    argv: baseline("check-page", fixture.databasePath, BENCH_PAGE_NAME),
    allowedExits: [0, 1],
  };
  const version: Program = { name: "hacopa --version", argv: hacopa("--version") };
  const list: Program = {
    name: "hacopa ticket list --json",
    argv: hacopa("ticket", "list", "--json", "--project", fixture.name),
  };
  const pageShow: Program = {
    name: "hacopa page show --json",
    argv: hacopa("page", "show", BENCH_PAGE_NAME, "--json", "--project", fixture.name),
  };
  const pageCheck: Program = {
    name: "hacopa page check --json",
    argv: hacopa("page", "check", BENCH_PAGE_NAME, "--json", "--project", fixture.name),
    allowedExits: [0, 1],
  };
  const budgets: Budget[] = [
    { program: version, baseline: empty, budgetMs: 15 },
    { program: list, baseline: bare, budgetMs: 25 },
    { program: pageCheck, baseline: bareCheck, budgetMs: 20 },
    { program: pageCheck, baseline: pageShow, budgetMs: 10 },
  ];

  // The baselines must print what hacopa prints, so each gap is hacopa's own cost.
  const [bareOut, listOut] = [(await run(bare)).stdout, (await run(list)).stdout];
  if (Buffer.compare(bareOut, listOut) !== 0) {
    throw new Error("the bare list does not print the same bytes as hacopa ticket list --json");
  }
  const [bareCheckRes, pageCheckRes] = [await run(bareCheck), await run(pageCheck)];
  if (
    bareCheckRes.exitCode !== pageCheckRes.exitCode ||
    Buffer.compare(bareCheckRes.stdout, pageCheckRes.stdout) !== 0 ||
    Buffer.compare(bareCheckRes.stderr, pageCheckRes.stderr) !== 0
  ) {
    throw new Error("the bare page check does not match hacopa page check --json");
  }

  console.log(
    `CLI startup${BINARY === undefined ? "" : ` of ${BINARY}`}: bun ${Bun.version}, ` +
      `${process.platform} ${process.arch}, ${TICKETS} tickets ` +
      `(${listOut.length} bytes of JSON, the same from both lists), ` +
      `${pageBody.length}-byte bench page, ${ROUNDS} interleaved rounds`,
  );
  console.log(
    "A missed budget is measured again with its pair alone; it fails only if both runs miss.",
  );
  const stats = await measure([empty, bare, bareCheck, version, list, pageShow, pageCheck]);
  printStats(stats);
  const missed = printGaps(budgets, stats);
  for (const budget of missed) {
    console.log(`again: ${budget.program.name} and ${budget.baseline.name}`);
    const again = await measure([budget.baseline, budget.program]);
    printStats(again);
    failed = [...failed, ...printGaps([budget], again)];
  }
  const total = ((performance.now() - started) / 1000).toFixed(1);
  console.log(`CLI startup budget ${failed.length === 0 ? "met" : "missed"} (${total} s)`);
} finally {
  cleanUp();
}
process.exitCode = failed.length === 0 ? 0 : 1;
