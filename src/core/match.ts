import { foldName } from "./names.ts";

const PREFIX = 4;
const WORD_START = 3;
const SUBSTRING = 2;
/** Runs of letters at word starts score above 0 and at most 1, higher the fewer the runs. */
const WORD_RUNS = 1;
/** Above any one text's best, so a match in an earlier text outranks every match in a later one. */
const TEXT_STEP = PREFIX + 1;

const WORD_BREAK = /[\s\-_/.:]/;

const isWordStart = (text: string, at: number) => at === 0 || WORD_BREAK.test(text.charAt(at - 1));

/** Whether the term's letters stand in the text in order, however far apart. */
function inOrder(text: string, term: string): boolean {
  let at = -1;
  for (let index = 0; index < term.length; index += 1) {
    at = text.indexOf(term.charAt(index), at + 1);
    if (at === -1) return false;
  }
  return true;
}

/**
 * The fewest runs of letters that spell the term in order, each the start of a word, as `nt` in
 * "new ticket" or `depp` in "dependency picker": Infinity when the term has none.
 */
function fewestRuns(text: string, term: string): number {
  if (!inOrder(text, term)) return Infinity;
  const starts: number[] = [];
  for (let at = 0; at < text.length; at += 1) if (isWordStart(text, at)) starts.push(at);
  // runs[spelled * width + word]: the fewest runs for the rest of the term, from that word start on.
  const width = starts.length + 1;
  const runs = new Float64Array((term.length + 1) * width).fill(Infinity);
  for (let word = 0; word < width; word += 1) runs[term.length * width + word] = 0;
  for (let spelled = term.length - 1; spelled >= 0; spelled -= 1) {
    for (let word = starts.length - 1; word >= 0; word -= 1) {
      let best = runs[spelled * width + word + 1] ?? Infinity;
      const at = starts[word] ?? 0;
      let next = word + 1;
      for (
        let length = 1;
        spelled + length <= term.length &&
        text.charAt(at + length - 1) === term.charAt(spelled + length - 1);
        length += 1
      ) {
        while (next < starts.length && (starts[next] ?? 0) < at + length) next += 1;
        best = Math.min(best, 1 + (runs[(spelled + length) * width + next] ?? Infinity));
      }
      runs[spelled * width + word] = best;
    }
  }
  return runs[0] ?? Infinity;
}

/** How well a term matches a text, both folded: 0 when it does not. */
export function termScore(text: string, term: string): number {
  if (text.startsWith(term)) return PREFIX;
  let inside = false;
  for (let at = text.indexOf(term); at > 0; at = text.indexOf(term, at + 1)) {
    if (isWordStart(text, at)) return WORD_START;
    inside = true;
  }
  if (inside) return SUBSTRING;
  // One run would be a word start, so there are two at the least.
  const runs = fewestRuns(text, term);
  return runs === Infinity ? 0 : (2 * WORD_RUNS) / runs;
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
 * substring, then runs of letters at word starts. Ties, and every item for an empty query, keep the
 * given order.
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
