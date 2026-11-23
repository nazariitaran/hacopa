// Time from launch to first frame, under a pty: hacopa against a one-line OpenTUI app, interleaved,
// in a terminal that answers no query and in one that answers like a Kitty terminal.
// Usage: bun scripts/bench-tui-start.ts [runs]
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProject } from "../src/service/projects.ts";
import { median, runPty, timeOf } from "../tests/tui/pty.ts";

const REPO = join(import.meta.dir, "..");
const runs = Number(process.argv[2] ?? 10);
// hacopa's first frame comes within this much of the one-line app's.
const BUDGET_MS = 100;

const home = mkdtempSync(join(tmpdir(), "hacopa-bench-"));
const env: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) {
  if (value !== undefined && key !== "DEV") env[key] = value;
}
env.HACOPA_HOME = home;
// hacopa runs in a folder that opens a project, so it starts on its startup page.
const work = mkdtempSync(join(tmpdir(), "hacopa-bench-work-"));
await createProject({ cwd: work, env: { HACOPA_HOME: home }, name: "bench" });

const APPS = [
  {
    name: "one-line",
    argv: [process.execPath, join(REPO, "spikes/opentui-0.9.2/one-line.tsx")],
    text: "one-line",
  },
  { name: "hacopa", argv: [process.execPath, join(REPO, "src/main.ts")], text: "hacopa" },
];

async function firstFrame(app: (typeof APPS)[number], kittyReplies: boolean): Promise<number> {
  const run = await runPty({
    argv: app.argv,
    env,
    cwd: app.name === "hacopa" ? work : REPO,
    kittyReplies,
    actions: [{ after: app.text, delay: 50, run: (session) => session.write("\x03") }],
  });
  const at = timeOf(run, app.text);
  if (run.exitCode !== 0 || Number.isNaN(at)) {
    throw new Error(`${app.name} exited ${run.exitCode} ${run.signalCode}, first frame ${at}`);
  }
  return at;
}

const f = (n: number) => n.toFixed(1).padStart(6);
let met = true;
try {
  console.log(`bun ${Bun.version}, ${process.platform} ${process.arch}, ${runs} runs each`);
  for (const kittyReplies of [false, true]) {
    const kind = kittyReplies ? "answers like a Kitty terminal" : "answers no query";
    for (const app of APPS) await firstFrame(app, kittyReplies);
    const times = new Map(APPS.map((app) => [app.name, [] as number[]]));
    for (let i = 0; i < runs; i++) {
      for (const app of APPS) times.get(app.name)?.push(await firstFrame(app, kittyReplies));
    }
    console.log(`\nterminal ${kind}: first frame`);
    for (const [name, values] of times) {
      const stats = `median ${f(median(values))}  min ${f(Math.min(...values))}  max ${f(Math.max(...values))}`;
      console.log(`  ${name.padEnd(9)} ${stats} ms`);
    }
    const gap = median(times.get("hacopa") ?? []) - median(times.get("one-line") ?? []);
    met &&= gap <= BUDGET_MS;
    console.log(`  hacopa - one-line: ${gap.toFixed(1)} ms (budget ${BUDGET_MS} ms)`);
  }
  console.log(`\nbudget ${met ? "met" : "missed"}`);
} finally {
  rmSync(home, { recursive: true, force: true });
  rmSync(work, { recursive: true, force: true });
}
process.exitCode = met ? 0 : 1;
