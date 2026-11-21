/** CommonMark 0.31.2 spec examples: our HTML (GFM off) against the expected HTML, per section. -v prints every failure. */
import spec from "commonmark-spec"
import { toHtml } from "./html"

const verbose = process.argv.includes("-v")
const only = process.argv.find((a) => /^\d+$/.test(a))
const sections = new Map<string, { n: number; ok: number; fail: number[] }>()
let ok = 0, threw = 0
const failures: string[] = []
for (const ex of spec.tests as any[]) {
  if (only && String(ex.number) !== only) continue
  const row = sections.get(ex.section) ?? { n: 0, ok: 0, fail: [] }
  sections.set(ex.section, row)
  row.n++
  let got: string
  try { got = toHtml(ex.markdown.replace(/→/g, "\t"), { gfm: false }) } catch (e) { threw++; row.fail.push(ex.number); failures.push(`#${ex.number} THREW ${(e as Error).stack}`); continue }
  if (got === ex.html.replace(/→/g, "\t")) { ok++; row.ok++ } else { row.fail.push(ex.number); failures.push(`#${ex.number} [${ex.section}]\n  md:   ${JSON.stringify(ex.markdown)}\n  want: ${JSON.stringify(ex.html)}\n  got:  ${JSON.stringify(got)}`) }
}
const total = [...sections.values()].reduce((a, r) => a + r.n, 0)
console.log(`CommonMark 0.31.2 spec examples: ${ok}/${total} pass, ${threw} threw\n`)
for (const [name, r] of sections) console.log(`  ${name.padEnd(42)} ${String(r.ok).padStart(3)}/${String(r.n).padEnd(3)} ${r.fail.length ? "fail: " + r.fail.join(" ") : ""}`)
console.log("")
for (const f of failures) console.log(verbose ? f : f.slice(0, 600))
