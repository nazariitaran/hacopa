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

/** A stretch of a line that can be left out when the line is too narrow. */
export interface LinePart {
  readonly text: string;
  /** A part with a lower one is left out first. */
  readonly keep: number;
  /** The cells at the part's start drawn in the line's lead colour, such as a hint's key. */
  readonly lead?: number;
}

/**
 * The parts joined by `gap` spaces, in their order, as many as fit `width`: taken by `keep`, highest
 * first, an earlier part before a later one with the same. Once a part does not fit, no later part
 * of its `keep` is taken, so a short part never shows without the ones before it. The first taken
 * is always there, cut with `…` when it alone is too wide.
 */
export function fitParts(parts: readonly LinePart[], width: number, gap = 2): string {
  const taken = new Set(takenParts(parts, width, gap));
  const text = parts
    .filter((_, index) => taken.has(index))
    .map((part) => oneLine(part.text))
    .join(" ".repeat(gap));
  return cut(text, width);
}

/** The indexes of the parts `fitParts` takes, in order. */
export function takenParts(parts: readonly LinePart[], width: number, gap = 2): number[] {
  const cells = parts.map((part) => Bun.stringWidth(oneLine(part.text)));
  const byKeep = parts
    .map((part, index) => ({ keep: part.keep, index }))
    .sort((a, b) => b.keep - a.keep || a.index - b.index);
  const taken = new Set<number>();
  const full = new Set<number>();
  let used = 0;
  for (const { keep, index } of byKeep) {
    if (full.has(keep)) continue;
    const needed = (taken.size === 0 ? 0 : gap) + (cells[index] ?? 0);
    if (taken.size > 0 && used + needed > width) {
      full.add(keep);
      continue;
    }
    taken.add(index);
    used += needed;
  }
  return parts.flatMap((_, index) => (taken.has(index) ? [index] : []));
}
