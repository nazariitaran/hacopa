/**
 * Case-insensitive literal substring search over a parsed page's segments.
 *
 * The folded text is built once per segment list and searched linearly into a compact `Int32Array`
 * of `(segmentIndex, start, end)` triples so even 1 MB documents with tens of thousands of hits stay
 * within interactive TUI frame budgets.
 */
import { foldName } from "../names.ts";
import type { Segment } from "./segments.ts";

// `segmentsOf()` strips control characters via `sanitize()`, so NUL never appears in segment text.
const SEPARATOR = "\u0000";

/**
 * Case-folds text for literal search, normalizing Greek final sigma (`ς`) to medial sigma (`σ`)
 * so queries match both medial and final forms without changing UTF-16 code-unit length.
 */
function foldSearch(text: string): string {
  const lower = foldName(text);
  return lower.includes("ς") ? lower.replaceAll("ς", "σ") : lower;
}

/** One match in a document's searchable segments (`end` is exclusive, in string indices). */
export interface DocumentMatch {
  readonly index: number;
  readonly segment: number;
  readonly segmentKey: string;
  readonly start: number;
  readonly end: number;
}

interface DriftMap {
  readonly start: Int32Array;
  readonly end: Int32Array;
}

/** Per-code-point mapping from folded indices back to original indices when case-folding changed length. */
function buildDriftMap(raw: string): DriftMap {
  const start: number[] = [];
  const end: number[] = [];
  for (let r = 0; r < raw.length; ) {
    const cp = raw.codePointAt(r) ?? 0;
    const step = cp > 0xffff ? 2 : 1;
    const folded = foldSearch(raw.slice(r, r + step));
    for (let k = 0; k < folded.length; k++) {
      start.push(r);
      end.push(r + step);
    }
    r += step;
  }
  return { start: Int32Array.from(start), end: Int32Array.from(end) };
}

/**
 * Reusable case-folded search index over an ordered list of segments.
 * Build lazily on first search and discard when the page's segments change.
 */
export class DocumentSearchIndex {
  readonly segments: readonly Segment[];
  readonly #byKey: Map<string, number>;
  readonly #joined: string;
  readonly #starts: Int32Array;
  readonly #sameLength: Uint8Array;
  readonly #drift = new Map<number, DriftMap>();

  constructor(segments: readonly Segment[]) {
    this.segments = segments;
    this.#byKey = new Map();
    const starts = new Int32Array(segments.length);
    const sameLength = new Uint8Array(segments.length);
    const parts = new Array<string>(segments.length);
    let offset = 0;
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (seg === undefined) continue;
      if (!this.#byKey.has(seg.key)) this.#byKey.set(seg.key, i);
      const folded = foldSearch(seg.text);
      starts[i] = offset;
      sameLength[i] = folded.length === seg.text.length ? 1 : 0;
      parts[i] = folded;
      offset += folded.length + SEPARATOR.length;
    }
    this.#starts = starts;
    this.#sameLength = sameLength;
    this.#joined = parts.join(SEPARATOR);
  }

  /** Index of `key` in `segments`, or -1 when not searchable. */
  indexOfKey(key: string): number {
    return this.#byKey.get(key) ?? -1;
  }

  /** Find all non-overlapping case-insensitive occurrences of `query` in segment reading order. */
  search(query: string): DocumentSearchResults {
    if (query.length === 0 || this.segments.length === 0) {
      return EMPTY_SEARCH_RESULTS;
    }
    const folded = foldSearch(query);
    if (folded.length === 0) return EMPTY_SEARCH_RESULTS;

    const triples: number[] = [];
    if (folded.includes(SEPARATOR)) {
      this.#scanEach(folded, triples);
    } else {
      this.#scanJoined(folded, triples);
    }
    if (triples.length === 0) return EMPTY_SEARCH_RESULTS;
    return new DocumentSearchResults(this, Int32Array.from(triples));
  }

  #mapRange(segIndex: number, fStart: number, fEnd: number): readonly [number, number] {
    if (this.#sameLength[segIndex] === 1) return [fStart, fEnd];
    let map = this.#drift.get(segIndex);
    if (map === undefined) {
      map = buildDriftMap(this.segments[segIndex]?.text ?? "");
      this.#drift.set(segIndex, map);
    }
    const rawStart = map.start[fStart] ?? 0;
    const rawEnd = map.end[Math.max(fStart, fEnd - 1)] ?? rawStart;
    return [rawStart, rawEnd];
  }

  #scanEach(foldedQuery: string, out: number[]): void {
    const step = foldedQuery.length;
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i];
      if (seg === undefined) continue;
      const text = foldSearch(seg.text);
      for (
        let at = text.indexOf(foldedQuery);
        at !== -1;
        at = text.indexOf(foldedQuery, at + step)
      ) {
        const [start, end] = this.#mapRange(i, at, at + step);
        if (end > start) out.push(i, start, end);
      }
    }
  }

  #scanJoined(foldedQuery: string, out: number[]): void {
    const joined = this.#joined;
    const starts = this.#starts;
    const segCount = starts.length;
    const step = foldedQuery.length;
    let segIndex = 0;
    for (
      let at = joined.indexOf(foldedQuery);
      at !== -1;
      at = joined.indexOf(foldedQuery, at + step)
    ) {
      while (segIndex + 1 < segCount && (starts[segIndex + 1] ?? 0) <= at) segIndex++;
      const localStart = at - (starts[segIndex] ?? 0);
      const [start, end] = this.#mapRange(segIndex, localStart, localStart + step);
      if (end > start) out.push(segIndex, start, end);
    }
  }
}

/**
 * Compact, sorted match list for one query over a `DocumentSearchIndex`.
 * Matches are stored in reading order as flat `(segmentIndex, start, end)` triples.
 */
export class DocumentSearchResults {
  readonly #index: DocumentSearchIndex | undefined;
  readonly #data: Int32Array;
  readonly count: number;

  constructor(index: DocumentSearchIndex | undefined, data: Int32Array) {
    this.#index = index;
    this.#data = data;
    this.count = Math.floor(data.length / 3);
  }

  /** The `i`-th match (0-based), or undefined when out of range. */
  at(i: number): DocumentMatch | undefined {
    if (i < 0 || i >= this.count || this.#index === undefined) return undefined;
    const base = i * 3;
    const segment = this.#data[base] ?? 0;
    const start = this.#data[base + 1] ?? 0;
    const end = this.#data[base + 2] ?? 0;
    const segmentKey = this.#index.segments[segment]?.key;
    if (segmentKey === undefined) return undefined;
    return { index: i, segment, segmentKey, start, end };
  }

  /**
   * Calls `visit` for every match inside `segmentKey` (in order). Uses binary search over the
   * compact array so only visible segments are touched when rendering highlights.
   */
  forSegment(
    segmentKey: string,
    visit: (matchIndex: number, start: number, end: number) => void,
  ): void {
    if (this.count === 0 || this.#index === undefined) return;
    const target = this.#index.indexOfKey(segmentKey);
    if (target < 0) return;

    // Lower-bound binary search for first match with `segment >= target`.
    let low = 0;
    let high = this.count;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((this.#data[mid * 3] ?? 0) < target) low = mid + 1;
      else high = mid;
    }
    for (let i = low; i < this.count; i++) {
      const base = i * 3;
      if ((this.#data[base] ?? 0) !== target) break;
      visit(i, this.#data[base + 1] ?? 0, this.#data[base + 2] ?? 0);
    }
  }

  /**
   * Returns a new `DocumentSearchResults` keeping only matches whose segment satisfies `keep`.
   * Evaluates `keep` once per distinct matched segment.
   */
  filter(keep: (segmentKey: string, segmentIndex: number) => boolean): DocumentSearchResults {
    if (this.count === 0 || this.#index === undefined) return EMPTY_SEARCH_RESULTS;
    let lastSeg = -1;
    let lastKeep = false;
    const out: number[] = [];
    for (let i = 0; i < this.count; i++) {
      const base = i * 3;
      const seg = this.#data[base] ?? 0;
      if (seg !== lastSeg) {
        lastSeg = seg;
        const key = this.#index.segments[seg]?.key;
        lastKeep = key !== undefined && keep(key, seg);
      }
      if (lastKeep) out.push(seg, this.#data[base + 1] ?? 0, this.#data[base + 2] ?? 0);
    }
    if (out.length === 0) return EMPTY_SEARCH_RESULTS;
    if (out.length === this.#data.length) return this;
    return new DocumentSearchResults(this.#index, Int32Array.from(out));
  }

  /**
   * Index of the first match at or after `(segmentIndex, offset)`, wrapping to 0 when all matches
   * precede the anchor. Returns -1 when there are no matches.
   */
  nearestFrom(segmentIndex: number, offset = 0): number {
    if (this.count === 0) return -1;
    let low = 0;
    let high = this.count;
    while (low < high) {
      const mid = (low + high) >> 1;
      const base = mid * 3;
      const seg = this.#data[base] ?? 0;
      const start = this.#data[base + 1] ?? 0;
      if (seg < segmentIndex || (seg === segmentIndex && start < offset)) low = mid + 1;
      else high = mid;
    }
    return low < this.count ? low : 0;
  }
}

export const EMPTY_SEARCH_RESULTS = new DocumentSearchResults(undefined, new Int32Array(0));
