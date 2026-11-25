/**
 * Comment anchoring over the rendered segments of a parsed markdown page.
 *
 * Pages are rewritten by the editor, the CLI and outside tools, so an anchor stores a quote with
 * surrounding context (plus segment key and offset hints) and is resolved against the page's
 * current segments instead of trusting stored offsets alone.
 */
import type { PageThreadAnchor } from "../comment.ts";
import { type Inline, parsePage, type Segment, segmentsOf } from "./segments.ts";

/** Characters of context kept on each side of a quote. */
export const CONTEXT_LENGTH = 32;

/** Where an anchor landed in the current segments. `end` is exclusive. */
export interface ResolvedAnchor {
  readonly segment: number;
  readonly segmentKey: string;
  readonly start: number;
  readonly end: number;
}

export interface ThreadRange extends ResolvedAnchor {
  /** Index into the thread's `anchors`. */
  readonly anchor: number;
}

export interface ThreadResolution {
  readonly threadId: number;
  /** The anchors that were found; may be fewer than the thread has. */
  readonly ranges: readonly ThreadRange[];
  /** No anchor was found: the thread is listed with its original quote only. */
  readonly detached: boolean;
}

export interface SelectionPoint {
  readonly segment: number;
  /** String index into the segment's text. */
  readonly index: number;
}

/** Highlight ids that are not threads: the keyboard caret, and the selection being extended. */
export const CARET_HIGHLIGHT = "\u0000caret";
export const SELECTION_HIGHLIGHT = "\u0000selection";

export type HighlightId = number | typeof CARET_HIGHLIGHT | typeof SELECTION_HIGHLIGHT;

export interface HighlightRange {
  /** String indices over the joined token text; `end` is exclusive. */
  readonly start: number;
  readonly end: number;
  readonly thread: HighlightId;
}

export interface HighlightPiece {
  token: Inline;
  /** Ids covering this piece, in the order their ranges were given; empty = unmarked. */
  readonly threads: HighlightId[];
  /** Index of the token this piece was cut from. */
  readonly source: number;
}

export interface QuoteOccurrence {
  /** 1-based occurrence number, matching `--occurrence <n>`. */
  readonly occurrence: number;
  readonly segment: number;
  readonly segmentKey: string;
  readonly start: number;
  readonly end: number;
  readonly line?: number;
  readonly anchor: PageThreadAnchor;
}

export type QuoteMatch =
  | { readonly kind: "matched"; readonly occurrence: QuoteOccurrence }
  | { readonly kind: "empty" }
  | { readonly kind: "cross-block" }
  | { readonly kind: "not-found"; readonly hint?: string }
  | { readonly kind: "ambiguous"; readonly occurrences: readonly QuoteOccurrence[] }
  | {
      readonly kind: "bad-occurrence";
      readonly occurrence: number;
      readonly count: number;
      readonly occurrences: readonly QuoteOccurrence[];
    };

// ---------------------------------------------------------------------------------------------
// Display columns <-> string indices

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** OpenTUI's `lineInfo` counts `\n` as 1 column, while `Bun.stringWidth("\n")` returns 0. */
const graphemeWidth = (segment: string): number =>
  segment === "\n" ? 1 : Bun.stringWidth(segment);

/**
 * Convert a display-column offset inside `text` (a CJK character counts 2) to a string index.
 *
 * The result is always a grapheme boundary and is clamped to `[0, text.length]`. A column that
 * falls inside a wide grapheme snaps to its start (`"floor"`, for the start of a selection) or to
 * its end (`"ceil"`, for the end of one).
 */
export function columnToIndex(
  text: string,
  column: number,
  snap: "floor" | "ceil" = "floor",
): number {
  if (!(column > 0)) return 0;
  let col = 0;
  for (const { segment, index } of segmenter.segment(text)) {
    const width = graphemeWidth(segment);
    if (column < col + width) {
      return snap === "ceil" && column > col ? index + segment.length : index;
    }
    col += width;
  }
  return text.length;
}

/** The display column at which the string index `index` starts; the inverse of `columnToIndex`. */
export function indexToColumn(text: string, index: number): number {
  let col = 0;
  for (const { segment, index: at } of segmenter.segment(text)) {
    if (at >= index) break;
    col += graphemeWidth(segment);
  }
  return col;
}

// ---------------------------------------------------------------------------------------------
// Creating anchors

const isLowSurrogate = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff;
const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;

function contextBefore(text: string, start: number): string {
  let from = Math.max(0, start - CONTEXT_LENGTH);
  if (from > 0 && isLowSurrogate(text.charCodeAt(from))) from += 1;
  return text.slice(from, start);
}

function contextAfter(text: string, end: number): string {
  let to = Math.min(text.length, end + CONTEXT_LENGTH);
  if (to < text.length && isHighSurrogate(text.charCodeAt(to - 1))) to -= 1;
  return text.slice(end, to);
}

function anchorAt(
  segments: readonly Segment[],
  segment: number,
  start: number,
  end: number,
): PageThreadAnchor | undefined {
  const seg = segments[segment];
  if (seg === undefined) return undefined;
  const { text, key } = seg;
  const from = Math.max(0, Math.min(start, end));
  const to = Math.min(text.length, Math.max(start, end));
  if (to <= from) return undefined;
  return {
    segmentKey: key,
    start: from,
    end: to,
    quote: text.slice(from, to),
    prefix: contextBefore(text, from),
    suffix: contextAfter(text, to),
    detached: false,
  };
}

/**
 * An anchor for the string range `[start, end)` of one segment, or `undefined` when the
 * segment does not exist or the selection is empty or only whitespace.
 */
export function createAnchor(
  segments: readonly Segment[],
  segment: number,
  start: number,
  end: number,
): PageThreadAnchor | undefined {
  const anchor = anchorAt(segments, segment, start, end);
  return anchor && anchor.quote.trim().length > 0 ? anchor : undefined;
}

/**
 * The anchors for a selection that may span several segments: one per segment, the first from
 * its start point to the segment's end, the last from the segment's start to its end point, the
 * ones in between whole. Whitespace-only parts are dropped; an empty result means the selection
 * holds nothing to comment on. The points may be given in either order.
 */
export function createAnchors(
  segments: readonly Segment[],
  a: SelectionPoint,
  b: SelectionPoint,
): PageThreadAnchor[] {
  const [from, to] =
    a.segment < b.segment || (a.segment === b.segment && a.index <= b.index) ? [a, b] : [b, a];
  const startSegment = Math.max(0, from.segment);
  const endSegment = Math.min(segments.length - 1, to.segment);
  const anchors: PageThreadAnchor[] = [];
  for (let segment = startSegment; segment <= endSegment; segment++) {
    const text = segments[segment]?.text;
    if (text === undefined) continue;
    const anchor = createAnchor(
      segments,
      segment,
      segment === from.segment ? from.index : 0,
      segment === to.segment ? to.index : text.length,
    );
    if (anchor) anchors.push(anchor);
  }
  return anchors;
}

// ---------------------------------------------------------------------------------------------
// Resolving and re-anchoring

function commonSuffixBefore(prefix: string, text: string, start: number): number {
  let n = 0;
  const max = Math.min(prefix.length, start);
  while (n < max && prefix.charCodeAt(prefix.length - 1 - n) === text.charCodeAt(start - 1 - n)) {
    n++;
  }
  return n;
}

function commonPrefixAfter(suffix: string, text: string, end: number): number {
  let n = 0;
  const max = Math.min(suffix.length, text.length - end);
  while (n < max && suffix.charCodeAt(n) === text.charCodeAt(end + n)) {
    n++;
  }
  return n;
}

/** 0..2: how much of the stored prefix and suffix surrounds a candidate. */
function contextScore(anchor: PageThreadAnchor, text: string, start: number, end: number): number {
  const before =
    anchor.prefix.length === 0
      ? start === 0
        ? 1
        : 0
      : commonSuffixBefore(anchor.prefix, text, start) / anchor.prefix.length;
  const after =
    anchor.suffix.length === 0
      ? end === text.length
        ? 1
        : 0
      : commonPrefixAfter(anchor.suffix, text, end) / anchor.suffix.length;
  return before + after;
}

/**
 * Find an anchor in the current segments.
 *
 * The hint (segment key and offset) is trusted when the quote is still there. Otherwise every
 * occurrence of the quote in every segment is a candidate, scored by how much of the stored prefix
 * and suffix surrounds it (this dominates, telling repeated phrases apart) with nearness to the
 * hint as the tie-breaker. No occurrence means the anchor is unresolved.
 */
export function resolveAnchor(
  segments: readonly Segment[],
  anchor: PageThreadAnchor,
): ResolvedAnchor | undefined {
  const { quote } = anchor;
  if (quote.length === 0) return undefined;

  const hintIndex = segments.findIndex((seg) => seg.key === anchor.segmentKey);
  if (hintIndex !== -1 && Number.isInteger(anchor.start) && anchor.start >= 0) {
    const hintSeg = segments[hintIndex];
    if (hintSeg?.text.startsWith(quote, anchor.start)) {
      return {
        segment: hintIndex,
        segmentKey: hintSeg.key,
        start: anchor.start,
        end: anchor.start + quote.length,
      };
    }
  }

  let best: ResolvedAnchor | undefined;
  let bestScore = -1;
  for (let index = 0; index < segments.length; index++) {
    const seg = segments[index];
    if (seg === undefined) continue;
    const { text, key } = seg;
    for (let at = text.indexOf(quote); at !== -1; at = text.indexOf(quote, at + 1)) {
      const end = at + quote.length;
      const segmentDistance = hintIndex === -1 ? index : Math.abs(index - hintIndex);
      const startDistance = index === hintIndex ? Math.abs(at - anchor.start) : 0;
      const score =
        contextScore(anchor, text, at, end) +
        0.3 / (1 + segmentDistance) +
        0.01 / (1 + startDistance);
      if (score > bestScore) {
        bestScore = score;
        best = { segment: index, segmentKey: key, start: at, end };
      }
    }
  }
  return best;
}

/** Resolve every anchor of a thread. Partially resolved threads keep the ranges that were found. */
export function resolveThread(
  segments: readonly Segment[],
  thread: { readonly id: number; readonly anchors: readonly PageThreadAnchor[] },
): ThreadResolution {
  const ranges: ThreadRange[] = [];
  for (let index = 0; index < thread.anchors.length; index++) {
    const anchor = thread.anchors[index];
    if (anchor === undefined) continue;
    const found = resolveAnchor(segments, anchor);
    if (found) ranges.push({ anchor: index, ...found });
  }
  return { threadId: thread.id, ranges, detached: ranges.length === 0 };
}

export function resolveThreads(
  segments: readonly Segment[],
  threads: readonly { readonly id: number; readonly anchors: readonly PageThreadAnchor[] }[],
): ThreadResolution[] {
  return threads.map((thread) => resolveThread(segments, thread));
}

/**
 * Re-anchor a list of anchors against updated segments. Resolved anchors refresh their segment
 * key, offsets, context and clear `detached`; unresolved anchors keep their quote and hints and
 * are marked `detached: true`. `changed` is false when every anchor stayed identical.
 */
export function reanchorAnchors(
  segments: readonly Segment[],
  anchors: readonly PageThreadAnchor[],
): { readonly anchors: readonly PageThreadAnchor[]; readonly changed: boolean } {
  let changed = false;
  const next = anchors.map((anchor) => {
    const found = resolveAnchor(segments, anchor);
    if (!found) {
      if (anchor.detached) return anchor;
      changed = true;
      return { ...anchor, detached: true };
    }
    const refreshed = anchorAt(segments, found.segment, found.start, found.end);
    if (
      !refreshed ||
      (!anchor.detached &&
        refreshed.segmentKey === anchor.segmentKey &&
        refreshed.start === anchor.start &&
        refreshed.end === anchor.end &&
        refreshed.prefix === anchor.prefix &&
        refreshed.suffix === anchor.suffix)
    ) {
      return anchor;
    }
    changed = true;
    return refreshed;
  });
  return { anchors: changed ? next : anchors, changed };
}

/**
 * Re-anchor every thread against updated segments. Unchanged threads keep their original object
 * reference so storage can skip writing them.
 */
export function reanchorThreads<T extends { readonly anchors: readonly PageThreadAnchor[] }>(
  segments: readonly Segment[],
  threads: readonly T[],
): { readonly threads: readonly T[]; readonly changed: boolean } {
  let changed = false;
  const next = threads.map((thread) => {
    const result = reanchorAnchors(segments, thread.anchors);
    if (!result.changed) return thread;
    changed = true;
    return { ...thread, anchors: result.anchors };
  });
  return { threads: changed ? next : threads, changed };
}

// ---------------------------------------------------------------------------------------------
// Quote matching (CLI `comment create`)

function findQuoteOccurrences(segments: readonly Segment[], quote: string): QuoteOccurrence[] {
  const occurrences: QuoteOccurrence[] = [];
  for (let index = 0; index < segments.length; index++) {
    const seg = segments[index];
    if (seg === undefined) continue;
    const { text, key, line } = seg;
    for (let at = text.indexOf(quote); at !== -1; at = text.indexOf(quote, at + 1)) {
      const end = at + quote.length;
      const anchor = anchorAt(segments, index, at, end);
      if (anchor === undefined) continue;
      occurrences.push(
        line === undefined
          ? {
              occurrence: occurrences.length + 1,
              segment: index,
              segmentKey: key,
              start: at,
              end,
              anchor,
            }
          : {
              occurrence: occurrences.length + 1,
              segment: index,
              segmentKey: key,
              start: at,
              end,
              line,
              anchor,
            },
      );
    }
  }
  return occurrences;
}

function spansMultipleSegments(
  segments: readonly Segment[],
  quote: string,
  parsed: readonly Segment[],
): boolean {
  if (parsed.length > 1) return true;

  const lines = quote
    .replace(/\r\n?/g, "\n")
    .split(/\n+/)
    .filter((line) => line.length > 0);
  if (lines.length >= 2) {
    const first = lines[0] ?? "";
    const last = lines[lines.length - 1] ?? "";
    for (let i = 0; i + lines.length <= segments.length; i++) {
      const startSeg = segments[i];
      const endSeg = segments[i + lines.length - 1];
      if (startSeg === undefined || endSeg === undefined) continue;
      if (!startSeg.text.endsWith(first) || !endSeg.text.startsWith(last)) continue;
      let middleMatches = true;
      for (let k = 1; k < lines.length - 1; k++) {
        if (segments[i + k]?.text !== lines[k]) {
          middleMatches = false;
          break;
        }
      }
      if (middleMatches) return true;
    }
  }

  // Only treat a space-joined match as cross-block when the trimmed quote is not already inside
  // one segment, so leading/trailing spaces on a single-segment quote stay `not-found`.
  const trimmed = quote.trim();
  if (trimmed.length > 0 && !segments.some((seg) => seg.text.includes(trimmed))) {
    const joined = segments.map((seg) => seg.text).join(" ");
    if (joined.includes(trimmed)) return true;
  }
  return false;
}

/**
 * Match a quote against the drawn text of `segments`.
 *
 * - Exact match in one segment succeeds (or returns `ambiguous` when repeated and `occurrence` is
 *   omitted; 1-based `occurrence` picks one).
 * - A quote spanning multiple blocks is refused (`cross-block`).
 * - A quote containing markdown markers that is not found returns `not-found` with `hint` set to
 *   its drawn form when that drawn form exists in the page.
 */
export function matchQuote(
  segments: readonly Segment[],
  quote: string,
  occurrence?: number,
): QuoteMatch {
  if (quote.trim().length === 0) return { kind: "empty" };

  const occurrences = findQuoteOccurrences(segments, quote);
  if (occurrences.length > 0) {
    if (occurrence !== undefined) {
      if (!Number.isInteger(occurrence) || occurrence < 1 || occurrence > occurrences.length) {
        return { kind: "bad-occurrence", occurrence, count: occurrences.length, occurrences };
      }
      const picked = occurrences[occurrence - 1];
      if (picked !== undefined) return { kind: "matched", occurrence: picked };
    }
    if (occurrences.length === 1) {
      const only = occurrences[0];
      if (only !== undefined) return { kind: "matched", occurrence: only };
    }
    return { kind: "ambiguous", occurrences };
  }

  const parsed = segmentsOf(parsePage(quote));
  if (spansMultipleSegments(segments, quote, parsed)) return { kind: "cross-block" };

  if (parsed.length === 1) {
    const drawn = parsed[0]?.text;
    if (
      drawn !== undefined &&
      drawn !== quote &&
      drawn.length > 0 &&
      findQuoteOccurrences(segments, drawn).length > 0
    ) {
      return { kind: "not-found", hint: drawn };
    }
  }

  return { kind: "not-found" };
}

// ---------------------------------------------------------------------------------------------
// Highlighting

const highlightKey = (ids: readonly HighlightId[]): string =>
  ids.map((id) => (typeof id === "number" ? `#${id}` : `s:${id}`)).join("\u0000");

/**
 * Split a segment's tokens at the boundaries of the given ranges. Each piece keeps its token's
 * style and link metadata and lists the ids covering it; ranges may overlap. Neighbouring pieces
 * of one token with the same ids are merged, so touching ranges of one thread do not fragment.
 */
export function splitTokens(
  tokens: readonly Inline[],
  ranges: readonly HighlightRange[],
): HighlightPiece[] {
  const live = ranges.filter((range) => range.end > range.start);
  const pieces: HighlightPiece[] = [];
  let offset = 0;

  for (let source = 0; source < tokens.length; source++) {
    const token = tokens[source];
    if (token === undefined) continue;
    const tokenStart = offset;
    const tokenEnd = offset + token.text.length;
    offset = tokenEnd;

    if (tokenStart === tokenEnd) {
      pieces.push({ token, threads: [], source });
      continue;
    }

    const overlapping = live.filter((range) => range.start < tokenEnd && range.end > tokenStart);
    if (overlapping.length === 0) {
      pieces.push({ token, threads: [], source });
      continue;
    }

    const cuts = new Set<number>([tokenStart, tokenEnd]);
    for (const { start, end } of overlapping) {
      if (start > tokenStart && start < tokenEnd) cuts.add(start);
      if (end > tokenStart && end < tokenEnd) cuts.add(end);
    }
    const points = [...cuts].sort((a, b) => a - b);

    let last: HighlightPiece | undefined;
    let lastKey = "";
    for (let i = 0; i + 1 < points.length; i++) {
      const from = points[i];
      const to = points[i + 1];
      if (from === undefined || to === undefined) continue;
      const seen = new Set<HighlightId>();
      const threads: HighlightId[] = [];
      for (const range of overlapping) {
        if (range.start < to && range.end > from && !seen.has(range.thread)) {
          seen.add(range.thread);
          threads.push(range.thread);
        }
      }
      const key = highlightKey(threads);
      const slice = token.text.slice(from - tokenStart, to - tokenStart);
      if (last && key === lastKey) {
        last.token = { ...last.token, text: last.token.text + slice };
        continue;
      }
      last = { token: { ...token, text: slice }, threads, source };
      lastKey = key;
      pieces.push(last);
    }
  }
  return pieces;
}
