// Hostile inputs through the whole pipeline in a worker process: parsePage, blocksOf and
// segmentsOf, then every string they hand out checked for control characters. Prints one JSON
// line per input. Usage: bun hostile-one.ts <start> [end]
import { blocksOf, parsePage, segmentsOf } from "../../../src/core/markdown/segments.ts";
import { HOSTILE } from "../../fixtures/markdown/hostile.ts";
import { controlStrings } from "./control.ts";

const start = Number(process.argv[2]);
const end = process.argv[3] === undefined ? start + 1 : Number(process.argv[3]);

for (let index = start; index < end; index++) {
  const [, source = ""] = HOSTILE[index] ?? [];
  const started = performance.now();
  const page = parsePage(source);
  const ms = performance.now() - started;
  const blocks = blocksOf(page);
  const segments = segmentsOf(page);
  const control = controlStrings([page, segments]).length > 0;
  console.log(
    JSON.stringify({
      index,
      ms,
      blocks: blocks.length,
      segments: segments.length,
      problems: page.problems.length,
      control,
    }),
  );
}
