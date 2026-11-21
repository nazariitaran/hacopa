/**
 * How good are the recovered block lines? The oracle is slow but independent: parse every line
 * prefix of the page and note at which line the n-th block first exists for good.
 */
import { blocksOf, dumpBlock, parsePage } from "../src/segments"
import { SAMPLES, name } from "../shared/samples"
import { TORTURE } from "../shared/torture"

function oracle(content: string): number[] {
  const lines = content.replace(/\r\n?/g, "\n").split("\n")
  // A prefix that ends inside the front matter would read it as content.
  const front = parsePage(content, { locate: false }).frontMatterLines
  const counts = lines.map((_, index) => (index < front ? 0 : blocksOf(parsePage(lines.slice(0, index + 1).join("\n"), { locate: false })).length))
  const total = counts[counts.length - 1] ?? 0
  const starts: number[] = []
  for (let block = 0; block < total; block++) {
    let line = lines.length - 1
    while (line > 0 && counts[line - 1]! > block) line--
    starts.push(line)
  }
  return starts
}

const pages: [string, string][] = [["torture.md", TORTURE]]
for (const path of SAMPLES) pages.push([name(path), await Bun.file(path).text()])

for (const [title, content] of pages) {
  const started = performance.now()
  const expected = oracle(content)
  const blocks = blocksOf(parsePage(content))
  let exact = 0
  let missing = 0
  const wrong: string[] = []
  blocks.forEach((block, index) => {
    if (block.line === undefined) missing++
    else if (block.line === expected[index]) exact++
    else wrong.push(`   oracle ${expected[index]! + 1}, ours: ${dumpBlock(block).slice(0, 110)}`)
  })
  console.log(`${title.padEnd(28)} blocks=${String(blocks.length).padStart(3)} exact=${String(exact).padStart(3)} wrong=${wrong.length} not located=${missing}  (oracle took ${(performance.now() - started).toFixed(0)} ms)`)
  for (const line of wrong) console.log(line)
}
