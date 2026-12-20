// Pure helpers for reader thread highlights, keyboard caret layout mapping, and revealing hidden
// segments inside closed expanders or inactive tabs. No OpenTUI or React.
import type { PageThread, PageThreadAnchor } from "../../../core/entities/comment.ts";
import {
  CARET_HIGHLIGHT,
  type HighlightId,
  type HighlightRange,
  resolveAnchor,
  SEARCH_ACTIVE_HIGHLIGHT,
  SEARCH_MATCH_HIGHLIGHT,
  SELECTION_HIGHLIGHT,
  type SelectionPoint,
  splitTokens,
} from "../../../core/markdown/anchors.ts";
import { type LinesOf, lineOfPoint, type VisualLines } from "../../../core/markdown/caret.ts";
import type { PageNode, Segment } from "../../../core/markdown/segments.ts";
import { eachFullRun } from "./code-scroll.ts";
import {
  cells,
  type FenceViews,
  fenceViewOf,
  type PageLayout,
  type Run,
  type RunStyle,
  type ViewState,
} from "./runs.ts";
import { FENCE_VIEWS } from "./views.ts";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * Display width of one grapheme in a laid-out run: matches `wrap.ts` (`Bun.stringWidth`, with
 * `\t` expanded to 4 spaces in code and html segments).
 */
function graphemeCells(grapheme: string, expandTabs: boolean): number {
  if (grapheme === "\t") return expandTabs ? 4 : 0;
  return Bun.stringWidth(grapheme);
}

/** Convert a string index in a segment's text to its display column in the laid-out runs. */
export function segmentIndexToColumn(text: string, index: number, expandTabs = false): number {
  if (!(index > 0)) return 0;
  let col = 0;
  for (const { segment, index: at } of graphemes.segment(text)) {
    if (at >= index) break;
    col += graphemeCells(segment, expandTabs);
  }
  return col;
}

/**
 * Convert a display column in a segment's (or run's) text to a string index on a grapheme
 * boundary, clamped to `[0, text.length]`.
 */
export function segmentColumnToIndex(
  text: string,
  column: number,
  snap: "floor" | "ceil" = "floor",
  expandTabs = false,
): number {
  if (!(column > 0)) return 0;
  let col = 0;
  for (const { segment, index } of graphemes.segment(text)) {
    const width = graphemeCells(segment, expandTabs);
    if (width === 0) continue;
    if (column < col + width) {
      return snap === "ceil" && column > col ? index + segment.length : index;
    }
    col += width;
  }
  return text.length;
}

/** Whether a segment expands tabs to 4 spaces when laid out. */
export function expandsTabs(segment: Segment): boolean {
  return segment.kind === "code" || segment.kind === "html";
}

/** One highlight range on a segment, in display columns (`colEnd` exclusive). */
export interface ColumnHighlightRange {
  readonly colStart: number;
  readonly colEnd: number;
  readonly id: HighlightId;
}

/** Resolved display-column highlight ranges per segment key for all open, non-detached threads. */
export function threadHighlights(
  segments: readonly Segment[],
  byKey: ReadonlyMap<string, { readonly index: number; readonly segment: Segment }>,
  threads: readonly PageThread[],
): ReadonlyMap<string, readonly ColumnHighlightRange[]> {
  const map = new Map<string, ColumnHighlightRange[]>();
  for (const thread of threads) {
    if (thread.resolved) continue;
    for (const anchor of thread.anchors) {
      if (anchor.detached) continue;
      const resolved = resolveOneAnchor(segments, byKey, anchor);
      if (resolved === undefined) continue;
      const seg = byKey.get(resolved.segmentKey)?.segment;
      if (seg === undefined) continue;
      const tabs = expandsTabs(seg);
      const colStart = segmentIndexToColumn(seg.text, resolved.start, tabs);
      const colEnd = segmentIndexToColumn(seg.text, resolved.end, tabs);
      if (colEnd <= colStart) continue;
      let list = map.get(resolved.segmentKey);
      if (list === undefined) {
        list = [];
        map.set(resolved.segmentKey, list);
      }
      list.push({ colStart, colEnd, id: thread.id });
    }
  }
  return map;
}

/** Fast-path anchor lookup by hint, falling back to full `resolveAnchor` when moved. */
export function resolveOneAnchor(
  segments: readonly Segment[],
  byKey: ReadonlyMap<string, { readonly index: number; readonly segment: Segment }>,
  anchor: PageThreadAnchor,
): { readonly segmentKey: string; readonly start: number; readonly end: number } | undefined {
  if (anchor.quote.length === 0) return undefined;
  const hint = byKey.get(anchor.segmentKey);
  if (
    hint !== undefined &&
    Number.isInteger(anchor.start) &&
    anchor.start >= 0 &&
    hint.segment.text.startsWith(anchor.quote, anchor.start)
  ) {
    return {
      segmentKey: hint.segment.key,
      start: anchor.start,
      end: anchor.start + anchor.quote.length,
    };
  }
  const found = resolveAnchor(segments, anchor);
  return found === undefined
    ? undefined
    : { segmentKey: found.segmentKey, start: found.start, end: found.end };
}

const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;

/**
 * Convert a sorted list of `(start, end, id)` string-index ranges inside `segment.text` to display
 * columns in a single linear pass (O(1) per match on printable ASCII segments).
 */
export function segmentRangesToColumns(
  segment: Segment,
  ranges: readonly { readonly start: number; readonly end: number; readonly id: HighlightId }[],
): ColumnHighlightRange[] {
  if (ranges.length === 0) return [];
  const text = segment.text;
  if (PRINTABLE_ASCII.test(text)) {
    const out: ColumnHighlightRange[] = [];
    for (const r of ranges) {
      if (r.end > r.start) out.push({ colStart: r.start, colEnd: r.end, id: r.id });
    }
    return out;
  }
  const tabs = expandsTabs(segment);
  // Collect unique sorted indices so we walk `Intl.Segmenter` at most once for the whole segment.
  const targets = new Set<number>();
  for (const r of ranges) {
    targets.add(r.start);
    targets.add(r.end);
  }
  const sorted = [...targets].sort((a, b) => a - b);
  const cols = new Map<number, number>();
  let next = 0;
  while (next < sorted.length && (sorted[next] ?? 0) <= 0) {
    cols.set(sorted[next] ?? 0, 0);
    next++;
  }
  let col = 0;
  for (const { segment: g, index: at } of graphemes.segment(text)) {
    while (next < sorted.length && at >= (sorted[next] ?? 0)) {
      cols.set(sorted[next] ?? 0, col);
      next++;
    }
    if (next >= sorted.length) break;
    col += graphemeCells(g, tabs);
  }
  while (next < sorted.length) {
    cols.set(sorted[next] ?? 0, col);
    next++;
  }
  const out: ColumnHighlightRange[] = [];
  for (const r of ranges) {
    const colStart = cols.get(r.start) ?? 0;
    const colEnd = cols.get(r.end) ?? colStart;
    if (colEnd > colStart) out.push({ colStart, colEnd, id: r.id });
  }
  return out;
}

/**
 * Precedence: keyboard `caret` (`background` fg on `caret` bg) > keyboard `selection` (`text` on
 * `selection`) > `searchActive` (`background` on `searchActive`) > `searchMatch` >
 * `commentActive` > `commentHighlight`. Syntax `fg` colours stay intact on `searchMatch` and
 * comment highlights.
 */
function styleWithHighlights(
  base: RunStyle,
  ids: readonly HighlightId[],
  activeThreadId: number | null,
): RunStyle {
  if (ids.length === 0) return base;
  if (ids.includes(CARET_HIGHLIGHT)) return { ...base, fg: "background", bg: "caret" };
  if (ids.includes(SELECTION_HIGHLIGHT)) return { ...base, fg: "text", bg: "selection" };
  if (ids.includes(SEARCH_ACTIVE_HIGHLIGHT)) {
    return { ...base, fg: "background", bg: "searchActive" };
  }
  if (ids.includes(SEARCH_MATCH_HIGHLIGHT)) return { ...base, bg: "searchMatch" };
  if (activeThreadId !== null && ids.includes(activeThreadId)) {
    return { ...base, bg: "commentActive" };
  }
  return { ...base, bg: "commentHighlight" };
}

/**
 * Applies thread, selection and caret highlights to one laid-out line's runs using `splitTokens`,
 * preserving `segment`, `column`, and syntax `fg` colours. Returns the original `runs` array with
 * no allocations when nothing on the line is highlighted.
 */
export function applyLineHighlights(
  runs: readonly Run[],
  highlightsFor: (segmentKey: string) => readonly ColumnHighlightRange[] | undefined,
  activeThreadId: number | null,
): readonly Run[] {
  let any = false;
  for (const run of runs) {
    if (run.segment !== undefined && run.column !== undefined && highlightsFor(run.segment)) {
      any = true;
      break;
    }
  }
  if (!any) return runs;

  const out: Run[] = [];
  for (const run of runs) {
    if (run.segment === undefined || run.column === undefined) {
      out.push(run);
      continue;
    }
    const ranges = highlightsFor(run.segment);
    if (ranges === undefined || ranges.length === 0) {
      out.push(run);
      continue;
    }
    const runStart = run.column;
    const runWidth = cells(run.text);
    const runEnd = runStart + runWidth;
    const localRanges: HighlightRange[] = [];
    for (const range of ranges) {
      if (range.colEnd <= runStart || range.colStart >= runEnd) continue;
      const ovStart = Math.max(0, range.colStart - runStart);
      const ovEnd = Math.min(runWidth, range.colEnd - runStart);
      const start = segmentColumnToIndex(run.text, ovStart, "floor");
      const end = segmentColumnToIndex(run.text, ovEnd, "ceil");
      if (end > start) localRanges.push({ start, end, thread: range.id });
    }
    if (localRanges.length === 0) {
      out.push(run);
      continue;
    }
    const pieces = splitTokens([{ text: run.text }], localRanges);
    let col = runStart;
    for (const piece of pieces) {
      const text = piece.token.text;
      if (text.length === 0) continue;
      out.push({
        text,
        style: styleWithHighlights(run.style, piece.threads, activeThreadId),
        segment: run.segment,
        column: col,
      });
      col += cells(text);
    }
  }
  return out;
}

/**
 * State updates needed to reveal a segment inside any closed `details` expanders or inactive `tab`
 * blocks along its ancestor chain in `nodes` (handling arbitrary nesting), and inside a fenced block
 * whose fence view draws something other than its text.
 */
export function revealAncestors(
  nodes: readonly PageNode[],
  segmentKey: string,
  fences: FenceViews = FENCE_VIEWS,
): { readonly key: string; readonly value: unknown }[] {
  const colon = segmentKey.indexOf(":");
  const targetNodeId = colon < 0 ? segmentKey : segmentKey.slice(0, colon);
  const path = findNodePath(nodes, targetNodeId);
  if (path === undefined) return [];

  const updates: { readonly key: string; readonly value: unknown }[] = [];
  const target = path.at(-1);
  const blockIndex = Number(segmentKey.split(":")[1]);
  const block = target?.kind === "markdown" ? target.blocks[blockIndex] : undefined;
  const view = block?.kind === "code" ? fenceViewOf(fences, block) : undefined;
  if (view !== undefined) updates.push(...view.reveal(`${targetNodeId}:${blockIndex}`));
  for (let i = 0; i < path.length - 1; i++) {
    const node = path[i];
    const next = path[i + 1];
    if (node === undefined || node.kind !== "container") continue;
    if (node.name === "details") {
      updates.push({ key: `${node.id}:open`, value: true });
    } else if (node.name === "tabs" && next !== undefined) {
      const tabs = node.children.filter(
        (child) => child.kind === "container" && child.name === "tab",
      );
      const tabIndex = tabs.indexOf(next);
      if (tabIndex >= 0) updates.push({ key: `${node.id}:tab`, value: tabIndex });
    }
  }
  return updates;
}

/**
 * Collects the ids of `MarkdownNode`s currently hidden inside a closed `details` expander or
 * inactive `tab` block. Keeps container visibility rules alongside `revealAncestors()`.
 */
export function collapsedNodeIds(
  nodes: readonly PageNode[],
  state: ViewState,
): ReadonlySet<string> {
  const collapsed = new Set<string>();
  const visit = (list: readonly PageNode[], hidden: boolean): void => {
    for (const node of list) {
      if (node.kind === "markdown") {
        if (hidden) collapsed.add(node.id);
        continue;
      }
      if (node.kind !== "container") continue;
      if (node.name === "details") {
        const open = state.get(`${node.id}:open`, node.attrs.open === "yes");
        visit(node.children, hidden || !open);
      } else if (node.name === "tabs") {
        const tabs = node.children.filter((c) => c.kind === "container" && c.name === "tab");
        if (tabs.length === 0) {
          visit(node.children, hidden);
        } else {
          const active = Math.max(0, Math.min(tabs.length - 1, state.get(`${node.id}:tab`, 0)));
          let tabIndex = 0;
          for (const child of node.children) {
            if (child.kind === "container" && child.name === "tab") {
              visit(child.children, hidden || tabIndex !== active);
              tabIndex++;
            } else {
              visit([child], hidden);
            }
          }
        }
      } else {
        visit(node.children, hidden);
      }
    }
  };
  visit(nodes, false);
  return collapsed;
}

function findNodePath(nodes: readonly PageNode[], targetId: string): PageNode[] | undefined {
  for (const node of nodes) {
    if (node.kind === "markdown" && node.id === targetId) return [node];
    if (node.kind === "container") {
      const found = findNodePath(node.children, targetId);
      if (found !== undefined) return [node, ...found];
    }
  }
  return undefined;
}

interface VisibleSegmentEntry {
  readonly visual: VisualLines;
  readonly pageLines: readonly number[];
}

/** Mapping between visible laid-out lines and `Segment`s, for keyboard caret navigation. */
export interface VisibleSegmentMap {
  readonly segments: readonly Segment[];
  readonly indexByKey: ReadonlyMap<string, number>;
  readonly linesOf: LinesOf;
  /** The 0-based `PageLayout` line index holding `point`, or undefined if not laid out. */
  pageLineOf(point: SelectionPoint): number | undefined;
  /** Whether display column `col` is drawn on some line of `segIndex` (false for wrap spaces). */
  isDrawnColumn(segIndex: number, col: number): boolean;
}

/**
 * Builds the visible-segment map for a `PageLayout`: only segments currently drawn in the layout
 * (skipping closed expanders and inactive tabs), in visual reading order.
 */
export function buildVisibleSegmentMap(
  layout: PageLayout,
  byKey: ReadonlyMap<string, { readonly index: number; readonly segment: Segment }>,
): VisibleSegmentMap {
  const segments: Segment[] = [];
  const indexByKey = new Map<string, number>();
  const lineBuilders: {
    pageLines: number[];
    starts: number[];
    widths: number[];
    drawn: { start: number; end: number }[];
  }[] = [];

  for (let lineIndex = 0; lineIndex < layout.lines.length; lineIndex++) {
    const line = layout.lines[lineIndex];
    if (line === undefined) continue;
    // Track min/max display column and individual drawn run spans per segment on this visual line.
    const onLine = new Map<
      string,
      { start: number; end: number; spans: { start: number; end: number }[] }
    >();
    eachFullRun(line, (run, width) => {
      if (run.segment === undefined || run.column === undefined || run.text.length === 0) {
        return false;
      }
      const start = run.column;
      const end = start + width;
      const existing = onLine.get(run.segment);
      if (existing === undefined) {
        onLine.set(run.segment, { start, end, spans: [{ start, end }] });
        return false;
      }
      existing.start = Math.min(existing.start, start);
      existing.end = Math.max(existing.end, end);
      const last = existing.spans.at(-1);
      if (last?.end === start) last.end = end;
      else existing.spans.push({ start, end });
      return false;
    });
    for (const [key, span] of onLine) {
      let segIndex = indexByKey.get(key);
      if (segIndex === undefined) {
        const entry = byKey.get(key);
        if (entry === undefined) continue;
        segIndex = segments.length;
        segments.push(entry.segment);
        indexByKey.set(key, segIndex);
        lineBuilders.push({ pageLines: [], starts: [], widths: [], drawn: [] });
      }
      const builder = lineBuilders[segIndex];
      if (builder === undefined) continue;
      builder.pageLines.push(lineIndex);
      builder.starts.push(span.start);
      builder.widths.push(Math.max(1, span.end - span.start));
      for (const s of span.spans) builder.drawn.push(s);
    }
  }

  const entries: (VisibleSegmentEntry & {
    readonly drawn: readonly { start: number; end: number }[];
  })[] = lineBuilders.map((b, idx) => {
    const seg = segments[idx];
    const tabs = seg !== undefined && expandsTabs(seg);
    return {
      visual: {
        starts: b.starts,
        widths: b.widths,
        indexToColumn: (text, index) => segmentIndexToColumn(text, index, tabs),
        columnToIndex: (text, column, snap) => segmentColumnToIndex(text, column, snap, tabs),
      },
      pageLines: b.pageLines,
      drawn: b.drawn,
    };
  });

  const linesOf: LinesOf = (segIndex) => entries[segIndex]?.visual;

  return {
    segments,
    indexByKey,
    linesOf,
    pageLineOf(point) {
      const entry = entries[point.segment];
      if (entry === undefined) return undefined;
      const visualLine = lineOfPoint(segments, point, linesOf);
      return entry.pageLines[visualLine];
    },
    isDrawnColumn(segIndex, col) {
      const drawn = entries[segIndex]?.drawn;
      if (drawn === undefined) return false;
      for (const span of drawn) {
        if (col >= span.start && col < span.end) return true;
      }
      return false;
    },
  };
}
