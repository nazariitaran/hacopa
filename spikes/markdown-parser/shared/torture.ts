/** The torture page (it holds raw control bytes, so it is read, not pasted). */
import { blocksOf, dumpPage, parsePage, segmentsOf } from "../src/segments"

export const TORTURE = await Bun.file(import.meta.dir + "/torture.md").text()

if (import.meta.main) {
  const page = parsePage(TORTURE)
  console.log(dumpPage(page))
  const all = JSON.stringify(page)
  const blocks = blocksOf(page)
  console.log(`\nblocks=${blocks.length} segments=${segmentsOf(page).length} located=${blocks.filter((b) => b.line !== undefined).length}`)
  console.log(`stable across two runs: ${all === JSON.stringify(parsePage(TORTURE))}`)
  console.log(`control characters left anywhere in the output: ${/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/.test(all.replace(/\\[nt]/g, "")) || /\\u00(0[0-8bcef]|1[0-9a-f]|7f|[89][0-9a-f])/i.test(all)}`)
}
