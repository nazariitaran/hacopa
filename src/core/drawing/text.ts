// Made on first use: making one is slow next to a CLI call, and checking a page whose labels are
// plain ASCII never needs one.
let segmenter: Intl.Segmenter | undefined;
export function graphemes(text: string): Intl.Segments {
  segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  return segmenter.segment(text);
}

/** Text whose length is its width. */
export const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;

/** The cells a grapheme takes: at most two, and none for a control character. */
export function graphemeWidth(grapheme: string): number {
  return Math.min(2, Bun.stringWidth(grapheme));
}

export function textWidth(text: string): number {
  if (PRINTABLE_ASCII.test(text)) return text.length;
  let width = 0;
  for (const { segment } of graphemes(text)) width += graphemeWidth(segment);
  return width;
}

export function fit(text: string, max: number): string {
  if (max <= 0) return "";
  if (PRINTABLE_ASCII.test(text)) {
    return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
  }
  if (textWidth(text) <= max) return text;
  let out = "";
  let width = 0;
  for (const { segment } of graphemes(text)) {
    const w = graphemeWidth(segment);
    if (width + w > max - 1) break;
    out += segment;
    width += w;
  }
  return `${out}…`;
}

export function oneLine(text: string): string {
  return text.split(/\s+/).filter(Boolean).join(" ");
}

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
