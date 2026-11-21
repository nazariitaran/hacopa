/**
 * Differential fuzz against commonmark.js 0.31.2 on HTML, GFM off, directives off: random pages built only from subset
 * constructs (block prefixes, nesting, tabs, emphasis, links, definitions, code, HTML, entities, escapes, breaks).
 * Usage: bun differential.ts [cases] [seed]. Prints the count of differing pages and the smallest examples.
 */
import { HtmlRenderer, Parser } from "commonmark"
import { micromark } from "micromark"
import { toHtml } from "../test/html"

const BLOCK = ["", "", "", "", "> ", ">", "> > ", "- ", "* ", "+ ", "1. ", "2) ", "- [ ] ", "  ", "   ", "    ", "\t", "  - ", "    - ", "# ", "## ", "###### ", "```", "~~~", "````", "---", "***", "===", "- - -", "[a]: /x", "[b]: <y z> 'T'", "<div>", "</div>", "<!--", "-->", "<pre>", "</pre>", "<custom>", "<?p ?>", "|"]
const INLINE = ["foo", "bar", " ", " ", "  ", "*", "**", "***", "_", "__", "`", "``", "[", "]", "(", ")", "![", "<", ">", "&amp;", "&#35;", "&#x41;", "&bogus;", "&copy", "\\*", "\\", "\\[", "http://x.y", "<http://a.b/c>", "<a@b.co>", "<span>", "</span>", "<!-- c -->", "[a]", "[a][]", "[b][a]", "[x](/u \"t\")", "[x](<a b>)", "[x](/u(v))", "\"", "'", "a_b", "*a*", "**b**", "_c_", "~", "\t", "#", "-->", "[^1]", "ü", "😀", "."]
function random(seed: number): () => number {
  let s = seed >>> 0
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
const cases = Number(process.argv[2] ?? 100_000)
const next = random(Number(process.argv[3] ?? 1))
const pick = <T>(a: T[]) => a[Math.floor(next() * a.length)]!
const reference = (md: string) => new HtmlRenderer().render(new Parser().parse(md))
const page = (): string => {
  const lines: string[] = []
  const n = 1 + Math.floor(next() * 8)
  for (let i = 0; i < n; i++) {
    let line = pick(BLOCK)
    if (next() < 0.3) line += pick(BLOCK)
    const words = Math.floor(next() * 6)
    for (let w = 0; w < words; w++) line += pick(INLINE)
    lines.push(line)
  }
  return lines.join("\n")
}
let differ = 0, threw = 0
const examples: string[] = []
// Classes of difference, each checked by transforming the input or the reference output and re-comparing:
//  astral: every non-BMP character (emoji) replaced by "§", a BMP punctuation character, and we agree. CommonMark 0.31.2
//    counts category S as punctuation; commonmark.js and micromark test one UTF-16 unit, so an emoji is not punctuation there.
//  tab: tabs at the end of a line replaced by spaces, and we agree. The spec allows "spaces or tabs" after a definition;
//    commonmark.js rejects a definition followed by a tab (micromark accepts it, as we do).
//  emptyP: commonmark.js prints "<p></p>" for a paragraph that held only definitions (before "---"); nothing else does.
//  micromark: micromark gives our HTML (white space between tags aside).
const classes: Record<string, number> = { astral: 0, tab: 0, "astral+tab": 0, emptyP: 0, micromark: 0, unexplained: 0 }
const shown: Record<string, string[]> = {}
const flat = (h: string) => h.replace(/\n/g, "").replace(/ +</g, "<")
const ASTRAL = /[\u{10000}-\u{10FFFF}]/gu
const noEmptyP = (h: string) => h.replace(/<p><\/p>\n/g, "")
const agree = (md: string) => noEmptyP(toHtml(md, { gfm: false })) === noEmptyP(reference(md))
const classify = (md: string, mine: string, theirs: string): string => {
  const astral = md.replace(ASTRAL, "§"), tab = md.replace(/\t+(?=\n|$)/g, " "), both = astral.replace(/\t+(?=\n|$)/g, " ")
  if (noEmptyP(mine) === noEmptyP(theirs)) return "emptyP"
  if (astral !== md && agree(astral)) return "astral"
  if (tab !== md && agree(tab)) return "tab"
  if (both !== md && agree(both)) return "astral+tab"
  if (flat(micromark(md, { allowDangerousHtml: true })) === flat(mine)) return "micromark"
  return "unexplained"
}
const started = performance.now()
for (let i = 0; i < cases; i++) {
  const md = page()
  let mine: string
  try { mine = toHtml(md, { gfm: false }) } catch (e) { threw++; if (examples.length < 20) examples.push(`THREW ${JSON.stringify(md)}: ${e}`); continue }
  const theirs = reference(md)
  if (mine === theirs) continue
  differ++
  const kind = classify(md, mine, theirs)
  classes[kind]!++
  ;(shown[kind] ??= []).length < 3 && shown[kind]!.push(JSON.stringify(md))
  if (kind !== "unexplained") continue
  examples.push(`${JSON.stringify(md)}\n    commonmark.js ${JSON.stringify(theirs)}\n    micromark     ${JSON.stringify(micromark(md, { allowDangerousHtml: true }))}\n    ours          ${JSON.stringify(mine)}`)
}
examples.sort((a, b) => a.length - b.length)
console.log(`${cases} random subset pages (seed ${process.argv[3] ?? 1}): ${differ} differ from commonmark.js, ${threw} threw, ${(performance.now() - started).toFixed(0)} ms`)
for (const [k, n] of Object.entries(classes)) console.log(`  ${k.padEnd(12)} ${n}${k !== "unexplained" && shown[k] ? "   e.g. " + shown[k]!.slice(0, 2).join("  ") : ""}`)
for (const e of examples.slice(0, 25)) console.log("  " + e)
