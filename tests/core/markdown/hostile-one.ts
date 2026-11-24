// One hostile input through the whole pipeline, in a process of its own: parsePage, blocksOf and
// segmentsOf, then every string they hand out checked for control characters. Prints one JSON
// line. Usage: bun hostile-one.ts <index>
import { blocksOf, parsePage, segmentsOf } from "../../../src/core/markdown/segments.ts";
import { HOSTILE } from "../../fixtures/markdown/hostile.ts";
import { controlStrings } from "./control.ts";

const [, source = ""] = HOSTILE[Number(process.argv[2])] ?? [];

const started = performance.now();
const page = parsePage(source);
const ms = performance.now() - started;
const blocks = blocksOf(page);
const segments = segmentsOf(page);
const control = controlStrings([page, segments]).length > 0;
console.log(
  JSON.stringify({
    ms,
    blocks: blocks.length,
    segments: segments.length,
    problems: page.problems.length,
    control,
  }),
);
