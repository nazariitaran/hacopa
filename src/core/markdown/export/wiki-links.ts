import { isTicketId } from "../../entities/ticket.ts";
import { sanitize } from "../../sanitize.ts";
import { isAsciiPunct, parseDestination } from "../scan.ts";

const WIKI_WINDOW = 1024;
const TICKET_TARGET = /^#[0-9]+$/;
const EMAIL_AUTOLINK =
  /[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*>/y;

const isLetter = (c: number): boolean => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isTagChar = (c: number): boolean => isLetter(c) || (c >= 48 && c <= 57) || c === 45;
const isAttrChar = (c: number): boolean =>
  isLetter(c) || (c >= 48 && c <= 57) || c === 95 || c === 46 || c === 58 || c === 45;
const isUnquotedStop = (c: number): boolean =>
  c === 32 ||
  c === 9 ||
  c === 10 ||
  c === 13 ||
  c === 12 ||
  c === 34 ||
  c === 39 ||
  c === 61 ||
  c === 60 ||
  c === 62 ||
  c === 96;

/** Skips spaces, tabs, newlines, and optional blockquote `>` markers at line starts. */
function skipInlineWhite(s: string, i: number): number {
  let j = i;
  while (j < s.length) {
    const c = s.charCodeAt(j);
    if (c === 32 || c === 9) {
      j++;
    } else if (c === 10) {
      j++;
      for (;;) {
        let k = j;
        while (k - j < 3 && s.charCodeAt(k) === 32) k++;
        if (s.charCodeAt(k) === 62) {
          j = k + 1;
          if (s.charCodeAt(j) === 32 || s.charCodeAt(j) === 9) j++;
        } else {
          break;
        }
      }
    } else {
      break;
    }
  }
  return j;
}

export interface ParsedWikiLink {
  readonly end: number;
  readonly ticket: number | null;
  readonly page: string | null;
  readonly label: boolean;
  readonly shown: string;
}

/** Matches `inline.ts`'s `wikiLink()` rules at `i` (where `s[i..i+1] === "[["`). */
function wikiLinkAt(s: string, i: number, tableCell: boolean): ParsedWikiLink | null {
  const from = i + 2;
  const limit = Math.min(s.length, from + WIKI_WINDOW + 1);
  for (let j = from; j < limit; j++) {
    const c = s.charCodeAt(j);
    if (c === 10 || c === 91) return null;
    if (c === 93) {
      if (s.charCodeAt(j + 1) !== 93) return null;
      const rawBody = s.slice(from, j);
      const body = tableCell ? rawBody.replace(/\\\|/g, "|") : rawBody;
      const bar = body.indexOf("|");
      const target = sanitize(bar < 0 ? body : body.slice(0, bar)).trim();
      const shown = bar < 0 ? target : sanitize(body.slice(bar + 1)).trim();
      if (target.length === 0 || shown.length === 0) return null;
      const ticket = TICKET_TARGET.test(target) ? Number(target.slice(1)) : 0;
      return {
        end: j + 2,
        ticket: isTicketId(ticket) ? ticket : null,
        page: isTicketId(ticket) ? null : target,
        label: bar >= 0,
        shown,
      };
    }
  }
  return null;
}

/**
 * Linear-time scanner mirroring `inline.ts` (pre-indexed backtick runs, cached forward searches,
 * sticky email check, and cached unclosed quote terminators) so hostile inputs cannot go quadratic.
 */
class WikiScanner {
  private readonly s: string;
  private runs: Map<number, number[]> | null = null;
  private readonly runCursor = new Map<number, number>();
  private readonly found = new Map<string, { from: number; at: number }>();
  private readonly noQuote = new Set<number>();

  constructor(s: string) {
    this.s = s;
  }

  private cachedIndexOf(needle: string, from: number): number {
    const hit = this.found.get(needle);
    if (hit !== undefined && hit.from <= from && (hit.at === -1 || hit.at >= from)) return hit.at;
    const at = this.s.indexOf(needle, from);
    this.found.set(needle, { from, at });
    return at;
  }

  /** Start of the next run of exactly `n` backticks at or after `from`, or -1. Linear overall. */
  private closingTicks(n: number, from: number): number {
    const s = this.s;
    if (this.runs === null) {
      this.runs = new Map();
      for (let k = s.indexOf("`"); k >= 0; ) {
        let e = k;
        while (s.charCodeAt(e) === 96) e++;
        const len = e - k;
        const list = this.runs.get(len);
        if (list !== undefined) list.push(k);
        else this.runs.set(len, [k]);
        k = s.indexOf("`", e);
      }
    }
    const list = this.runs.get(n);
    if (list === undefined) return -1;
    let idx = this.runCursor.get(n) ?? 0;
    while (idx < list.length && (list[idx] ?? 0) < from) idx++;
    this.runCursor.set(n, idx);
    return idx < list.length ? (list[idx] ?? -1) : -1;
  }

  /** End index (exclusive) of a CommonMark code span starting at `i`, or -1 if unclosed. */
  codeSpanEnd(i: number): number {
    const s = this.s;
    let openEnd = i;
    while (s.charCodeAt(openEnd) === 96) openEnd++;
    const ticks = openEnd - i;
    const close = this.closingTicks(ticks, openEnd);
    return close < 0 ? -1 : close + ticks;
  }

  /** End index (exclusive) of an inline `<...>` autolink or HTML construct at `i`, or -1. */
  angleEnd(i: number): number {
    const s = this.s;
    const c1 = s.charCodeAt(i + 1);
    if (isLetter(c1)) {
      // URI autolink
      let j = i + 2;
      while (j - i - 1 < 33) {
        const c = s.charCodeAt(j);
        if (isLetter(c) || (c >= 48 && c <= 57) || c === 43 || c === 46 || c === 45) j++;
        else break;
      }
      const schemeLen = j - i - 1;
      if (s.charCodeAt(j) === 58 && schemeLen >= 2 && schemeLen <= 32) {
        let k = j + 1;
        for (; k < s.length; k++) {
          const c = s.charCodeAt(k);
          if (c === 62 || c <= 32 || c === 60 || c === 127) break;
        }
        if (s.charCodeAt(k) === 62) return k + 1;
      }
    }
    EMAIL_AUTOLINK.lastIndex = i + 1;
    const email = EMAIL_AUTOLINK.exec(s);
    if (email !== null) return i + 1 + email[0].length;
    return this.htmlEnd(i);
  }

  /** Mirrors `inline.ts`'s `htmlEnd(i)` with blockquote-aware whitespace skipping. */
  private htmlEnd(i: number): number {
    const s = this.s;
    const c = s.charCodeAt(i + 1);
    if (isLetter(c)) {
      let j = i + 2;
      while (isTagChar(s.charCodeAt(j))) j++;
      for (;;) {
        const w = skipInlineWhite(s, j);
        const d = s.charCodeAt(w);
        if (d === 62) return w + 1;
        if (d === 47) return s.charCodeAt(w + 1) === 62 ? w + 2 : -1;
        if (w === j || !(isLetter(d) || d === 95 || d === 58)) return -1;
        j = w + 1;
        while (isAttrChar(s.charCodeAt(j))) j++;
        const eq = skipInlineWhite(s, j);
        if (s.charCodeAt(eq) !== 61) continue;
        const v = skipInlineWhite(s, eq + 1);
        const q = s.charCodeAt(v);
        if (q === 34 || q === 39) {
          const close = this.cachedIndexOf(q === 34 ? '"' : "'", v + 1);
          if (close < 0) return -1;
          j = close + 1;
        } else {
          let k = v;
          while (k < s.length && !isUnquotedStop(s.charCodeAt(k))) k++;
          if (k === v) return -1;
          j = k;
        }
      }
    }
    if (c === 47) {
      if (!isLetter(s.charCodeAt(i + 2))) return -1;
      let j = i + 3;
      while (isTagChar(s.charCodeAt(j))) j++;
      j = skipInlineWhite(s, j);
      return s.charCodeAt(j) === 62 ? j + 1 : -1;
    }
    if (c === 33) {
      if (s.startsWith("<!--", i)) {
        if (s.startsWith("<!-->", i)) return i + 5;
        if (s.startsWith("<!--->", i)) return i + 6;
        const k = this.cachedIndexOf("-->", i + 4);
        return k < 0 ? -1 : k + 3;
      }
      if (s.startsWith("<![CDATA[", i)) {
        const k = this.cachedIndexOf("]]>", i + 9);
        return k < 0 ? -1 : k + 3;
      }
      if (isLetter(s.charCodeAt(i + 2))) {
        const k = this.cachedIndexOf(">", i + 2);
        return k < 0 ? -1 : k + 1;
      }
      return -1;
    }
    if (c === 63) {
      const k = this.cachedIndexOf("?>", i + 2);
      return k < 0 ? -1 : k + 2;
    }
    return -1;
  }

  /** End index (exclusive) of a link title `"..."`, `'...'` or `(...)` at `i`, or -1. Linear. */
  private titleEnd(i: number): number {
    const s = this.s;
    const open = s.charCodeAt(i);
    if (open !== 34 && open !== 39 && open !== 40) return -1;
    const close = open === 40 ? 41 : open;
    if (this.noQuote.has(close)) return -1;
    for (let j = i + 1; j < s.length; j++) {
      const c = s.charCodeAt(j);
      if (c === 92 && isAsciiPunct(s.charCodeAt(j + 1))) j++;
      else if (c === close) return j + 1;
      else if (open === 40 && c === 40) return -1;
    }
    this.noQuote.add(close);
    return -1;
  }

  /** End index (exclusive) of a `](dest "title")` link tail starting at `i` (`]`), or -1. */
  linkTailEnd(i: number): number {
    const s = this.s;
    if (s.charCodeAt(i + 1) !== 40) return -1;
    let j = skipInlineWhite(s, i + 2);
    if (s.charCodeAt(j) === 41) return j + 1;
    const dest = parseDestination(s, j);
    if (dest === null) return -1;
    j = dest.end;
    const wsStart = j;
    j = skipInlineWhite(s, j);
    if (s.charCodeAt(j) === 41) return j + 1;
    if (j > wsStart) {
      const titleEnd = this.titleEnd(j);
      if (titleEnd > 0) {
        const k = skipInlineWhite(s, titleEnd);
        if (s.charCodeAt(k) === 41) return k + 1;
      }
    }
    return -1;
  }
}

type WikiVisitor = (link: ParsedWikiLink) => string;

/**
 * Walks `s` skipping backslash escapes, code spans, `<...>` autolinks/HTML, and standard link
 * destinations, invoking `onWiki` for every real `[[...]]` wiki link.
 */
export function rewriteWikiLinks(s: string, onWiki: WikiVisitor, tableCell = false): string {
  if (!s.includes("[[")) return s;
  const scanner = new WikiScanner(s);
  let out = "";
  let from = 0;
  const brackets: { readonly image: boolean; active: boolean }[] = [];
  for (let i = 0; i < s.length; ) {
    const c = s.charCodeAt(i);
    if (c === 92 && isAsciiPunct(s.charCodeAt(i + 1))) {
      i += 2;
      continue;
    }
    if (c === 96) {
      const end = scanner.codeSpanEnd(i);
      if (end > 0) {
        i = end;
        continue;
      }
      while (s.charCodeAt(i) === 96) i++;
      continue;
    }
    if (c === 60) {
      const end = scanner.angleEnd(i);
      if (end > 0) {
        i = end;
        continue;
      }
      i++;
      continue;
    }
    if (c === 33 && s.charCodeAt(i + 1) === 91) {
      brackets.push({ image: true, active: true });
      i += 2;
      continue;
    }
    if (c === 91) {
      if (s.charCodeAt(i + 1) === 91) {
        const wiki = wikiLinkAt(s, i, tableCell);
        if (wiki !== null) {
          out += s.slice(from, i) + onWiki(wiki);
          i = wiki.end;
          from = i;
          // A link may not contain a link, so open `[` link brackets become inactive while `![` stays active.
          for (const entry of brackets) {
            if (!entry.image) entry.active = false;
          }
          continue;
        }
      }
      brackets.push({ image: false, active: true });
      i++;
      continue;
    }
    if (c === 93 && brackets.length > 0) {
      const top = brackets.pop();
      if (top?.active) {
        const tail = scanner.linkTailEnd(i);
        if (tail > 0) {
          i = tail;
          continue;
        }
      }
      i++;
      continue;
    }
    i++;
  }
  return from === 0 ? s : out + s.slice(from);
}

/**
 * Splits a raw GFM table row on unescaped `|` delimiters (matching `blocks.ts`'s `splitRow`),
 * rewrites wiki links independently within each cell, and reassembles the exact row delimiters.
 */
export function rewriteTableRow(line: string, onWiki: WikiVisitor): string {
  if (!line.includes("[[")) return line;
  let out = "";
  let cellStart = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line.charCodeAt(i);
    if (c === 92) {
      i++;
    } else if (c === 124) {
      out += rewriteWikiLinks(line.slice(cellStart, i), onWiki, true);
      out += "|";
      cellStart = i + 1;
    }
  }
  out += rewriteWikiLinks(line.slice(cellStart), onWiki, true);
  return out;
}
