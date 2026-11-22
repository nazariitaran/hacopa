// The CLI startup budget: each hacopa call's median against a baseline measured in the same run, in
// interleaved rounds of fresh processes, on a 4,000-ticket project in a temporary data folder.
// Usage: bun scripts/bench-cli.ts [rounds]
import { mkdtempSync, rmSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { join } from "node:path";
import { buildTicketFixture } from "../tests/fixtures/tickets.ts";
import { median } from "../tests/tui/pty.ts";

const REPO = join(import.meta.dir, "..");
const roundsArgument = process.argv[2] ?? "30";
if (!/^[1-9][0-9]*$/.test(roundsArgument)) {
  console.error(
    "usage: bun scripts/bench-cli.ts [rounds], where rounds is a positive whole number",
  );
  process.exit(2);
}
const ROUNDS = Number(roundsArgument);
const TICKETS = 4000;

interface Program {
  readonly name: string;
  readonly argv: readonly string[];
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

async function run(program: Program): Promise<{ ms: number; stdout: Uint8Array }> {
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
    child.stderr.text(),
    child.exited,
  ]);
  running = undefined;
  if (stopping !== undefined) await stopping;
  const ms = performance.now() - start;
  if (exitCode !== 0) throw new Error(`${program.name} exited ${exitCode}: ${stderr}`);
  return { ms, stdout };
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

let failed: Budget[] = [];
const started = performance.now();
try {
  const fixture = await buildTicketFixture({ home, tickets: TICKETS, dependencies: TICKETS / 2 });
  const empty = { name: "empty script", argv: [process.execPath, "scripts/bench-cli/empty.ts"] };
  const bare = {
    name: "bare list",
    argv: [process.execPath, "scripts/bench-cli/list-tickets.ts", fixture.databasePath],
  };
  const version = {
    name: "hacopa --version",
    argv: [process.execPath, "src/main.ts", "--version"],
  };
  const list = {
    name: "hacopa ticket list --json",
    argv: [process.execPath, "src/main.ts", "ticket", "list", "--json", "--project", fixture.name],
  };
  const budgets: Budget[] = [
    { program: version, baseline: empty, budgetMs: 10 },
    { program: list, baseline: bare, budgetMs: 20 },
  ];

  // The baseline must print what hacopa prints, so the gap is hacopa's own cost.
  const [bareOut, listOut] = [(await run(bare)).stdout, (await run(list)).stdout];
  if (Buffer.compare(bareOut, listOut) !== 0) {
    throw new Error("the bare list does not print the same bytes as hacopa ticket list --json");
  }

  console.log(
    `CLI startup: bun ${Bun.version}, ${process.platform} ${process.arch}, ${TICKETS} tickets ` +
      `(${listOut.length} bytes of JSON, the same from both lists), ${ROUNDS} interleaved rounds`,
  );
  console.log(
    "A missed budget is measured again with its pair alone; it fails only if both runs miss.",
  );
  const stats = await measure([empty, bare, version, list]);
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
