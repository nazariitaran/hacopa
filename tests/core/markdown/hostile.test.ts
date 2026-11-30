import { expect, test } from "bun:test";
import { join } from "node:path";
import { HOSTILE } from "../../fixtures/markdown/hostile.ts";

const ONE = join(import.meta.dir, "hostile-one.ts");
const PARSE_LIMIT_MS = 1000;
const KILL_AFTER_MS = 60_000;
const PARALLEL = 4;

interface Outcome {
  readonly index: number;
  readonly ms: number;
  readonly control: boolean;
}

async function runRange(start: number, end: number): Promise<(Outcome | string)[]> {
  const child = Bun.spawn([process.execPath, ONE, String(start), String(end)], {
    stdout: "pipe",
    stderr: "pipe",
    timeout: KILL_AFTER_MS,
  });
  const [stdout, stderr, code] = await Promise.all([
    child.stdout.text(),
    child.stderr.text(),
    child.exited,
  ]);
  const lines = stdout
    .trim()
    .split("\n")
    .filter((line) => line.length > 0);
  const results: (Outcome | string)[] = new Array(end - start);
  for (const line of lines) {
    const parsed = JSON.parse(line) as Outcome;
    results[parsed.index - start] = parsed;
  }
  if (code !== 0) {
    const message = `exited ${code} ${child.signalCode ?? ""}: ${stderr.slice(-300)}`;
    for (let i = 0; i < results.length; i++) {
      if (results[i] === undefined) results[i] = message;
    }
  }
  return results;
}

test(
  "each hostile input finishes in an isolated worker and parses in under a second",
  async () => {
    expect(HOSTILE.length).toBeGreaterThan(0);
    const batchSize = Math.ceil(HOSTILE.length / PARALLEL);
    const ranges: [number, number][] = [];
    for (let start = 0; start < HOSTILE.length; start += batchSize) {
      ranges.push([start, Math.min(start + batchSize, HOSTILE.length)]);
    }
    const batches = await Promise.all(ranges.map(([start, end]) => runRange(start, end)));
    const outcomes: (Outcome | string)[] = batches.flat();
    // A case over the limit is measured again alone, since other workers share the machine.
    for (const [i, outcome] of outcomes.entries()) {
      if (typeof outcome !== "string" && outcome.ms >= PARSE_LIMIT_MS) {
        const [retried] = await runRange(i, i + 1);
        outcomes[i] = retried ?? "missing retry outcome";
      }
    }
    const problems = outcomes.flatMap((outcome, i) => {
      const title = HOSTILE[i]?.[0] ?? String(i);
      if (typeof outcome === "string") return [`${title}: ${outcome}`];
      if (outcome.ms >= PARSE_LIMIT_MS) return [`${title}: parsed in ${outcome.ms.toFixed(0)} ms`];
      if (outcome.control) return [`${title}: control characters left in the output`];
      return [];
    });
    expect(problems).toEqual([]);
    const times = outcomes.map((o) => (typeof o === "string" ? 0 : o.ms));
    const slowest = Math.max(...times);
    expect(slowest).toBeLessThan(PARSE_LIMIT_MS);
  },
  10 * 60_000,
);
