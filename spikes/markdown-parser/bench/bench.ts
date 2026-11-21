/** Medians for pages of about 10 KB, 100 KB and 1 MB. */
import * as md from "../src/segments"
import { page } from "../shared/bench-page"

function median(run: () => unknown, runs: number): number {
  for (let i = 0; i < Math.min(5, runs); i++) run()
  const times: number[] = []
  for (let i = 0; i < runs; i++) {
    const started = performance.now()
    run()
    times.push(performance.now() - started)
  }
  times.sort((a, b) => a - b)
  return times[times.length >> 1]!
}
const directives = { containers: md.CONTAINER_TYPES, leaves: md.WIDGET_TYPES }
console.log(`bun ${Bun.version} ${process.platform} ${process.arch}`)
for (const [label, bytes, runs] of [["10 KB", 10_000, 201], ["100 KB", 100_000, 101], ["1 MB", 1_000_000, 31]] as const) {
  const source = page(bytes)
  const parsed = md.parsePage(source)
  console.log(`\n${label}: ${source.length} chars, ${source.split("\n").length} lines; segments=${md.segmentsOf(parsed).length}; problems=${parsed.problems.length}`)
  console.log(`  parseDocument (blocks + inlines + directives)   ${median(() => md.parseDocument(source, { directives }), runs).toFixed(3).padStart(9)} ms`)
  console.log(`  parsePage + segmentsOf                         ${median(() => md.segmentsOf(md.parsePage(source)), runs).toFixed(3).padStart(9)} ms`)
}
