/** Random pages with directive lines: every line that looks like a directive is a directive, a close, a reported
 * problem, or code/HTML content. */
import { CONTAINER_TYPES, WIDGET_TYPES, parseDocument, type Block } from "../src/segments"
import { pages } from "../fuzz/gen"

const count = Number(process.argv[2] ?? 20_000)
const LOOKS = /^ {0,3}(?::::[ \t]*(?:[A-Za-z][\w-]*.*)?|::[A-Za-z][\w-]*.*)$/
let lines = 0, asDirective = 0, asContent = 0, reported = 0, broken = 0, maxMs = 0
const badExamples: string[] = []
for (const content of pages(count, 99)) {
  const t = performance.now()
  const doc = parseDocument(content, { gfm: true, emptyTasks: true, directives: { containers: CONTAINER_TYPES, leaves: WIDGET_TYPES } })
  maxMs = Math.max(maxMs, performance.now() - t)
  const used = new Set<number>(), content_ = new Set<number>()
  const stack: Block[] = [...doc.root.children]
  while (stack.length) {
    const b = stack.pop()!
    if (b.kind === "directive") { used.add(b.line); if (b.closed) used.add(b.endLine) }
    if (b.kind === "leaf") used.add(b.line)
    if (b.kind === "code" || b.kind === "html") for (let l = b.line; l <= b.endLine; l++) content_.add(l)
    stack.push(...b.children)
  }
  const issueLines = new Set(doc.issues.map((i) => i.line - 1))
  content.split("\n").forEach((line, i) => {
    if (!LOOKS.test(line)) return
    lines++
    if (used.has(i)) asDirective++
    else if (content_.has(i)) asContent++
    else if (issueLines.has(i)) reported++
    else { broken++; if (badExamples.length < 5) badExamples.push(`${JSON.stringify(content)} line ${i + 1}`) }
  })
}
console.log(`${count} random pages; slowest parse ${maxMs.toFixed(2)} ms`)
console.log(`directive-looking lines: ${lines}: directive or close ${asDirective}, code/HTML content ${asContent}, reported (unknown, stray, too deep) ${reported}, none of these ${broken}`)
for (const e of badExamples) console.log("  " + e)
if (broken > 0) process.exitCode = 1
