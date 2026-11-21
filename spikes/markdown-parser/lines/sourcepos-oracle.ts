/**
 * Independent line oracle: commonmark.js `sourcepos` (start and end line of every block) against our tree, GFM and
 * directives off, on the 652 spec examples, the torture and sample pages, and random pages. Blocks are paired in
 * document order by kind. A paragraph or heading after link definitions starts, for us, on its text line (on purpose);
 * those are counted apart.
 */
import { Parser } from "commonmark"
import spec from "commonmark-spec"
import { parseDocument, type Block } from "../src/segments"
import { pages } from "../fuzz/gen"
import { SAMPLES } from "../shared/samples"
import { TORTURE } from "../shared/torture"

const KIND: Record<string, string> = { paragraph: "paragraph", heading: "heading", code_block: "code", html_block: "html", thematic_break: "hr", block_quote: "quote", list: "list", item: "item" }
type Row = { kind: string; start: number; end: number }
function theirs(md: string): Row[] {
  const out: Row[] = []
  const walker = new Parser().parse(md).walker()
  let e
  while ((e = walker.next())) {
    const n = e.node as any
    if (!e.entering || !KIND[n.type]) continue
    if (n.type === "paragraph" && !n.firstChild) continue // commonmark.js's empty paragraph after definitions
    out.push({ kind: KIND[n.type]!, start: n.sourcepos[0][0] - 1, end: n.sourcepos[1][0] - 1 })
  }
  return out
}
function ours(md: string): Row[] {
  const out: Row[] = []
  const stack: Block[] = [...parseDocument(md, { gfm: false }).root.children].reverse()
  while (stack.length) {
    const b = stack.pop()!
    if (b.kind !== "defs") out.push({ kind: b.kind, start: b.line, end: b.endLine })
    for (let i = b.children.length - 1; i >= 0; i--) stack.push(b.children[i]!)
  }
  return out
}
const count = Number(process.argv[2] ?? 50_000)
const inputs: string[] = [...(spec.tests as any[]).map((t) => t.markdown.replace(/→/g, "\t")), TORTURE, ...(await Promise.all(SAMPLES.map((p) => Bun.file(p).text()))), ...pages(count, 7)]
let blocks = 0, startOk = 0, endOk = 0, afterDefs = 0, shapeDiff = 0
const startBad = new Map<string, string[]>(), endBad = new Map<string, string[]>()
const note = (map: Map<string, string[]>, key: string, ex: string) => { const l = map.get(key) ?? []; if (l.length < 3) l.push(ex); map.set(key, l) }
const counts = new Map<string, number>()
for (const md of inputs) {
  const a = theirs(md), b = ours(md)
  if (a.length !== b.length || a.some((r, i) => r.kind !== b[i]!.kind)) { shapeDiff++; continue }
  const lines = md.split(/\r\n|\r|\n/)
  a.forEach((r, i) => {
    const m = b[i]!
    blocks++
    if (r.start === m.start) startOk++
    else if ((m.kind === "paragraph" || m.kind === "heading") && m.start > r.start && /^ {0,3}\[/.test(lines[r.start]!) && lines.slice(r.start, m.start).every((l) => /\S/.test(l))) afterDefs++
    else { counts.set(`start:${r.kind}`, (counts.get(`start:${r.kind}`) ?? 0) + 1); note(startBad, r.kind, `${JSON.stringify(md).slice(0, 160)} cm=${r.start + 1} ours=${m.start + 1}`) }
    if (r.end === m.end) endOk++
    else { counts.set(`end:${r.kind}`, (counts.get(`end:${r.kind}`) ?? 0) + 1); note(endBad, r.kind, `${JSON.stringify(md).slice(0, 160)} cm=${r.end + 1} ours=${m.end + 1}`) }
  })
}
console.log(`${inputs.length} documents (652 spec examples, torture, ${SAMPLES.length} samples, ${count} random); block tree shape differs on ${shapeDiff}`)
console.log(`${blocks} blocks paired: start line equal ${startOk}, start on the text line after definitions (deliberate) ${afterDefs}, other start differences ${blocks - startOk - afterDefs}; end line equal ${endOk}`)
console.log(`differences by kind: ${JSON.stringify(Object.fromEntries(counts))}`)
for (const [k, l] of startBad) for (const x of l) console.log(`  start ${k}: ${x}`)
for (const [k, l] of endBad) for (const x of l) console.log(`  end   ${k}: ${x}`)
