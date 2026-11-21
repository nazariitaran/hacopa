/** Tick every task of every page: exactly the task's line changes, and after a re-parse only that task flips. */
import { blocksOf, parsePage, toggleTask, type TextBlock } from "../src/segments"
import { pages } from "../fuzz/gen"
import { SAMPLES } from "../shared/samples"
import { TORTURE } from "../shared/torture"

const count = Number(process.argv[2] ?? 50_000)
const tasks = (s: string) => (blocksOf(parsePage(s)).filter((b) => b.kind === "item" && (b as TextBlock).checked !== undefined) as TextBlock[])
let pagesWithTasks = 0, ticked = 0, ok = 0
const bad: string[] = []
const all = [TORTURE, ...(await Promise.all(SAMPLES.map((p) => Bun.file(p).text()))), ...pages(count)]
for (const content of all) {
  const before = tasks(content)
  if (before.length === 0) continue
  pagesWithTasks++
  before.forEach((task, index) => {
    ticked++
    const next = toggleTask(content, task.taskLine!)
    const a = content.split("\n"), b = next.split("\n")
    const changed = a.flatMap((line, i) => (line === b[i] ? [] : [i]))
    const after = tasks(next)
    const flipped = after.length === before.length && after.every((t, i) => (i === index ? t.checked === !before[i]!.checked : t.checked === before[i]!.checked) && t.taskLine === before[i]!.taskLine && t.text === before[i]!.text)
    if (changed.length === 1 && changed[0] === task.taskLine && a.length === b.length && flipped) ok++
    else if (bad.length < 10) bad.push(`${JSON.stringify(content)} task ${index} line ${task.taskLine! + 1}: changed lines ${JSON.stringify(changed.map((i) => i + 1))}, flipped only it: ${flipped}`)
  })
}
console.log(`${all.length} pages (torture, ${SAMPLES.length} samples, ${count} random), ${pagesWithTasks} with tasks: ${ok}/${ticked} ticks change exactly the task's line and flip only that task`)
for (const line of bad) console.log("  " + line)
