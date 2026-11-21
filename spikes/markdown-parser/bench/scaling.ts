/** Is the cost linear? Medians at doubling sizes: the bench page, and shapes that tend to be super-linear in markdown parsers. */
import { parsePage, segmentsOf } from "../src/segments"
import { page } from "../shared/bench-page"

function median(run: () => unknown, runs: number): number {
  run()
  const times: number[] = []
  for (let i = 0; i < runs; i++) {
    const started = performance.now()
    run()
    times.push(performance.now() - started)
  }
  times.sort((a, b) => a - b)
  return times[times.length >> 1]!
}
const shapes: [string, (n: number) => string, number[]][] = [
  ["bench page (bytes)", (n) => page(n), [125_000, 250_000, 500_000, 1_000_000, 2_000_000, 4_000_000]],
  ["list nested n deep (n lines)", (n) => Array.from({ length: n }, (_, i) => `${" ".repeat(Math.min(i, 99) * 2)}- x`).join("\n"), [25_000, 50_000, 100_000, 200_000]],
  ["'[a](' x n", (n) => "[a](".repeat(n), [32_000, 64_000, 128_000, 256_000]],
  ["' <!--' x n", (n) => "a" + " <!--".repeat(n), [32_000, 64_000, 128_000, 256_000]],
  ["'`a' x n", (n) => "```" + "`a".repeat(n), [64_000, 128_000, 256_000, 512_000]],
  ["plain paragraphs x n", (n) => "plain words here\n\n".repeat(n), [25_000, 50_000, 100_000, 200_000]],
  ["'*a **b ' x n", (n) => "*a **b ".repeat(n), [25_000, 50_000, 100_000, 200_000]],
  ["'::items' lines x n", (n) => "::items\n".repeat(n), [25_000, 50_000, 100_000, 200_000]],
  ["'- [ ] task' lines x n", (n) => "- [ ] task\n".repeat(n), [25_000, 50_000, 100_000, 200_000]],
  ["'> ' quote prefix x n, one line", (n) => "> ".repeat(n) + "x", [64_000, 128_000, 256_000, 512_000]],
  ["'[' x n then ']'", (n) => "[".repeat(n) + "a" + "]".repeat(n), [64_000, 128_000, 256_000, 512_000]],
  ["'[a]' links x n (bracket floor)", (n) => "[".repeat(1000) + "[a](b) ".repeat(n), [16_000, 32_000, 64_000, 128_000]],
  ["'<a b=' x n (raw HTML)", (n) => "<a b=\"".repeat(n), [64_000, 128_000, 256_000, 512_000]],
  ["'a@' x n (email literal)", (n) => "a.".repeat(n) + "@", [64_000, 128_000, 256_000, 512_000]],
  ["'www.a ' x n", (n) => "www.a.b/c) ".repeat(n), [16_000, 32_000, 64_000, 128_000]],
  ["table rows x n", (n) => "| a | b |\n|---|---|\n" + "| 1 | 2 |\n".repeat(n), [25_000, 50_000, 100_000, 200_000]],
  ["'_a ' x n", (n) => "_a ".repeat(n), [64_000, 128_000, 256_000, 512_000]],
]
console.log(`bun ${Bun.version}; parsePage + segmentsOf; ratio = time / time at the previous size (2.0 = linear)`)
for (const [name, make, sizes] of shapes) {
  let previous = 0
  const cells: string[] = []
  for (const n of sizes) {
    const src = make(n)
    const ms = median(() => segmentsOf(parsePage(src)), 7)
    cells.push(`n=${n} ${(src.length / 1024).toFixed(0)}KB ${ms.toFixed(1)}ms${previous ? ` x${(ms / previous).toFixed(2)}` : ""}`)
    previous = ms
  }
  console.log(`${name.padEnd(30)} ${cells.join("  |  ")}`)
}
