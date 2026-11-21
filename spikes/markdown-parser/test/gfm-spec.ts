/** GFM 0.29 spec (cmark-gfm test/spec.txt, downloaded to gfm-spec-data/): the extension sections, GFM on, against the expected HTML.
 * Also every other example with GFM on, to see what the extensions change in CommonMark examples. */
import { toHtml } from "./html"

const text = await Bun.file(import.meta.dir + "/../gfm-spec-data/spec.txt").text()
const FENCE = "`".repeat(32)
type Ex = { n: number; section: string; md: string; html: string; tag: string }
const examples: Ex[] = []
let section = ""
const lines = text.split("\n")
for (let i = 0, n = 0; i < lines.length; i++) {
  const l = lines[i]!
  const h = /^#{1,6} (.*)$/.exec(l)
  if (h) section = h[1]!
  if (!l.startsWith(FENCE + " example")) continue
  const tag = l.slice(FENCE.length + 8).trim()
  const md: string[] = [], html: string[] = []
  let j = i + 1
  for (; lines[j] !== "."; j++) md.push(lines[j]!)
  for (j++; lines[j] !== FENCE; j++) html.push(lines[j]!)
  i = j
  n++
  const fix = (a: string[]) => (a.length ? a.join("\n") + "\n" : "").replace(/→/g, "\t")
  examples.push({ n, section, md: fix(md), html: fix(html), tag })
}
const ext = (e: Ex) => /\(extension\)/.test(e.section)
const verbose = process.argv.includes("-v")
const rows = new Map<string, { n: number; ok: number; fail: string[] }>()
let other = 0, otherOk = 0
const otherFail: string[] = []
for (const e of examples) {
  const got = toHtml(e.md, { gfm: true }, { taskStyle: "spec" })
  if (!ext(e)) {
    other++
    if (got === e.html) otherOk++
    else otherFail.push(`#${e.n} [${e.section}] ${JSON.stringify(e.md).slice(0, 120)}\n    want ${JSON.stringify(e.html).slice(0, 200)}\n    got  ${JSON.stringify(got).slice(0, 200)}`)
    continue
  }
  const row = rows.get(e.section) ?? { n: 0, ok: 0, fail: [] }
  rows.set(e.section, row)
  row.n++
  if (got === e.html) row.ok++
  else row.fail.push(`#${e.n}${e.tag ? " (" + e.tag + ")" : ""} ${JSON.stringify(e.md)}\n    want ${JSON.stringify(e.html)}\n    got  ${JSON.stringify(got)}`)
}
console.log(`GFM 0.29 spec: ${examples.length} examples; extension sections, GFM on:`)
for (const [s, r] of rows) console.log(`  ${s.padEnd(36)} ${r.ok}/${r.n}`)
for (const [, r] of rows) for (const f of r.fail) console.log("  " + f)
console.log(`\nnon-extension examples with GFM on (CommonMark 0.29 text, so some differ from 0.31.2 by design): ${otherOk}/${other}`)
if (verbose) for (const f of otherFail) console.log("  " + f)
