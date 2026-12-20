// The straightforward re-anchoring that `src/core/markdown/anchors.ts` must agree with: every
// anchor looks its hint up by a scan and searches every segment for its quote on its own.
import type { PageThreadAnchor } from "../../../src/core/entities/comment.ts";
import type { ResolvedAnchor } from "../../../src/core/markdown/anchors.ts";
import type { Segment } from "../../../src/core/markdown/segments.ts";

const CONTEXT_LENGTH = 32;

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

export function referenceResolveAnchor(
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

function referenceReanchorAnchors(
  segments: readonly Segment[],
  anchors: readonly PageThreadAnchor[],
): { readonly anchors: readonly PageThreadAnchor[]; readonly changed: boolean } {
  let changed = false;
  const next = anchors.map((anchor) => {
    const found = referenceResolveAnchor(segments, anchor);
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

export function referenceReanchorThreads<
  T extends { readonly anchors: readonly PageThreadAnchor[] },
>(
  segments: readonly Segment[],
  threads: readonly T[],
): { readonly threads: readonly T[]; readonly changed: boolean } {
  let changed = false;
  const next = threads.map((thread) => {
    const result = referenceReanchorAnchors(segments, thread.anchors);
    if (!result.changed) return thread;
    changed = true;
    return { ...thread, anchors: result.anchors };
  });
  return { threads: changed ? next : threads, changed };
}
