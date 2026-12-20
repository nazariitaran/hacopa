import { splitLines } from "../blocks.ts";

const FRONT_MATTER = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/;
export function prepareSource(raw: string): {
  readonly lines: string[];
  readonly parseSource: string;
  readonly frontMatterLines: number;
} {
  const source = raw.replace(/^\uFEFF/, "");
  const normalized = source.replace(/\r\n?/g, "\n");
  const lines = splitLines(normalized);
  const front = FRONT_MATTER.exec(normalized);
  let frontMatterLines = 0;
  let parseSource = normalized;
  if (front !== null) {
    frontMatterLines = front[0].split("\n").length - (front[0].endsWith("\n") ? 1 : 0);
    const blanked = lines.slice();
    for (let i = 0; i < frontMatterLines; i++) blanked[i] = "";
    parseSource = blanked.join("\n");
  }
  return { lines, parseSource, frontMatterLines };
}
