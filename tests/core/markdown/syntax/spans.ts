import { expect } from "bun:test";
import type { CodeFiletype } from "../../../../src/core/markdown/syntax/filetypes.ts";
import type { TokenSpan } from "../../../../src/core/markdown/syntax/scanner.ts";
import { tokenizeCode } from "../../../../src/core/markdown/syntax/tokenize.ts";
import { COLOUR_TOKENS, type ColourToken } from "../../../../src/core/themes/tokens.ts";

const SYNTAX_TOKENS = new Set<string>(COLOUR_TOKENS.filter((t) => t.startsWith("syntax")));

export function assertValidSpans(text: string, spans: readonly TokenSpan[]): void {
  let prevEnd = 0;
  let prevToken: ColourToken | undefined;
  for (const span of spans) {
    expect(span.start).toBeGreaterThanOrEqual(prevEnd);
    expect(span.end).toBeGreaterThan(span.start);
    expect(span.end).toBeLessThanOrEqual(text.length);
    expect(SYNTAX_TOKENS.has(span.token)).toBe(true);
    if (span.start === prevEnd && prevToken !== undefined) {
      expect(span.token).not.toBe(prevToken);
    }
    prevEnd = span.end;
    prevToken = span.token;
  }
}

/** Returns the token covering the first occurrence of `needle` in `text`, or undefined if plain. */
export function tokenOf(
  text: string,
  spans: readonly TokenSpan[],
  needle: string,
  fromIndex = 0,
): ColourToken | undefined {
  const at = text.indexOf(needle, fromIndex);
  if (at < 0) throw new Error(`"${needle}" not found in sample`);
  const span = spans.find((s) => s.start <= at && s.end >= at + needle.length);
  return span?.token;
}

/** Checks each piece of `code`, in order, each found after the one before; null is plain. */
export function expectTokens(
  filetype: CodeFiletype,
  code: string,
  pieces: readonly (readonly [string, ColourToken | null])[],
): void {
  const spans = tokenizeCode(filetype, code);
  assertValidSpans(code, spans);
  let from = 0;
  const found = pieces.map(([piece]) => {
    const at = code.indexOf(piece, from);
    if (at < 0) throw new Error(`"${piece}" not found after ${from}`);
    from = at + piece.length;
    const touching = spans.filter((s) => s.start < from && s.end > at);
    const whole = touching.find((s) => s.start <= at && s.end >= from);
    return [piece, whole?.token ?? (touching.length === 0 ? null : "mixed")];
  });
  expect(found).toEqual(pieces.map(([piece, token]) => [piece, token]));
}
