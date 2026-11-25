import { describe, expect, test } from "bun:test";
import { createAnchors, type SelectionPoint } from "../../../src/core/markdown/anchors.ts";
import {
  caretRange,
  clampPoint,
  firstPoint,
  type LinesOf,
  lastPoint,
  lineOfPoint,
  moveLeft,
  moveRight,
  moveToLineEdge,
  moveVertical,
  nextWord,
  previousWord,
  selectionSpan,
  spanRanges,
  wordSpan,
} from "../../../src/core/markdown/caret.ts";
import { parsePage, segmentsOf } from "../../../src/core/markdown/segments.ts";

const at = (segment: number, index: number): SelectionPoint => ({ segment, index });

// 0 "Title", 1 the wrapped paragraph, 2 "short", 3 a line with wide characters, 4 an emoji line
const segments = segmentsOf(
  parsePage(
    [
      "# Title",
      "",
      "alpha beta gamma delta epsilon",
      "",
      "short",
      "",
      "日本語 x",
      "",
      "a👍🏽b e\u0301!",
      "",
    ].join("\n"),
  ),
);

// The paragraph wrapped at 12 columns: "alpha beta " / "gamma delta " / "epsilon"
const wrapped: LinesOf = (segment) =>
  segment === 1 ? { starts: [0, 11, 23], widths: [10, 11, 7] } : undefined;

describe("page structure used below", () => {
  test("segments", () => {
    expect(segments.map((segment) => segment.text)).toEqual([
      "Title",
      "alpha beta gamma delta epsilon",
      "short",
      "日本語 x",
      "a👍🏽b e\u0301!",
    ]);
  });
});

describe("by grapheme", () => {
  test("a wide character is one step", () => {
    expect(moveRight(segments, at(3, 0))).toEqual(at(3, 1));
    expect(moveRight(segments, at(3, 2))).toEqual(at(3, 3));
    expect(moveLeft(segments, at(3, 3))).toEqual(at(3, 2));
  });

  test("an emoji with a skin tone and a combining accent are one step each", () => {
    const text = segments[4]?.text ?? "";
    expect(text.indexOf("b")).toBe(5);
    expect(moveRight(segments, at(4, 1))).toEqual(at(4, 5));
    expect(moveLeft(segments, at(4, 5))).toEqual(at(4, 1));
    const accent = text.indexOf("e");
    expect(moveRight(segments, at(4, accent))).toEqual(at(4, text.length - 1));
    expect(moveLeft(segments, at(4, text.length - 1))).toEqual(at(4, accent));
  });

  test("crosses into the next and the previous segment at the edges", () => {
    expect(moveRight(segments, at(0, 4))).toEqual(at(1, 0));
    expect(moveLeft(segments, at(1, 0))).toEqual(at(0, 4));
    expect(moveLeft(segments, at(2, 0))).toEqual(at(1, (segments[1]?.text.length ?? 0) - 1));
  });

  test("stays at the start and the end of the page", () => {
    expect(moveLeft(segments, at(0, 0))).toEqual(at(0, 0));
    const end = lastPoint(segments);
    expect(end).toEqual(at(4, (segments[4]?.text.length ?? 0) - 1));
    if (end) expect(moveRight(segments, end)).toEqual(end);
    expect(firstPoint(segments)).toEqual(at(0, 0));
    expect(firstPoint([])).toBeUndefined();
    expect(lastPoint([])).toBeUndefined();
  });

  test("clampPoint snaps into a grapheme and onto the page", () => {
    expect(clampPoint(segments, at(4, 3))).toEqual(at(4, 1));
    expect(clampPoint(segments, at(99, 99))).toEqual(lastPoint(segments));
    expect(clampPoint(segments, at(-1, -5))).toEqual(at(0, 0));
    expect(clampPoint([], at(0, 0))).toBeUndefined();
  });
});

describe("by word", () => {
  test("next word starts inside a segment, then in the next one", () => {
    expect(nextWord(segments, at(1, 0))).toEqual(at(1, 6));
    expect(nextWord(segments, at(1, 8))).toEqual(at(1, 11));
    expect(nextWord(segments, at(1, 23))).toEqual(at(2, 0));
  });

  test("previous word goes to the start of the current word first", () => {
    expect(previousWord(segments, at(1, 8))).toEqual(at(1, 6));
    expect(previousWord(segments, at(1, 6))).toEqual(at(1, 0));
    expect(previousWord(segments, at(2, 0))).toEqual(at(1, 23));
  });

  test("clamps at the ends of the page", () => {
    expect(previousWord(segments, at(0, 0))).toEqual(at(0, 0));
    const end = lastPoint(segments);
    if (end) expect(nextWord(segments, end)).toEqual(end);
    expect(nextWord(segments, at(4, 1))).toEqual(at(4, (segments[4]?.text ?? "").indexOf("b")));
  });

  test("wide text is split into words by the platform", () => {
    expect(nextWord(segments, at(3, 0)).index).toBeGreaterThan(0);
    expect(nextWord(segments, at(3, 0)).segment).toBe(3);
  });

  test("the word under the caret, or the grapheme on anything else", () => {
    expect(wordSpan(segments, at(1, 8))).toEqual({ from: at(1, 6), to: at(1, 10) });
    expect(wordSpan(segments, at(1, 6))).toEqual({ from: at(1, 6), to: at(1, 10) });
    expect(wordSpan(segments, at(1, 10))).toEqual({ from: at(1, 10), to: at(1, 11) });
    expect(wordSpan(segments, at(4, 1))).toEqual({ from: at(4, 1), to: at(4, 5) });
    expect(wordSpan(segments, at(99, 0))).toBeUndefined();
  });
});

describe("by visual line", () => {
  test("moves between the lines of a wrapped segment, keeping the column", () => {
    const down = moveVertical(segments, at(1, 8), 1, wrapped);
    // column 8 of the first line is column 8 of the second: 11 + 8
    expect(down.point).toEqual(at(1, 19));
    expect(lineOfPoint(segments, down.point, wrapped)).toBe(1);
    expect(moveVertical(segments, down.point, -1, wrapped, down.goal).point).toEqual(at(1, 8));
  });

  test("a shorter line takes its last cell, and the goal column comes back on a longer one", () => {
    const first = moveVertical(segments, at(1, 8), 1, wrapped);
    const second = moveVertical(segments, first.point, 1, wrapped, first.goal);
    // the last line is 7 wide: its last grapheme is column 6
    expect(second.point).toEqual(at(1, 23 + 6));
    const back = moveVertical(segments, second.point, -1, wrapped, second.goal);
    expect(back.point).toEqual(at(1, 19));
    // without the goal the short line's column would stick
    expect(moveVertical(segments, second.point, -1, wrapped).point).toEqual(at(1, 11 + 6));
  });

  test("enters the next segment on its first line and the previous one on its last", () => {
    const down = moveVertical(segments, at(1, 23 + 2), 1, wrapped);
    expect(down.point).toEqual(at(2, 2));
    const up = moveVertical(segments, at(2, 3), -1, wrapped);
    expect(up.point).toEqual(at(1, 23 + 3));
    expect(moveVertical(segments, at(1, 3), -1, wrapped).point).toEqual(at(0, 3));
  });

  test("counts display columns, not string indices", () => {
    // column 2 of "short" is on the second of the wide characters' cells
    expect(moveVertical(segments, at(2, 2), 1, wrapped).point).toEqual(at(3, 1));
    expect(moveVertical(segments, at(2, 3), 1, wrapped).point).toEqual(at(3, 1));
    expect(moveVertical(segments, at(2, 4), 1, wrapped).point).toEqual(at(3, 2));
    // and back: wide cells 0-5 are the three characters, so column 4 is the third
    expect(moveVertical(segments, at(3, 2), -1, wrapped).point).toEqual(at(2, 4));
  });

  test("stays put above the first line and below the last", () => {
    expect(moveVertical(segments, at(0, 2), -1, wrapped).point).toEqual(at(0, 2));
    const end = lastPoint(segments);
    if (end) expect(moveVertical(segments, end, 1, wrapped).point).toEqual(end);
  });

  test("a segment that is not laid out counts as one line", () => {
    expect(moveVertical(segments, at(2, 1), 1, () => undefined).point).toEqual(at(3, 0));
    expect(lineOfPoint(segments, at(1, 25), () => undefined)).toBe(0);
  });

  test("home and end go to the edges of the visual line", () => {
    expect(moveToLineEdge(segments, at(1, 14), "start", wrapped)).toEqual(at(1, 11));
    expect(moveToLineEdge(segments, at(1, 14), "end", wrapped)).toEqual(at(1, 21));
    expect(moveToLineEdge(segments, at(1, 25), "end", wrapped)).toEqual(at(1, 29));
    expect(moveToLineEdge(segments, at(1, 3), "start", wrapped)).toEqual(at(1, 0));
    expect(moveToLineEdge(segments, at(3, 0), "end", wrapped)).toEqual(at(3, 4));
  });

  test("hard breaks align with OpenTUI lineInfo columns for lineOfPoint, moveVertical, and moveToLineEdge", () => {
    const broken = segmentsOf(parsePage("abcd  \nefgh"));
    // OpenTUI lineInfo counts "\n" as column 4, so the second line starts at column 5.
    const hardLines: LinesOf = () => ({ starts: [0, 5], widths: [4, 4] });
    expect(lineOfPoint(broken, at(0, 2), hardLines)).toBe(0);
    expect(lineOfPoint(broken, at(0, 5), hardLines)).toBe(1);
    expect(moveVertical(broken, at(0, 2), 1, hardLines).point).toEqual(at(0, 7));
    expect(moveVertical(broken, at(0, 7), -1, hardLines).point).toEqual(at(0, 2));
    expect(moveToLineEdge(broken, at(0, 7), "start", hardLines)).toEqual(at(0, 5));
    expect(moveToLineEdge(broken, at(0, 5), "end", hardLines)).toEqual(at(0, 8));
  });
});

describe("selections", () => {
  test("both ends are included, whichever comes first", () => {
    expect(selectionSpan(segments, at(1, 6), at(1, 8))).toEqual({ from: at(1, 6), to: at(1, 9) });
    expect(selectionSpan(segments, at(1, 8), at(1, 6))).toEqual({ from: at(1, 6), to: at(1, 9) });
    expect(selectionSpan(segments, at(4, 5), at(4, 1))).toEqual({ from: at(4, 1), to: at(4, 6) });
  });

  test("spans split into one range per segment", () => {
    const span = selectionSpan(segments, at(1, 24), at(3, 1));
    expect(span).toBeDefined();
    if (!span) return;
    expect(spanRanges(segments, span)).toEqual([
      { segment: 1, start: 24, end: 30 },
      { segment: 2, start: 0, end: 5 },
      { segment: 3, start: 0, end: 2 },
    ]);
    expect(createAnchors(segments, span.from, span.to).map((anchor) => anchor.quote)).toEqual([
      "psilon",
      "short",
      "日本",
    ]);
  });

  test("the caret's range is its grapheme", () => {
    expect(caretRange(segments, at(4, 1))).toEqual({ segment: 4, start: 1, end: 5 });
    expect(caretRange(segments, at(9, 0))).toBeUndefined();
  });

  test("selectionSpan returns undefined when either endpoint is out of range", () => {
    expect(selectionSpan(segments, at(0, 0), at(99, 0))).toBeUndefined();
    expect(selectionSpan(segments, at(99, 0), at(0, 0))).toBeUndefined();
  });

  test("out-of-range points are clamped in spanRanges and nextWord", () => {
    expect(spanRanges(segments, { from: at(-1_000_000, 0), to: at(1_000_000, 2) }).length).toBe(
      segments.length,
    );
    expect(nextWord(segments, at(-1_000_000, 0))).toEqual(at(0, 0));
  });
});
