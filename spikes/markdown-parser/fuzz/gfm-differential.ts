/** Differential fuzz of the GFM extensions against micromark + micromark-extension-gfm (HTML, white space between tags
 * ignored): tables, task items, strikethrough, bare URLs, mixed with CommonMark lines. Usage: bun gfm-differential.ts [cases] [seed] */
import { micromark } from "micromark"
import { gfm, gfmHtml } from "micromark-extension-gfm"
import { toHtml } from "../test/html"
import { random } from "./gen"

const LINES = ["| a | b |", "|---|---|", "| 1 | 2 |", "|:-|-:|", "a | b", "--|--", "| x |", "|---|", "| `c\\|d` | e |", "| **b** | ~~s~~ |", "- [ ] t", "- [x] done", "* [X] x", "1. [ ] o", "  - [ ] n", "> - [ ] q", "- [ ]", "[ ] no",
  "~~del~~", "~one~", "~~~not", "a ~~b~~c", "**~~x~~**", "www.x.io", "see https://a.b/c?d=1.", "(https://a.b/(c))", "me@x.io", "<https://a.b>", "[https://a.b](u)", "x_y@a.b", "foo", "bar *em*", "", "", "> q", "- i", "    code", "# h", "```", "---"]
const cases = Number(process.argv[2] ?? 50_000)
const next = random(Number(process.argv[3] ?? 5))
const flat = (h: string) => h.replace(/\s+/g, " ").replace(/ ?(<[^>]*>) ?/g, "$1")
let differ = 0, threw = 0
const examples: string[] = []
const seen = new Set<string>()
for (let i = 0; i < cases; i++) {
  const n = 1 + Math.floor(next() * 7)
  const md = Array.from({ length: n }, () => LINES[Math.floor(next() * LINES.length)]!).join("\n")
  let mine: string
  try { mine = toHtml(md, { gfm: true }, { taskStyle: "micromark" }) } catch (e) { threw++; continue }
  const theirs = micromark(md, { allowDangerousHtml: true, extensions: [gfm()], htmlExtensions: [gfmHtml()] })
  if (flat(mine) !== flat(theirs)) { differ++; if (!seen.has(md)) { seen.add(md); examples.push(`${JSON.stringify(md)}\n    micromark-gfm ${JSON.stringify(theirs)}\n    ours          ${JSON.stringify(mine)}`) } }
}
examples.sort((a, b) => a.length - b.length)
console.log(`${cases} random GFM pages: ${differ} differ from micromark-gfm, ${threw} threw`)
for (const e of examples.slice(0, 30)) console.log("  " + e)
