import { expect, test } from "bun:test";
import { join } from "node:path";
import { HOSTILE } from "../../fixtures/markdown/hostile.ts";

const ONE = join(import.meta.dir, "hostile-one.ts");
const PARSE_LIMIT_MS = 1000;
const KILL_AFTER_MS = 20_000;
const PARALLEL = 4;

interface Outcome {
  readonly ms: number;
  readonly control: boolean;
}

async function runOne(index: number): Promise<Outcome | string> {
  const child = Bun.spawn([process.execPath, ONE, String(index)], {
    stdout: "pipe",
    stderr: "pipe",
    timeout: KILL_AFTER_MS,
  });
  const [stdout, stderr, code] = await Promise.all([
    child.stdout.text(),
    child.stderr.text(),
    child.exited,
  ]);
  if (code !== 0) return `exited ${code} ${child.signalCode ?? ""}: ${stderr.slice(-300)}`;
  return JSON.parse(stdout.trim().split("\n").at(-1) ?? "{}") as Outcome;
}

test(
  "each hostile input, in a process of its own, finishes and parses in under a second",
  async () => {
    expect(HOSTILE.length).toBe(109);
    const outcomes: (Outcome | string)[] = new Array(HOSTILE.length);
    let nextIndex = 0;
    const worker = async () => {
      for (let i = nextIndex++; i < HOSTILE.length; i = nextIndex++) outcomes[i] = await runOne(i);
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    // A case over the limit is measured again alone, since other processes share the machine.
    for (const [i, outcome] of outcomes.entries()) {
      if (typeof outcome !== "string" && outcome.ms >= PARSE_LIMIT_MS)
        outcomes[i] = await runOne(i);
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
    console.log(
      `${HOSTILE.length} hostile inputs; slowest parse ${slowest.toFixed(0)} ms ` +
        `(${HOSTILE[times.indexOf(slowest)]?.[0]})`,
    );
    expect(slowest).toBeLessThan(PARSE_LIMIT_MS);
  },
  10 * 60_000,
);
