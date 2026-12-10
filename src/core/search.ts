import { bodyLines } from "./body-lines.ts";
import { foldName } from "./names.ts";

export const SEARCH_KINDS = ["ticket", "page", "ticket-comment", "page-comment"] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

/**
 * One row fed to a search. Only tickets and pages have a title that is searched; `meta` is carried
 * to the result untouched, for what the output names beside the item.
 */
export type SearchItem<M = undefined> =
  | { kind: "ticket" | "page"; id: number; title: string; body: string | null; meta: M }
  | { kind: "ticket-comment" | "page-comment"; id: number; body: string | null; meta: M };

export interface SearchOptions {
  /** Hits shown per item. */
  perItem: number;
  /** Hits shown in all. */
  limit: number;
  /** Hits skipped, in result order after the per-item cap. */
  offset: number;
  /** Whether each hit carries the paragraph around it. */
  paragraphs: boolean;
}

export const SEARCH_DEFAULTS: SearchOptions = {
  perItem: 3,
  limit: 20,
  offset: 0,
  paragraphs: false,
};

export const LINE_CUT = 200;
export const PARAGRAPH_CUT = 600;

export interface SearchParagraph {
  /** The paragraph's first and last body lines. */
  from: number;
  to: number;
  text: string;
}

export interface SearchHit {
  /** The body line, from 1; null for a hit in the title. */
  line: number | null;
  text: string;
  /** The markdown headings above the line in the same body, outermost first. */
  headings: string[];
  paragraph?: SearchParagraph;
}

export interface SearchMatch<M = undefined> {
  kind: SearchKind;
  id: number;
  title?: string;
  meta: M;
  /** Every hit in the item: the title and each body line holding a term. */
  hitCount: number;
  titleHit: boolean;
  headingHit: boolean;
  /** Whether the item holds every term of the query. */
  allTerms: boolean;
  /** The hits shown on this page. */
  hits: SearchHit[];
}

export interface SearchKindCount {
  items: number;
  hits: number;
  shownItems: number;
  shownHits: number;
}

export interface SearchResult<M = undefined> {
  terms: string[];
  /** Matching items per term, in the order of `terms`. */
  termItems: number[];
  items: number;
  hits: number;
  offset: number;
  shownHits: number;
  /** The offset that shows the next hits, or null when this page holds the last of them. */
  next: number | null;
  /** Hits past the per-item cap, which no offset reaches. */
  pastPerItem: number;
  /** The most hits one item holds. */
  mostHits: number;
  byKind: Record<SearchKind, SearchKindCount>;
  matches: SearchMatch<M>[];
}

export interface Search<M> {
  add(item: SearchItem<M>): void;
  result(): SearchResult<M>;
}

/** The query's words, folded as names are, each once. */
export function searchTerms(query: string): string[] {
  const terms: string[] = [];
  for (const word of query.split(/\s+/)) {
    if (word === "") continue;
    const term = foldName(word);
    if (!terms.includes(term)) terms.push(term);
  }
  return terms;
}

interface Kept<M> extends Omit<SearchMatch<M>, "hits"> {
  order: number;
  hits: SearchHit[];
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;

function headingText(raw: string | undefined): string {
  if (raw === undefined) return "";
  return raw.replace(/(?:^|[ \t]+)#+$/, "").trim();
}

/** The start of the first term in the line, in the line's own indexes. */
function firstMatch(line: string, terms: readonly string[]): number {
  const folded = foldName(line);
  let at = -1;
  for (const term of terms) {
    const index = folded.indexOf(term);
    if (index >= 0 && (at < 0 || index < at)) at = index;
  }
  if (at <= 0 || folded.length === line.length) return Math.max(at, 0);
  // Folding can change a character's length (İ becomes two), so walk the line to map the index back.
  let foldedLength = 0;
  let index = 0;
  for (const char of line) {
    if (foldedLength >= at) break;
    foldedLength += foldName(char).length;
    index += char.length;
  }
  return index;
}

const isLowSurrogate = (text: string, at: number) => {
  const code = text.charCodeAt(at);
  return code >= 0xdc00 && code <= 0xdfff;
};

/** The text cut to `max` characters around `at`, a third of them before it, marked where cut. */
export function cutAround(text: string, at: number, max: number): string {
  if (text.length <= max) return text;
  let start = Math.max(0, Math.min(text.length - max, at - Math.floor(max / 3)));
  let end = start + max;
  if (start > 0 && isLowSurrogate(text, start)) start += 1;
  if (end < text.length && isLowSurrogate(text, end)) end -= 1;
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}

function paragraphAround(
  lines: readonly string[],
  index: number,
  terms: readonly string[],
): SearchParagraph {
  let from = index;
  let to = index;
  while (from > 0 && (lines[from - 1] ?? "").trim() !== "") from -= 1;
  while (to < lines.length - 1 && (lines[to + 1] ?? "").trim() !== "") to += 1;
  const text = lines.slice(from, to + 1).join("\n");
  const before = from === index ? 0 : lines.slice(from, index).join("\n").length + 1;
  const at = before + firstMatch(lines[index] ?? "", terms);
  return { from: from + 1, to: to + 1, text: cutAround(text, at, PARAGRAPH_CUT) };
}

/**
 * A search fed one row at a time. It keeps a summary of each matching item and the hits it may
 * show, never a body, so memory holds the current row plus the matches.
 */
export function createSearch<M = undefined>(
  terms: readonly string[],
  options: Partial<SearchOptions> = {},
): Search<M> {
  const settings: SearchOptions = { ...SEARCH_DEFAULTS, ...options };
  const kept: Kept<M>[] = [];
  const termItems = terms.map(() => 0);

  function add(item: SearchItem<M>): void {
    const seen = new Set<number>();
    const holds = (text: string): boolean => {
      const folded = foldName(text);
      let found = false;
      terms.forEach((term, index) => {
        if (folded.includes(term)) {
          seen.add(index);
          found = true;
        }
      });
      return found;
    };

    const hits: SearchHit[] = [];
    let hitCount = 0;
    let titleHit = false;
    let headingHit = false;
    const keep = (hit: () => SearchHit) => {
      hitCount += 1;
      if (hits.length < settings.perItem) hits.push(hit());
    };

    const title = item.kind === "ticket" || item.kind === "page" ? item.title : undefined;
    if (title !== undefined && holds(title)) {
      titleHit = true;
      keep(() => ({
        line: null,
        text: cutAround(title, firstMatch(title, terms), LINE_CUT),
        headings: [],
      }));
    }

    const lines = bodyLines(item.body);
    const trail: { level: number; text: string }[] = [];
    let fence: { char: string; length: number } | undefined;
    lines.forEach((line, index) => {
      let heading: { level: number; text: string } | undefined;
      const fenceMatch = FENCE.exec(line);
      const fenceMark = fenceMatch?.[1];
      if (fence) {
        if (
          fenceMark &&
          fenceMark[0] === fence.char &&
          fenceMark.length >= fence.length &&
          line.trim() === fenceMark
        ) {
          fence = undefined;
        }
      } else if (
        fenceMark &&
        // A backtick in the rest of the line makes it inline code, not a fence.
        !(fenceMark[0] === "`" && line.slice(fenceMatch[0].length).includes("`"))
      ) {
        fence = { char: fenceMark.charAt(0), length: fenceMark.length };
      } else {
        const atx = ATX.exec(line);
        if (atx) heading = { level: atx[1]?.length ?? 1, text: headingText(atx[2]) };
      }
      if (heading) {
        const level = heading.level;
        while (trail.length > 0 && (trail[trail.length - 1]?.level ?? 0) >= level) trail.pop();
      }
      if (holds(line)) {
        if (heading) headingHit = true;
        keep(() => {
          const hit: SearchHit = {
            line: index + 1,
            text: cutAround(line, firstMatch(line, terms), LINE_CUT),
            headings: trail.map((entry) => entry.text),
          };
          if (settings.paragraphs) hit.paragraph = paragraphAround(lines, index, terms);
          return hit;
        });
      }
      if (heading) trail.push(heading);
    });

    if (hitCount === 0) return;
    for (const index of seen) termItems[index] = (termItems[index] ?? 0) + 1;
    kept.push({
      kind: item.kind,
      id: item.id,
      ...(title === undefined ? {} : { title }),
      meta: item.meta,
      hitCount,
      titleHit,
      headingHit,
      allTerms: seen.size === terms.length,
      hits,
      order: kept.length,
    });
  }

  function result(): SearchResult<M> {
    const ordered = [...kept].sort(
      (a, b) =>
        Number(b.allTerms) - Number(a.allTerms) ||
        Number(b.titleHit || b.headingHit) - Number(a.titleHit || a.headingHit) ||
        b.hitCount - a.hitCount ||
        a.order - b.order,
    );
    const byKind = Object.fromEntries(
      SEARCH_KINDS.map((kind) => [kind, { items: 0, hits: 0, shownItems: 0, shownHits: 0 }]),
    ) as Record<SearchKind, SearchKindCount>;
    const matches: SearchMatch<M>[] = [];
    let skip = settings.offset;
    let room = settings.limit;
    let capped = 0;
    let hits = 0;
    let mostHits = 0;
    for (const { order: _order, ...match } of ordered) {
      const count = byKind[match.kind];
      count.items += 1;
      count.hits += match.hitCount;
      hits += match.hitCount;
      capped += match.hits.length;
      mostHits = Math.max(mostHits, match.hitCount);
      const skipped = Math.min(skip, match.hits.length);
      skip -= skipped;
      const shown = match.hits.slice(skipped, skipped + room);
      room -= shown.length;
      if (shown.length === 0) continue;
      count.shownItems += 1;
      count.shownHits += shown.length;
      matches.push({ ...match, hits: shown });
    }
    const shownHits = settings.limit - room;
    const end = settings.offset + shownHits;
    return {
      terms: [...terms],
      termItems: [...termItems],
      items: ordered.length,
      hits,
      offset: settings.offset,
      shownHits,
      next: end < capped ? end : null,
      pastPerItem: hits - capped,
      mostHits,
      byKind,
      matches,
    };
  }

  return { add, result };
}
