import { foldName } from "./names.ts";

const PREFIX = 4;
const WORD_START = 3;
const SUBSTRING = 2;
/** A subsequence scores above 0 and at most 1, higher the closer its letters stand. */
const SUBSEQUENCE = 1;
/** Above any one text's best, so a match in an earlier text outranks every match in a later one. */
const TEXT_STEP = PREFIX + 1;

const WORD_BREAK = /[\s\-_/.:]/;

/** How well a term matches a text, both folded: 0 when it does not. */
export function termScore(text: string, term: string): number {
  if (text.startsWith(term)) return PREFIX;
  let inside = false;
  for (let at = text.indexOf(term); at > 0; at = text.indexOf(term, at + 1)) {
    if (WORD_BREAK.test(text.charAt(at - 1))) return WORD_START;
    inside = true;
  }
  if (inside) return SUBSTRING;
  let index = -1;
  let first = -1;
  for (const char of term) {
    index = text.indexOf(char, index + 1);
    if (index === -1) return 0;
    if (first === -1) first = index;
  }
  const spread = index - first + 1 - term.length;
  return SUBSEQUENCE / (1 + spread);
}

/** The query's terms: split at white space, ignoring case. */
export function queryTerms(query: string): string[] {
  return foldName(query).split(/\s+/).filter(Boolean);
}

/**
 * An item's score for the terms, or undefined when a term matches none of its texts. The texts come
 * best first, such as a title and then an id: a term counts where it matches best, and a match in
 * the text at a given place scores the same however many texts the item has.
 */
export function matchScore(terms: readonly string[], texts: readonly string[]): number | undefined {
  const folded = texts.map(foldName);
  let total = 0;
  for (const term of terms) {
    let best: number | undefined;
    folded.forEach((text, index) => {
      const score = termScore(text, term);
      if (score > 0) best = Math.max(best ?? -Infinity, score - index * TEXT_STEP);
    });
    if (best === undefined) return undefined;
    total += best;
  }
  return total;
}

/**
 * The items that every term of the query matches, best first: a prefix, then a word start, then a
 * substring, then letters in order. Ties, and every item for an empty query, keep the given order.
 */
export function rankMatches<T>(
  query: string,
  items: readonly T[],
  texts: (item: T) => readonly string[],
): T[] {
  const terms = queryTerms(query);
  if (terms.length === 0) return [...items];
  const scored: { item: T; score: number }[] = [];
  for (const item of items) {
    const score = matchScore(terms, texts(item));
    if (score !== undefined) scored.push({ item, score });
  }
  return scored.sort((a, b) => b.score - a.score).map(({ item }) => item);
}
