/** A bench page of any size: real prose with a block of directives every few KB, cut at a line end. */
import { SAMPLES } from "./samples"
const report = await Bun.file(SAMPLES[6]!).text()
const rich = (await Bun.file(SAMPLES[1]!).text()).replace(/^---[\s\S]*?---\n/, "")
export function page(bytes: number): string {
  const parts: string[] = []
  let size = 0
  for (let round = 0; size < bytes; round++) {
    for (let from = 0; from < report.length && size < bytes; from += 6000) {
      let piece = report.slice(from, from + Math.max(500, Math.min(6000, bytes - size - rich.length)))
      piece = piece.slice(0, piece.lastIndexOf("\n") + 1)
      // An open fence would swallow the directives that follow.
      if ((piece.match(/^```/gm)?.length ?? 0) % 2 === 1) piece += "```\n"
      parts.push(piece, "\n", rich, "\n")
      size += piece.length + rich.length + 2
    }
  }
  return parts.join("")
}
