import { queryTerms } from "../../core/match.ts";
import { foldName } from "../../core/names.ts";

// The text filter a page shows over its list, as pure functions.

/** "12 of 40 tickets" while the filter hides some, else "40 tickets". */
export function filterCount(
  shown: number,
  total: number,
  noun: readonly [singular: string, plural: string],
): string {
  const word = total === 1 ? noun[0] : noun[1];
  return shown === total ? `${total} ${word}` : `${shown} of ${total} ${word}`;
}

/**
 * The items whose texts hold every word of the query, ignoring case, in the order given; the same
 * array when the query has no word.
 */
export function filterByWords<T>(
  items: readonly T[],
  query: string,
  texts: (item: T) => readonly string[],
): readonly T[] {
  const terms = queryTerms(query);
  if (terms.length === 0) return items;
  return items.filter((item) => {
    // One text per line: a term holds no white space, so it never matches across two of them.
    const text = foldName(texts(item).join("\n"));
    return terms.every((term) => text.includes(term));
  });
}

/**
 * `filterByWords()` kept for the last query of each list, so a page and its commands that ask with
 * the same list and query get the same array.
 */
export function keptFilter<T>(
  texts: (item: T) => readonly string[],
): (items: readonly T[], query: string) => readonly T[] {
  const kept = new WeakMap<readonly T[], { query: string; rows: readonly T[] }>();
  return (items, query) => {
    const last = kept.get(items);
    if (last !== undefined && last.query === query) return last.rows;
    const rows = filterByWords(items, query, texts);
    kept.set(items, { query, rows });
    return rows;
  };
}

/**
 * The query and the row that show the record `id` once a write selects it: the query stays while
 * it shows the record, else it is cleared so the record is in sight. A record the list lacks is
 * row 0.
 */
export function revealRow<T extends { readonly id: number }>(
  items: readonly T[],
  query: string,
  filter: (items: readonly T[], query: string) => readonly T[],
  id: number,
): { readonly query: string; readonly index: number } {
  const shown = filter(items, query).findIndex((each) => each.id === id);
  if (shown >= 0) return { query, index: shown };
  return {
    query: "",
    index: Math.max(
      0,
      items.findIndex((each) => each.id === id),
    ),
  };
}
