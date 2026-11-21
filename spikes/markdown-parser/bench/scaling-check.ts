/** Re-check of one shape at more sizes, with the parse and the segment model timed apart. */
import { parseDocument, parsePage, segmentsOf } from "../src/segments"
const median = (run: () => unknown, runs = 9) => { run(); const t: number[] = []; for (let i = 0; i < runs; i++) { const s = performance.now(); run(); t.push(performance.now() - s) } return t.sort((a, b) => a - b)[runs >> 1]! }
for (const [name, make] of [["' <!--' x n", (n: number) => "a" + " <!--".repeat(n)], ["'_a ' x n", (n: number) => "_a ".repeat(n)]] as const) {
  let prev = 0
  for (const n of [128_000, 256_000, 512_000, 1_024_000, 2_048_000]) {
    const src = make(n)
    const parse = median(() => parseDocument(src)), all = median(() => segmentsOf(parsePage(src)))
    console.log(`${name.padEnd(12)} n=${n} ${(src.length / 1024).toFixed(0)}KB parseDocument ${parse.toFixed(1)}ms  parsePage+segmentsOf ${all.toFixed(1)}ms${prev ? ` x${(all / prev).toFixed(2)}` : ""}`)
    prev = all
  }
}
