/** CommonMark 0.31.2 spec examples with wikiLinks on and off; lists every example whose output changes. */
import spec from "commonmark-spec"
import { toHtml } from "./html"
const fix = (s: string) => s.replace(/→/g, "\t")
let offOk = 0, onOk = 0
const changed: string[] = []
for (const ex of spec.tests as any[]) {
  const want = fix(ex.html)
  const off = toHtml(fix(ex.markdown), { gfm: false })
  const on = toHtml(fix(ex.markdown), { gfm: false, wikiLinks: true } as any)
  if (off === want) offOk++
  if (on === want) onOk++
  if (on !== off) changed.push(`#${ex.number} [${ex.section}] ${JSON.stringify(ex.markdown)}\n  off: ${JSON.stringify(off)}\n  on:  ${JSON.stringify(on)}`)
}
console.log(`wikiLinks off: ${offOk}/652; wikiLinks on: ${onOk}/652; examples whose output changes: ${changed.length}`)
for (const c of changed) console.log(c)
