/**
 * A text caret over the segments of a page, for choosing a comment's text with the keyboard.
 *
 * The caller supplies where each segment wraps (`LinesOf`, from a text renderable's `lineInfo`)
 * and receives new positions. A caret sits on one grapheme, named by the string index where it
 * starts; the selection it extends is the span between two such points, both graphemes included.
 */
import { columnToIndex, indexToColumn, type SelectionPoint } from "./anchors.ts";
import type { Segment } from "./segments.ts";

/** Where a segment's text wraps: per visual line, its first display column and its width. */
export interface VisualLines {
  readonly starts: readonly number[];
  readonly widths: readonly number[];
  /** Optional display-column overrides matching the layout (e.g. expanded tabs or zero-width `\n`). */
  readonly indexToColumn?: (text: string, index: number) => number;
  readonly columnToIndex?: (text: string, column: number, snap?: "floor" | "ceil") => number;
}

/** The visual lines of one segment, or `undefined` when it is not laid out (counts as one line). */
export type LinesOf = (segment: number) => VisualLines | undefined;

export interface SelectionSpan {
  readonly from: SelectionPoint;
  /** Exclusive: the end of the last selected grapheme. */
  readonly to: SelectionPoint;
}

export interface SegmentRange {
  readonly segment: number;
  readonly start: number;
  readonly end: number;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const words = new Intl.Segmenter(undefined, { granularity: "word" });

function graphemeEnd(text: string, index: number): number {
  if (index < 0 || index >= text.length) return text.length;
  const data = graphemes.segment(text).containing(index);
  return data !== undefined ? data.index + data.segment.length : text.length;
}

function lastIndex(text: string): number {
  if (text.length === 0) return 0;
  return graphemes.segment(text).containing(text.length - 1)?.index ?? 0;
}

const before = (a: SelectionPoint, b: SelectionPoint): boolean =>
  a.segment < b.segment || (a.segment === b.segment && a.index < b.index);

export function moveLeft(segments: readonly Segment[], point: SelectionPoint): SelectionPoint {
  const text = segments[point.segment]?.text;
  if (text === undefined) return point;
  if (point.index > 0) {
    const prev = graphemes.segment(text).containing(Math.min(point.index, text.length) - 1);
    if (prev !== undefined) return { segment: point.segment, index: prev.index };
  }
  const previous = segments[point.segment - 1];
  return previous !== undefined
    ? { segment: point.segment - 1, index: lastIndex(previous.text) }
    : point;
}

export function moveRight(segments: readonly Segment[], point: SelectionPoint): SelectionPoint {
  const text = segments[point.segment]?.text;
  if (text === undefined) return point;
  if (point.index < 0) return { segment: point.segment, index: 0 };
  const current = graphemes.segment(text).containing(point.index);
  if (current !== undefined) {
    const next = current.index + current.segment.length;
    if (next < text.length) return { segment: point.segment, index: next };
  }
  return segments[point.segment + 1] !== undefined
    ? { segment: point.segment + 1, index: 0 }
    : point;
}

/**
 * The span of the word under the caret. On anything that is not part of a word (a space, a
 * punctuation mark, an emoji) it is the caret's own grapheme.
 */
export function wordSpan(
  segments: readonly Segment[],
  point: SelectionPoint,
): SelectionSpan | undefined {
  const text = segments[point.segment]?.text;
  if (text === undefined) return undefined;
  const part = words.segment(text).containing(point.index);
  if (part?.isWordLike) {
    return {
      from: { segment: point.segment, index: part.index },
      to: { segment: point.segment, index: part.index + part.segment.length },
    };
  }
  return { from: point, to: { segment: point.segment, index: graphemeEnd(text, point.index) } };
}

const oneLine = (text: string): VisualLines => ({
  starts: [0],
  widths: [indexToColumn(text, text.length)],
});

function linesFor(segments: readonly Segment[], segment: number, linesOf: LinesOf): VisualLines {
  const lines = linesOf(segment);
  if (lines && lines.starts.length > 0) return lines;
  return oneLine(segments[segment]?.text ?? "");
}

function lineAt(lines: VisualLines, column: number): number {
  return Math.max(
    0,
    lines.starts.findLastIndex((start) => start <= column),
  );
}

export function lineOfPoint(
  segments: readonly Segment[],
  point: SelectionPoint,
  linesOf: LinesOf,
): number {
  const text = segments[point.segment]?.text;
  if (text === undefined) return 0;
  const lines = linesFor(segments, point.segment, linesOf);
  const toCol = lines.indexToColumn ?? indexToColumn;
  return lineAt(lines, toCol(text, point.index));
}

/** The grapheme of a visual line at `offset` display columns from the line's start (at most last). */
function indexOnLine(text: string, lines: VisualLines, line: number, offset: number): number {
  const start = lines.starts[line] ?? 0;
  const width = lines.widths[line] ?? 0;
  const column = start + Math.min(Math.max(0, offset), Math.max(0, width - 1));
  const toIdx = lines.columnToIndex ?? columnToIndex;
  return Math.min(toIdx(text, column, "floor"), lastIndex(text));
}

/**
 * One visual line up or down, keeping the display column. Past the top or bottom of a segment it
 * enters the neighbouring one; at the start or end of the page the point stays.
 *
 * `goal` is the column (counted from the start of the visual line) to aim for so a run of moves
 * through a short line returns to the original column.
 */
export function moveVertical(
  segments: readonly Segment[],
  point: SelectionPoint,
  direction: 1 | -1,
  linesOf: LinesOf,
  goal?: number,
): { readonly point: SelectionPoint; readonly goal: number } {
  const text = segments[point.segment]?.text;
  if (text === undefined) return { point, goal: goal ?? 0 };
  const lines = linesFor(segments, point.segment, linesOf);
  const toCol = lines.indexToColumn ?? indexToColumn;
  const col = toCol(text, point.index);
  const line = lineAt(lines, col);
  const wanted = goal ?? col - (lines.starts[line] ?? 0);

  let segment = point.segment;
  let target = line + direction;
  if (target < 0 || target >= lines.starts.length) {
    segment += direction;
    const nextSeg = segments[segment];
    if (nextSeg === undefined) return { point, goal: wanted };
    const next = linesFor(segments, segment, linesOf);
    target = direction === 1 ? 0 : next.starts.length - 1;
    return {
      point: { segment, index: indexOnLine(nextSeg.text, next, target, wanted) },
      goal: wanted,
    };
  }
  return { point: { segment, index: indexOnLine(text, lines, target, wanted) }, goal: wanted };
}

/** The span between a fixed end and the caret, both graphemes included, whichever comes first. */
export function selectionSpan(
  segments: readonly Segment[],
  fixed: SelectionPoint,
  caret: SelectionPoint,
): SelectionSpan | undefined {
  const [from, last] = before(caret, fixed) ? [caret, fixed] : [fixed, caret];
  const text = segments[last.segment]?.text;
  if (text === undefined || segments[from.segment] === undefined) return undefined;
  return { from, to: { segment: last.segment, index: graphemeEnd(text, last.index) } };
}

export function spanRanges(segments: readonly Segment[], span: SelectionSpan): SegmentRange[] {
  const ranges: SegmentRange[] = [];
  const startSegment = Math.max(0, span.from.segment);
  const endSegment = Math.min(segments.length - 1, span.to.segment);
  for (let segment = startSegment; segment <= endSegment; segment++) {
    const text = segments[segment]?.text;
    if (text === undefined) continue;
    ranges.push({
      segment,
      start: segment === span.from.segment ? span.from.index : 0,
      end: segment === span.to.segment ? span.to.index : text.length,
    });
  }
  return ranges;
}

export function caretRange(
  segments: readonly Segment[],
  point: SelectionPoint,
): SegmentRange | undefined {
  const text = segments[point.segment]?.text;
  return text === undefined
    ? undefined
    : { segment: point.segment, start: point.index, end: graphemeEnd(text, point.index) };
}
