// A bench page of any size: real prose with a run of `:::` blocks every few KB, cut at a line end.
import { sample } from "./samples.ts";

const report = sample("poc-projecttui report.md");
const rich = sample("Rich page showcase.md").replace(/^---[\s\S]*?---\n/, "");

export function benchPage(bytes: number): string {
  const parts: string[] = [];
  let size = 0;
  while (size < bytes) {
    for (let from = 0; from < report.length && size < bytes; from += 6000) {
      const end = from + Math.max(500, Math.min(6000, bytes - size - rich.length));
      let piece = report.slice(from, end);
      piece = piece.slice(0, piece.lastIndexOf("\n") + 1);
      // An open fence would swallow the blocks that follow.
      if ((piece.match(/^```/gm)?.length ?? 0) % 2 === 1) piece += "```\n";
      parts.push(piece, "\n", rich, "\n");
      size += piece.length + rich.length + 2;
    }
  }
  return parts.join("");
}
