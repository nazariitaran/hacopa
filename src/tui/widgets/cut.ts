import { sanitize } from "../../core/sanitize.ts";

export type Align = "left" | "right" | "center";

const ELLIPSIS = "…";
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The text with escape sequences stripped and line breaks and tabs turned into spaces. */
export function oneLine(text: string): string {
  return sanitize(text).replace(/[\n\t]/g, " ");
}

/** The text cut at the end with `…` to at most `width` cells, never inside a grapheme. */
export function cut(text: string, width: number): string {
  if (width <= 0) return "";
  if (Bun.stringWidth(text) <= width) return text;
  const room = width - 1;
  let used = 0;
  let kept = "";
  for (const { segment } of graphemes.segment(text)) {
    const cells = Bun.stringWidth(segment);
    if (used + cells > room) break;
    kept += segment;
    used += cells;
  }
  return kept + ELLIPSIS;
}

/** The text cut to `width` cells and padded with spaces to exactly `width`. */
export function fit(text: string, width: number, align: Align = "left"): string {
  const shown = cut(text, width);
  const gap = Math.max(0, width - Bun.stringWidth(shown));
  if (align === "right") return " ".repeat(gap) + shown;
  if (align === "center") {
    const before = Math.floor(gap / 2);
    return " ".repeat(before) + shown + " ".repeat(gap - before);
  }
  return shown + " ".repeat(gap);
}

/**
 * A box title shortened to fit a box `width` cells wide. OpenTUI draws a title between a corner and a
 * dash on each side, and drops one that does not fit.
 */
export function fitTitle(title: string, width: number): string {
  return cut(oneLine(title), width - 4);
}

/** The cells the text takes on one line, as a `Line` draws it. */
export function lineWidth(text: string): number {
  return Bun.stringWidth(oneLine(text));
}
