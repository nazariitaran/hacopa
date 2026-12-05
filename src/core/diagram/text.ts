// Made on first use: making one is slow next to a CLI call, and checking a page whose labels are
// plain ASCII never needs one.
let segmenter: Intl.Segmenter | undefined;
function graphemes(text: string): Intl.Segments {
  segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  return segmenter.segment(text);
}
const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;

/** Display width in cells; a grapheme takes at most two. */
export function textWidth(text: string): number {
  if (PRINTABLE_ASCII.test(text)) return text.length;
  let width = 0;
  for (const { segment } of graphemes(text)) width += Math.min(2, Bun.stringWidth(segment));
  return width;
}

/** Cut to at most `max` cells, with `…` at the cut; never splits a grapheme. */
export function fit(text: string, max: number): string {
  if (max <= 0) return "";
  if (PRINTABLE_ASCII.test(text)) {
    return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
  }
  if (textWidth(text) <= max) return text;
  let out = "";
  let width = 0;
  for (const { segment } of graphemes(text)) {
    const w = Math.min(2, Bun.stringWidth(segment));
    if (width + w > max - 1) break;
    out += segment;
    width += w;
  }
  return `${out}…`;
}

/** Whitespace runs as single spaces, trimmed. */
export function oneLine(text: string): string {
  return text.split(/\s+/).filter(Boolean).join(" ");
}

/** Greedy word wrap to `width` cells; a word wider than that is cut with `…`. */
export function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  let lineWidth = 0;
  for (const word of text.split(/\s+/)) {
    if (word === "") continue;
    const w = textWidth(word);
    if (line === "") {
      line = word;
      lineWidth = w;
    } else if (lineWidth + 1 + w <= width) {
      line += ` ${word}`;
      lineWidth += 1 + w;
    } else {
      lines.push(line);
      line = word;
      lineWidth = w;
    }
  }
  if (line !== "") lines.push(line);
  return lines.map((l) => fit(l, width));
}
