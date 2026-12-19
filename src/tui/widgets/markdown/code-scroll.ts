// Code blocks wider than their room: what shows of each line at a scroll offset, and the bar below.
// Pure: no OpenTUI or React.
import {
  cells,
  graphemesOf,
  type IndexedRun,
  type PageLine,
  padRuns,
  type Run,
  type RunStyle,
  type ScrollRegion,
  sliceViewportRuns,
} from "./runs.ts";

export const CODE: RunStyle = { fg: "text", bg: "surface" };
const TRACK: RunStyle = { fg: "border", bg: "surface" };
const THUMB: RunStyle = { fg: "mutedText", bg: "surface" };
const FOCUSED_THUMB: RunStyle = { fg: "focus", bg: "surface" };

/** Code narrower than this wraps: a bar this short would say nothing. */
export const MIN_SCROLL_INNER = 4;

const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;
/** Graphemes in one run of text that is not ASCII, as drawing a part of a run walks all of it. */
const MOST_GRAPHEMES = 64;

/** A code line's pieces as runs that know where they start, for `sliceViewportRuns()`. */
export function indexedRuns(
  pieces: readonly { readonly text: string; readonly style: RunStyle }[],
  segment: string,
): IndexedRun[] {
  const out: IndexedRun[] = [];
  let start = 0;
  const add = (text: string, style: RunStyle, width: number, ascii: boolean) => {
    out.push({ run: { text, style, segment, column: start }, start, width, ascii });
    start += width;
  };
  for (const { text, style } of pieces) {
    if (text.length === 0) continue;
    if (PRINTABLE_ASCII.test(text)) {
      add(text, style, text.length, true);
      continue;
    }
    let held = "";
    let width = 0;
    let count = 0;
    for (const grapheme of graphemesOf(text)) {
      held += grapheme.text;
      width += grapheme.cells;
      if (++count < MOST_GRAPHEMES) continue;
      add(held, style, width, false);
      held = "";
      width = 0;
      count = 0;
    }
    if (count > 0) add(held, style, width, false);
  }
  return out;
}

/** The furthest a region's block scrolls. */
export function maxScrollOf(region: ScrollRegion): number {
  return Math.max(0, region.contentWidth - region.inner);
}

/** Where the thumb stands on a track of `inner` cells: at an end only when the code is. */
export function thumbOf(
  offset: number,
  inner: number,
  contentWidth: number,
): { readonly at: number; readonly width: number } {
  const most = Math.max(1, contentWidth - inner);
  const widest = inner >= 2 ? inner - 1 : inner;
  const width = Math.max(1, Math.min(widest, Math.round((inner / contentWidth) * inner)));
  const last = inner - width;
  if (last <= 0 || offset <= 0) return { at: 0, width };
  if (offset >= most) return { at: last, width };
  if (last === 1) return { at: 0, width };
  return {
    at: Math.min(last - 1, Math.max(1, Math.round((offset / most) * last))),
    width,
  };
}

/** A region's cells at a scroll offset, `room` of them. */
export function regionRuns(region: ScrollRegion, offset: number, focused: boolean): Run[] {
  const { room, padding, inner, contentWidth } = region;
  const pad: Run[] = padding > 0 ? [{ text: " ".repeat(padding), style: CODE }] : [];
  if (region.kind === "code") {
    const shown = sliceViewportRuns(region.fullRuns ?? [], offset, inner, CODE);
    return [...pad, ...padRuns(shown, room - padding, CODE)];
  }
  const thumb = thumbOf(offset, inner, contentWidth);
  const after = inner - thumb.at - thumb.width;
  return [
    ...pad,
    ...(thumb.at > 0 ? [{ text: "─".repeat(thumb.at), style: TRACK }] : []),
    { text: "━".repeat(thumb.width), style: focused ? FOCUSED_THUMB : THUMB },
    ...(after > 0 ? [{ text: "─".repeat(after), style: TRACK }] : []),
    ...pad,
  ];
}

function regionAt(line: PageLine, column: number): ScrollRegion | undefined {
  return line.regions?.find((each) => column >= each.from && column < each.from + each.room);
}

/** The line's runs with each region drawn by `draw`; the line's own array when it has none. */
export function splicedRuns(
  line: PageLine,
  draw: (region: ScrollRegion) => readonly Run[],
): readonly Run[] {
  if (line.regions === undefined) return line.runs;
  const out: Run[] = [];
  let at = 0;
  let within: ScrollRegion | undefined;
  for (const run of line.runs) {
    const region = regionAt(line, at);
    if (region === undefined) out.push(run);
    else if (region !== within) out.push(...draw(region));
    within = region;
    at += cells(run.text);
  }
  return out;
}

/**
 * Visits the line's runs, a scrolled code line's whole text in place of the part `line.runs` holds.
 * `at` is the run's column on the line, or, given a region, its column in that region's code. Stops
 * when `visit` returns true.
 */
export function eachFullRun(
  line: PageLine,
  visit: (run: Run, width: number, at: number, region?: ScrollRegion) => boolean,
): void {
  let at = 0;
  let within: ScrollRegion | undefined;
  for (const run of line.runs) {
    const width = cells(run.text);
    const region = line.regions === undefined ? undefined : regionAt(line, at);
    if (region === undefined) {
      if (visit(run, width, at)) return;
    } else if (region !== within) {
      for (const full of region.fullRuns ?? []) {
        if (visit(full.run, full.width, full.start, region)) return;
      }
    }
    within = region;
    at += width;
  }
}

/** Blanks and the bars of quotes and callouts, which are no text of their own. */
const NO_TEXT = /^[\s│┃]*$/;

/** Whether the line shows a scrollbar and no text beside it, as a column next to it may have. */
export function isBarOnly(line: PageLine): boolean {
  if (line.regions === undefined || line.regions.some((region) => region.kind !== "bar")) {
    return false;
  }
  return splicedRuns(line, () => []).every((run) => NO_TEXT.test(run.text));
}
