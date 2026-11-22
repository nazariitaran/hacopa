// Start-up under a pty: time from spawn to the first frame of one-line.tsx, and whether early keys arrive.
// Usage: bun pty-first-frame.ts [runs] [series]
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { median, runPty } from "./pty.ts";

const here = import.meta.dir;
const runs = Number(process.argv[2] ?? 10);
const series = Number(process.argv[3] ?? 2);
const TEXT = "one-line";
const QUIT = "\x03";

interface Times {
  firstByte: number;
  altScreen: number;
  // The first synchronized-output frame, blank or not.
  firstPaint: number;
  // The first frame that holds the app's text.
  firstFrame: number;
}

function times(chunks: { t: number; text: string }[]): Times {
  const at = (pred: (s: string) => boolean) => chunks.find((c) => pred(c.text))?.t ?? Number.NaN;
  return {
    // The pty echoes keys typed before raw mode; the program's own first write starts with an escape.
    firstByte: at((s) => s.includes("\x1b")),
    altScreen: at((s) => s.includes("\x1b[?1049h")),
    firstPaint: at((s) => s.includes("\x1b[?2026h\x1b[?25l\x1b[1;1H")),
    firstFrame: at((s) => s.includes(TEXT)),
  };
}

let missedQuits = 0;

async function startOnce(kittyReplies: boolean): Promise<Times> {
  const run = await runPty({
    argv: ["bun", "one-line.tsx"],
    cwd: here,
    kittyReplies,
    // The later quits only count when the first one was lost; missedQuits reports it.
    inputs: [
      { after: TEXT, delay: 50, data: QUIT },
      { after: TEXT, delay: 1500, data: QUIT },
      { after: TEXT, delay: 3000, data: QUIT },
    ],
  });
  if (run.exitCode !== 0) throw new Error(`one-line exited ${run.exitCode} ${run.signalCode}`);
  const t = times(run.chunks);
  const exit = run.chunks.find((c) => c.text.includes("\x1b[?1049l"))?.t ?? 0;
  if (exit - t.firstFrame > 1000) missedQuits++;
  return t;
}

function stats(label: string, values: number[]): string {
  const f = (n: number) => n.toFixed(1).padStart(6);
  return `${label.padEnd(12)} median ${f(median(values))}  min ${f(Math.min(...values))}  max ${f(Math.max(...values))} ms`;
}

async function baseline(label: string, code: string): Promise<void> {
  const values: number[] = [];
  for (let i = 0; i < runs; i++) {
    const run = await runPty({ argv: ["bun", "-e", code], cwd: here });
    values.push(run.chunks.find((c) => c.text.includes("ready"))?.t ?? Number.NaN);
  }
  console.log(stats(label, values));
}

console.log(`bun ${Bun.version}, ${process.platform} ${process.arch}, ${runs} runs per series`);
for (const kittyReplies of [false, true]) {
  console.log(`\nterminal: ${kittyReplies ? "answers the queries as a Kitty-protocol terminal" : "answers no query"}`);
  await startOnce(kittyReplies); // warm-up, excluded
  for (let s = 1; s <= series; s++) {
    const all: Times[] = [];
    for (let i = 0; i < runs; i++) all.push(await startOnce(kittyReplies));
    console.log(`series ${s}`);
    console.log(stats("  first byte", all.map((t) => t.firstByte)));
    console.log(stats("  alt screen", all.map((t) => t.altScreen)));
    console.log(stats("  first paint", all.map((t) => t.firstPaint)));
    console.log(stats("  first frame", all.map((t) => t.firstFrame)));
    console.log(`  first frame, each run: ${all.map((t) => t.firstFrame.toFixed(0)).join(" ")}`);
  }
  console.log(`  runs where the first ctrl+c, 50 ms after the first frame, did not quit: ${missedQuits}`);
  missedQuits = 0;
}

console.log("\nbaselines (time to the word 'ready' on the pty)");
await baseline("bun -e", "process.stdout.write('ready')");
await baseline("import react", "await import('@opentui/react'); process.stdout.write('ready')");

console.log("\nearly keys: 'a' sent at an offset after spawn; does the app's key handler get it?");
console.log("  (byte = the renderer's first terminal write; frame = the first frame with the app's text)");
const folder = mkdtempSync(join(tmpdir(), "opentui-keys-"));
const buckets = { beforeFirstByte: [0, 0], beforeFirstFrame: [0, 0], afterFirstFrame: [0, 0] };
const stripEscapes = (s: string) =>
  s.replace(/\x1b(\[[0-9;?<>=$ ]*[A-Za-z~]|\][^\x07\x1b]*(\x07|\x1b\\)|P[^\x1b]*\x1b\\|_[^\x1b]*\x1b\\|.)/g, "");
for (const offset of [0, 25, 50, 60, 70, 80, 90, 100, 150, 200, 500]) {
  const results: string[] = [];
  for (let i = 0; i < 3; i++) {
    const log = join(folder, `keys-${offset}-${i}.log`);
    const run = await runPty({
      argv: ["bun", "one-line.tsx"],
      cwd: here,
      env: { KEY_LOG: log },
      inputs: [
        { at: offset, data: "a" },
        { after: TEXT, delay: Math.max(600, offset + 100), data: QUIT },
      ],
    });
    let keys = "";
    try {
      keys = readFileSync(log, "utf8");
    } catch {}
    const got = keys.split("\n").some((l) => l.startsWith("a "));
    const t = times(run.chunks);
    // The pty echoes a key typed before the app turns echo off; it shows as a literal "a" in the output.
    const echoed = stripEscapes(run.output).replaceAll("hello from one-line", "").includes("a");
    const bucket =
      offset < t.firstByte ? "beforeFirstByte" : offset < t.firstFrame ? "beforeFirstFrame" : "afterFirstFrame";
    buckets[bucket][got ? 0 : 1]++;
    results.push(
      `${got ? "arrived" : "dropped"}${echoed ? "+echoed" : ""} (byte ${t.firstByte.toFixed(0)}, frame ${t.firstFrame.toFixed(0)})`,
    );
  }
  console.log(`  at ${String(offset).padStart(3)} ms: ${results.join(", ")}`);
}
for (const [name, [arrived, dropped]] of Object.entries(buckets)) {
  console.log(`  sent ${name}: ${arrived} arrived, ${dropped} dropped`);
}
rmSync(folder, { recursive: true, force: true });
