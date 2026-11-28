import { describe, expect, test } from "bun:test";
import type { PageThreadAnchor } from "../../../src/core/comment.ts";
import {
  createAnchor,
  reanchorAhead,
  reanchorThreads,
  resolveAnchor,
  resolveThreads,
} from "../../../src/core/markdown/anchors.ts";
import { parsePage, type Segment, segmentsOf } from "../../../src/core/markdown/segments.ts";
import { referenceReanchorThreads, referenceResolveAnchor } from "./anchors-reference.ts";
import { pick, random } from "./gen.ts";

// Few words, often repeated, so quotes have many occurrences and scores often tie.
const WORDS = ["the", "the", "a", "cat", "sat", "on", "mat", "aa", "aaa", "é", "😀", "日本", "x"];
const LEADS = ["", "", "", "- ", "1. ", "# ", "> ", "- [ ] "];

function line(next: () => number): string {
  if (next() < 0.08) return `| ${pick(next, WORDS)} | ${pick(next, WORDS)} |\n|---|---|`;
  if (next() < 0.05) return "```\nthe cat\nthe mat\n```";
  const words = Array.from({ length: 1 + Math.floor(next() * 12) }, () => pick(next, WORDS));
  return `${pick(next, LEADS)}${words.join(" ")}`;
}

function page(next: () => number): string[] {
  return Array.from({ length: 1 + Math.floor(next() * 14) }, () => line(next));
}

function edit(next: () => number, lines: readonly string[]): string[] {
  const out = [...lines];
  const edits = 1 + Math.floor(next() * 4);
  for (let e = 0; e < edits; e++) {
    const at = Math.floor(next() * (out.length + 1));
    const kind = next();
    if (kind < 0.25) out.splice(at, 0, line(next));
    else if (kind < 0.45) out.splice(at, 1);
    else if (kind < 0.6 && out.length > 1) {
      const [moved] = out.splice(at, 1);
      if (moved !== undefined) out.splice(Math.floor(next() * out.length), 0, moved);
    } else if (kind < 0.85) {
      const target = out[at];
      if (target !== undefined) {
        const words = target.split(" ");
        words[Math.floor(next() * words.length)] = pick(next, WORDS);
        out[at] = words.join(" ");
      }
    } else out.splice(at, 0, ...out.slice(0, Math.floor(next() * 3)));
  }
  return out;
}

function anchorsOn(next: () => number, segments: readonly Segment[]): PageThreadAnchor[] {
  const anchors: PageThreadAnchor[] = [];
  const count = Math.floor(next() * 6);
  for (let i = 0; i < count && segments.length > 0; i++) {
    const segment = Math.floor(next() * segments.length);
    const text = segments[segment]?.text ?? "";
    const start = Math.floor(next() * text.length);
    const end = start + 1 + Math.floor(next() * Math.min(8, text.length - start));
    const anchor = createAnchor(segments, segment, start, end);
    if (anchor !== undefined) anchors.push(anchor);
  }
  return anchors;
}

/** Hints and context that no real anchor has: lost keys, odd offsets, bare quotes, NULs. */
function oddAnchor(next: () => number, segments: readonly Segment[]): PageThreadAnchor {
  const quote = pick(next, ["the", "a", "aa", "cat sat", "😀", "\u0000the", "zz", "the "]);
  const key = next() < 0.5 ? (segments[Math.floor(next() * segments.length)]?.key ?? "") : "0:99:0";
  const start = pick(next, [0, 1, 3, 7, 40, -1, 2.5]);
  return {
    segmentKey: key,
    start,
    end: start + quote.length,
    quote,
    prefix: next() < 0.5 ? "" : pick(next, ["the ", "cat ", "on the "]),
    suffix: next() < 0.5 ? "" : pick(next, [" cat", " the", " mat on"]),
    detached: next() < 0.3,
  };
}

const segmentsOfLines = (lines: readonly string[]) => segmentsOf(parsePage(lines.join("\n\n")));

describe("re-anchoring agrees with the per-anchor reference", () => {
  test("over random pages, edits and anchors", () => {
    const next = random(111);
    let anchorsChecked = 0;
    for (let round = 0; round < 600; round++) {
      const before = page(next);
      const beforeSegments = segmentsOfLines(before);
      const after = segmentsOfLines(edit(next, before));
      const threads = Array.from({ length: 1 + Math.floor(next() * 5) }, (_, id) => ({
        id: id + 1,
        resolved: false,
        anchors:
          next() < 0.2
            ? [oddAnchor(next, after), ...anchorsOn(next, beforeSegments)]
            : anchorsOn(next, beforeSegments),
      }));

      for (const thread of threads) {
        for (const anchor of thread.anchors) {
          expect(resolveAnchor(after, anchor)).toEqual(referenceResolveAnchor(after, anchor));
          anchorsChecked++;
        }
      }

      const expected = referenceReanchorThreads(after, threads);
      const actual = reanchorThreads(after, threads);
      expect(actual).toEqual(expected);
      expect(actual.threads === threads).toBe(expected.threads === threads);
      for (let i = 0; i < threads.length; i++) {
        expect(actual.threads[i] === threads[i]).toBe(expected.threads[i] === threads[i]);
      }

      // Read again under the lock: the same threads as new objects, or ones changed since.
      const ahead = reanchorAhead(after, threads);
      const reread = threads.map((t) => ({ ...t, anchors: t.anchors.map((a) => ({ ...a })) }));
      const changedSince =
        next() < 0.5
          ? reread.slice(1)
          : reread.map((t, i) => (i === 0 ? { ...t, anchors: anchorsOn(next, after) } : t));
      for (const current of [reread, changedSince]) {
        const want = referenceReanchorThreads(after, current);
        const got = ahead(current);
        expect(got).toEqual(want);
        for (let i = 0; i < current.length; i++) {
          expect(got.threads[i] === current[i]).toBe(want.threads[i] === current[i]);
        }
      }

      expect(resolveThreads(after, threads).map((r) => r.ranges)).toEqual(
        threads.map((thread) =>
          thread.anchors.flatMap((anchor, index) => {
            const found = referenceResolveAnchor(after, anchor);
            return found === undefined ? [] : [{ anchor: index, ...found }];
          }),
        ),
      );
    }
    expect(anchorsChecked).toBeGreaterThan(3000);
  });
});
