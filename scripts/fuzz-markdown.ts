// The full differential fuzz of the markdown parser: CommonMark pages against commonmark.js with
// seeds 1, 2 and 3, and GFM pages against micromark with seeds 5 and 6. `rounds` is the number of
// CommonMark pages per seed, 100,000 by default; each GFM seed runs half as many. Exits 1 when a
// difference is not a listed deviation or the parser throws.
// Usage: bun scripts/fuzz-markdown.ts [rounds]
import {
  DEVIATIONS,
  fuzzCommonMark,
  fuzzGfm,
  GFM_DEVIATIONS,
} from "../tests/core/markdown/differential.ts";

const roundsArgument = process.argv[2] ?? "100000";
if (!/^[1-9][0-9]*$/.test(roundsArgument)) {
  console.error("usage: bun scripts/fuzz-markdown.ts [rounds], rounds a positive whole number");
  process.exit(2);
}
const rounds = Number(roundsArgument);
const SHOWN = 10;
let failed = false;

console.log(`bun ${Bun.version}, ${process.platform} ${process.arch}`);
for (const seed of [1, 2, 3]) {
  const run = fuzzCommonMark(rounds, seed);
  console.log(
    `CommonMark, seed ${seed}: ${run.cases} pages, ${run.differ} differ from commonmark.js, ` +
      `${run.unexplained.length} unexplained, ${run.threw.length} threw (${run.ms.toFixed(0)} ms)`,
  );
  for (const [deviation, count] of Object.entries(run.explained)) {
    console.log(`  ${deviation.padEnd(11)} ${String(count).padStart(6)}`);
  }
  for (const line of [...run.threw, ...run.unexplained].slice(0, SHOWN)) console.log(`  ${line}`);
  if (run.unexplained.length > 0 || run.threw.length > 0) failed = true;
}
for (const seed of [5, 6]) {
  const run = fuzzGfm(Math.max(1, Math.floor(rounds / 2)), seed);
  console.log(
    `GFM, seed ${seed}: ${run.cases} pages, ${run.differ} differ from micromark-gfm, ` +
      `${run.differences.length} unexplained, ${run.threw.length} threw (${run.ms.toFixed(0)} ms)`,
  );
  for (const [deviation, count] of Object.entries(run.explained)) {
    console.log(`  ${deviation.padEnd(11)} ${String(count).padStart(6)}`);
  }
  for (const line of [...run.threw, ...run.differences].slice(0, SHOWN)) console.log(`  ${line}`);
  if (run.differences.length > 0 || run.threw.length > 0) failed = true;
}
console.log("Deviations:");
for (const [deviation, why] of Object.entries({ ...DEVIATIONS, ...GFM_DEVIATIONS })) {
  console.log(`  ${deviation}: ${why}`);
}
console.log(failed ? "fuzz: differences found" : "fuzz: every difference is a listed deviation");
process.exitCode = failed ? 1 : 0;
