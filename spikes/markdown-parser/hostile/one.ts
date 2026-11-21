/** One hostile input through the whole pipeline (parsePage + blocksOf + segmentsOf), own process. argv: set index */
import { blocksOf, parsePage, segmentsOf } from "../src/segments"
import { HOSTILE } from "../shared/hostile-cases"
import { HOSTILE_EXTRA } from "../shared/hostile-extra"
const set = process.argv[2] === "extra" ? HOSTILE_EXTRA : HOSTILE
const [title, source] = set[Number(process.argv[3])]!
const DIRTY = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/
const started = performance.now()
try {
  const page = parsePage(source)
  const ms = performance.now() - started
  const blocks = blocksOf(page)
  const segments = segmentsOf(page)
  const json = JSON.stringify(page)
  const dirty = DIRTY.test(segments.map((s) => s.text).join("") + blocks.map((b) => ("lang" in b ? b.lang + b.info : "")).join("")) || /\\u00(0[0-8bcef]|1[0-9a-f]|7f|[89][0-9a-f])/i.test(json)
  console.log(`ok    ${title.padEnd(56)} ${ms.toFixed(1).padStart(8)} ms  ${(source.length / 1024).toFixed(0).padStart(5)} KB  blocks=${String(blocks.length).padStart(6)} segments=${String(segments.length).padStart(6)} problems=${String(page.problems.length).padStart(5)} control chars in output=${dirty}`)
} catch (error: any) {
  console.log(`THREW ${title.padEnd(56)} ${(performance.now() - started).toFixed(1).padStart(8)} ms  ${error?.constructor?.name}: ${String(error?.message).slice(0, 100)}`)
}
