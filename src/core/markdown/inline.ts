/**
 * Inline structure: CommonMark 0.31.2 (delimiter runs, brackets, code spans, autolinks, raw HTML,
 * entities, escapes, breaks), GFM strikethrough and bare-URL autolinks, and wiki links. Written
 * from the spec text. Output is a node tree.
 */

import { isTicketId } from "../entities/ticket.ts";
import { sanitize } from "../sanitize.ts";
import type { RefDef } from "./blocks.ts";
import {
  entityAt,
  isAsciiPunct,
  isSpaceOrTab,
  normalizeLabel,
  parseDestination,
  parseTitle,
} from "./scan.ts";

export type NodeType =
  | "root"
  | "text"
  | "softbreak"
  | "hardbreak"
  | "code"
  | "html"
  | "em"
  | "strong"
  | "del"
  | "link"
  | "image";

export class Node {
  type: NodeType;
  text: string;
  href = "";
  title = "";
  /** a GFM bare URL or address, not written as a link */
  auto = false;
  /** a wiki link to a page: its path */
  page: string | null = null;
  /** a wiki link to a ticket: its id */
  ticket: number | null = null;
  /** a wiki link with text of its own, after a `|` */
  label = false;
  /** a text node holding delimiter or bracket characters: never merged into */
  delim = false;
  parent: Node | null = null;
  prev: Node | null = null;
  next: Node | null = null;
  first: Node | null = null;
  last: Node | null = null;
  constructor(type: NodeType, text = "") {
    this.type = type;
    this.text = text;
  }
}

function append(parent: Node, child: Node): void {
  child.parent = parent;
  child.prev = parent.last;
  child.next = null;
  if (parent.last) parent.last.next = child;
  else parent.first = child;
  parent.last = child;
}

function unlink(n: Node): void {
  const p = n.parent;
  if (p === null) return;
  if (n.prev) n.prev.next = n.next;
  else p.first = n.next;
  if (n.next) n.next.prev = n.prev;
  else p.last = n.prev;
  n.parent = null;
  n.prev = null;
  n.next = null;
}

function insertAfter(ref: Node, n: Node): void {
  const p = ref.parent;
  if (p === null) return;
  n.parent = p;
  n.prev = ref;
  n.next = ref.next;
  if (ref.next) ref.next.prev = n;
  else p.last = n;
  ref.next = n;
}

interface Delim {
  ch: number;
  count: number;
  orig: number;
  node: Node;
  canOpen: boolean;
  canClose: boolean;
  prev: Delim | null;
  next: Delim | null;
}

interface Bracket {
  node: Node;
  image: boolean;
  /** index of the first character of the bracket text */
  start: number;
  prevDelim: Delim | null;
}

export interface InlineOptions {
  gfm?: boolean;
  wikiLinks?: boolean;
}

const UNICODE_WS = /[\t\n\f\r\p{Zs}]/u;
const UNICODE_PUNCT = /[\p{P}\p{S}]/u;
const isWhite = (cp: number): boolean =>
  cp < 128
    ? cp === 32 || cp === 9 || cp === 10 || cp === 12 || cp === 13
    : UNICODE_WS.test(String.fromCodePoint(cp));
const isPunct = (cp: number): boolean =>
  cp < 128 ? isAsciiPunct(cp) : UNICODE_PUNCT.test(String.fromCodePoint(cp));

const EMAIL =
  /[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*>/y;

/** Characters between `[[` and `]]` at most, which keeps the scan for a wiki link's end linear. */
const WIKI_WINDOW = 1024;
const TICKET_TARGET = /^#[0-9]+$/;

export class InlineParser {
  private s = "";
  private pos = 0;
  private root = new Node("root");
  private delims: Delim | null = null;
  private brackets: Bracket[] = [];
  /** link openers below this index are inactive (a link may not contain a link) */
  private floor = 0;
  private special = new Uint8Array(128);
  private readonly gfm: boolean;
  private readonly wiki: boolean;
  /** backtick runs by length, built on the first code span of a string */
  private runs: Map<number, number[]> | null = null;
  private cursor = new Map<number, number>();
  /** last indexOf per HTML terminator */
  private found = new Map<string, { from: number; at: number }>();

  constructor(
    private readonly refs: Map<string, RefDef>,
    options: InlineOptions = {},
  ) {
    this.gfm = options.gfm !== false;
    this.wiki = options.wikiLinks === true;
    for (const c of "\n\\`*_[]!<&") this.special[c.charCodeAt(0)] = 1;
    if (this.gfm) this.special[126] = 1;
  }

  parse(s: string): Node {
    this.s = s;
    this.pos = 0;
    this.root = new Node("root");
    this.delims = null;
    this.brackets.length = 0;
    this.floor = 0;
    this.runs = null;
    this.cursor.clear();
    this.found.clear();
    const special = this.special;
    const len = s.length;
    while (this.pos < len) {
      const c = s.charCodeAt(this.pos);
      if (c >= 128 || special[c] === 0) {
        let j = this.pos + 1;
        while (j < len) {
          const d = s.charCodeAt(j);
          if (d < 128 && special[d] === 1) break;
          j++;
        }
        this.text(s.slice(this.pos, j));
        this.pos = j;
        continue;
      }
      switch (c) {
        case 10:
          this.newline();
          break;
        case 92:
          this.backslash();
          break;
        case 96:
          this.codeSpan();
          break;
        case 42:
        case 95:
        case 126:
          this.delimiterRun(c);
          break;
        case 91:
          if (!(this.wiki && s.charCodeAt(this.pos + 1) === 91 && this.wikiLink()))
            this.openBracket(false);
          break;
        case 33:
          if (s.charCodeAt(this.pos + 1) === 91) this.openBracket(true);
          else this.literal(1);
          break;
        case 93:
          this.closeBracket();
          break;
        case 60:
          if (!this.angle()) this.literal(1);
          break;
        case 38: {
          const e = entityAt(s, this.pos);
          if (e) {
            this.text(e.text);
            this.pos = e.end;
          } else this.literal(1);
          break;
        }
        default:
          this.literal(1);
      }
    }
    this.processEmphasis(null);
    if (this.gfm) autolinkLiterals(this.root);
    return this.root;
  }

  private text(value: string): void {
    const last = this.root.last;
    if (last && last.type === "text" && !last.delim) last.text += value;
    else append(this.root, new Node("text", value));
  }

  private literal(n: number): void {
    this.text(this.s.slice(this.pos, this.pos + n));
    this.pos += n;
  }

  private newline(): void {
    const last = this.root.last;
    let hard = false;
    if (last && last.type === "text" && !last.delim) {
      const t = last.text;
      let e = t.length;
      while (e > 0 && t.charCodeAt(e - 1) === 32) e--;
      hard = t.length - e >= 2;
      if (e < t.length) last.text = t.slice(0, e);
    }
    append(this.root, new Node(hard ? "hardbreak" : "softbreak"));
    this.pos++;
    while (isSpaceOrTab(this.s.charCodeAt(this.pos))) this.pos++;
  }

  private backslash(): void {
    const next = this.s.charCodeAt(this.pos + 1);
    if (next === 10) {
      append(this.root, new Node("hardbreak"));
      this.pos += 2;
      while (isSpaceOrTab(this.s.charCodeAt(this.pos))) this.pos++;
    } else if (isAsciiPunct(next)) {
      this.text(String.fromCharCode(next));
      this.pos += 2;
    } else this.literal(1);
  }

  private codeSpan(): void {
    const s = this.s;
    const start = this.pos;
    let i = start;
    while (s.charCodeAt(i) === 96) i++;
    const n = i - start;
    const close = this.closingTicks(n, i);
    if (close < 0) {
      this.text(s.slice(start, i));
      this.pos = i;
      return;
    }
    let body = s.slice(i, close).replace(/\n/g, " ");
    if (
      body.length >= 2 &&
      body.charCodeAt(0) === 32 &&
      body.charCodeAt(body.length - 1) === 32 &&
      /[^ ]/.test(body)
    )
      body = body.slice(1, -1);
    append(this.root, new Node("code", body));
    this.pos = close + n;
  }

  /**
   * The start of the next run of exactly n backticks at or after `from`, or -1. Every run is
   * indexed by length in one pass on first use, with a cursor per length (searches only move
   * forward), so it is linear for any mix of lengths.
   */
  private closingTicks(n: number, from: number): number {
    if (!this.runs) {
      this.runs = new Map();
      const s = this.s;
      for (let k = s.indexOf("`"); k >= 0; ) {
        let e = k;
        while (s.charCodeAt(e) === 96) e++;
        const list = this.runs.get(e - k);
        if (list) list.push(k);
        else this.runs.set(e - k, [k]);
        k = s.indexOf("`", e);
      }
    }
    const list = this.runs.get(n);
    if (!list) return -1;
    let i = this.cursor.get(n) ?? 0;
    while (i < list.length && (list[i] ?? from) < from) i++;
    this.cursor.set(n, i);
    return list[i] ?? -1;
  }

  private delimiterRun(c: number): void {
    const s = this.s;
    const start = this.pos;
    let e = start;
    while (s.charCodeAt(e) === c) e++;
    const count = e - start;
    this.pos = e;
    if (c === 126 && count > 2) {
      this.text(s.slice(start, e));
      return;
    }
    const before = start === 0 ? 10 : codePointBefore(s, start);
    const after = s.codePointAt(e) ?? 10;
    const bw = isWhite(before);
    const aw = isWhite(after);
    const bp = isPunct(before);
    const ap = isPunct(after);
    const left = !aw && (!ap || bw || bp);
    const right = !bw && (!bp || aw || ap);
    let canOpen = left;
    let canClose = right;
    if (c === 95) {
      canOpen = left && (!right || bp);
      canClose = right && (!left || ap);
    }
    const node = new Node("text", s.slice(start, e));
    node.delim = true;
    append(this.root, node);
    if (canOpen || canClose) {
      const d: Delim = {
        ch: c,
        count,
        orig: count,
        node,
        canOpen,
        canClose,
        prev: this.delims,
        next: null,
      };
      if (this.delims) this.delims.next = d;
      this.delims = d;
    }
  }

  private removeDelim(d: Delim): void {
    if (d.prev) d.prev.next = d.next;
    if (d.next) d.next.prev = d.prev;
    else this.delims = d.prev;
  }

  /** The spec's "process emphasis", over the delimiters above `bottom`. */
  private processEmphasis(bottom: Delim | null): void {
    // openers_bottom per delimiter kind, closer length mod 3 and whether the closer can open
    const floors: (Delim | null)[] = new Array(18).fill(bottom);
    let cur = this.delims;
    while (cur && cur.prev !== bottom) cur = cur.prev;
    while (cur) {
      if (!cur.canClose) {
        cur = cur.next;
        continue;
      }
      const key =
        (cur.ch === 42 ? 0 : cur.ch === 95 ? 6 : 12) +
        (cur.canOpen ? 3 : 0) +
        (cur.ch === 126 ? cur.orig : cur.orig % 3);
      let o = cur.prev;
      let found = false;
      while (o && o !== bottom && o !== floors[key]) {
        if (o.ch === cur.ch && o.canOpen) {
          if (cur.ch === 126) {
            if (o.count === cur.count) {
              found = true;
              break;
            }
          } else if (
            !(
              (cur.canOpen || o.canClose) &&
              (o.orig + cur.orig) % 3 === 0 &&
              !(o.orig % 3 === 0 && cur.orig % 3 === 0)
            )
          ) {
            found = true;
            break;
          }
        }
        o = o.prev;
      }
      if (!found || !o) {
        floors[key] = cur.prev;
        const next = cur.next;
        if (!cur.canOpen) this.removeDelim(cur);
        cur = next;
        continue;
      }
      const use = cur.ch === 126 ? cur.count : cur.count >= 2 && o.count >= 2 ? 2 : 1;
      o.count -= use;
      cur.count -= use;
      o.node.text = o.node.text.slice(0, o.node.text.length - use);
      cur.node.text = cur.node.text.slice(use);
      const wrap = new Node(cur.ch === 126 ? "del" : use === 2 ? "strong" : "em");
      let n = o.node.next;
      while (n && n !== cur.node) {
        const next = n.next;
        unlink(n);
        append(wrap, n);
        n = next;
      }
      insertAfter(o.node, wrap);
      o.next = cur;
      cur.prev = o;
      if (o.count === 0) {
        unlink(o.node);
        this.removeDelim(o);
      }
      if (cur.count === 0) {
        const next = cur.next;
        unlink(cur.node);
        this.removeDelim(cur);
        cur = next;
      }
    }
    while (this.delims && this.delims !== bottom) this.removeDelim(this.delims);
  }

  private openBracket(image: boolean): void {
    const node = new Node("text", image ? "![" : "[");
    node.delim = true;
    append(this.root, node);
    this.pos += image ? 2 : 1;
    this.brackets.push({ node, image, start: this.pos, prevDelim: this.delims });
  }

  private popBracket(): void {
    this.brackets.pop();
    if (this.floor > this.brackets.length) this.floor = this.brackets.length;
  }

  private closeBracket(): void {
    const s = this.s;
    const closeAt = this.pos;
    this.pos++;
    const opener = this.brackets[this.brackets.length - 1];
    if (!opener) {
      this.text("]");
      return;
    }
    if (!opener.image && this.brackets.length - 1 < this.floor) {
      this.popBracket();
      this.text("]");
      return;
    }
    const after = this.pos;
    let href: string | null = null;
    let title = "";
    if (s.charCodeAt(after) === 40) {
      const r = this.inlineTail(after);
      if (r) {
        href = r.href;
        title = r.title;
        this.pos = r.end;
      }
    }
    if (href === null) {
      let label: string | null = null;
      let end = after;
      const le = this.labelEnd(after);
      if (le > after + 2) {
        label = s.slice(after + 1, le - 1);
        end = le;
      } else {
        if (le === after + 2) end = le;
        const raw = s.slice(opener.start, closeAt);
        if (isLabel(raw)) label = raw;
      }
      const def = label === null ? undefined : this.refs.get(normalizeLabel(label));
      if (def) {
        href = def.href;
        title = def.title;
        this.pos = end;
      }
    }
    if (href === null) {
      this.popBracket();
      this.text("]");
      return;
    }
    const link = new Node(opener.image ? "image" : "link");
    link.href = href;
    link.title = title;
    let n = opener.node.next;
    while (n) {
      const next = n.next;
      unlink(n);
      append(link, n);
      n = next;
    }
    insertAfter(opener.node, link);
    unlink(opener.node);
    this.processEmphasis(opener.prevDelim);
    this.popBracket();
    if (!opener.image) this.floor = this.brackets.length;
  }

  /** `(dest "title")` after a link text */
  private inlineTail(i: number): { href: string; title: string; end: number } | null {
    const s = this.s;
    let p = skipWhite(s, i + 1);
    if (s.charCodeAt(p) === 41) return { href: "", title: "", end: p + 1 };
    const d = parseDestination(s, p);
    if (!d) return null;
    p = skipWhite(s, d.end);
    let title = "";
    if (p > d.end) {
      const t = parseTitle(s, p);
      if (t) {
        title = t.value;
        p = skipWhite(s, t.end);
      }
    }
    if (s.charCodeAt(p) !== 41) return null;
    return { href: d.value, title, end: p + 1 };
  }

  /** End (after `]`) of a link label starting at i, or -1. `[]` gives i + 2. */
  private labelEnd(i: number): number {
    const s = this.s;
    if (s.charCodeAt(i) !== 91) return -1;
    for (let j = i + 1; j < s.length && j - i <= 1000; j++) {
      const c = s.charCodeAt(j);
      if (c === 92) j++;
      else if (c === 91) return -1;
      else if (c === 93) return j === i + 1 || /[^ \t\r\n]/.test(s.slice(i + 1, j)) ? j + 1 : -1;
    }
    return -1;
  }

  /**
   * `[[Page]]` or `[[Page|text]]`, and `[[#12]]` or `[[#12|text]]` for a ticket (only with
   * wikiLinks). A target that is `#` and a ticket id links the ticket; any other is a page's path.
   * A target or text that is blank once escape sequences are stripped leaves the link as text.
   */
  private wikiLink(): boolean {
    const s = this.s;
    const from = this.pos + 2;
    // The `]` that ends the body may sit just past WIKI_WINDOW characters.
    const limit = Math.min(s.length, from + WIKI_WINDOW + 1);
    for (let j = from; j < limit; j++) {
      const c = s.charCodeAt(j);
      if (c === 10 || c === 91) return false;
      if (c === 93) {
        if (s.charCodeAt(j + 1) !== 93) return false;
        const body = s.slice(from, j);
        const bar = body.indexOf("|");
        const target = sanitize(bar < 0 ? body : body.slice(0, bar)).trim();
        const shown = bar < 0 ? target : sanitize(body.slice(bar + 1)).trim();
        if (target.length === 0 || shown.length === 0) return false;
        const link = new Node("link");
        const ticket = TICKET_TARGET.test(target) ? Number(target.slice(1)) : 0;
        if (isTicketId(ticket)) link.ticket = ticket;
        else link.page = target;
        link.label = bar >= 0;
        append(link, new Node("text", shown));
        append(this.root, link);
        this.pos = j + 2;
        // A link may not contain a link, so the link openers before it are no longer active.
        this.floor = this.brackets.length;
        return true;
      }
    }
    return false;
  }

  /** `<...>`: an autolink or raw HTML. */
  private angle(): boolean {
    const s = this.s;
    const i = this.pos;
    // URI autolink: scheme of 2-32 characters, then anything but space, controls, < and >
    let j = i + 1;
    const c0 = s.charCodeAt(j);
    if ((c0 >= 65 && c0 <= 90) || (c0 >= 97 && c0 <= 122)) {
      j++;
      while (j - i - 1 < 33) {
        const c = s.charCodeAt(j);
        if (
          (c >= 65 && c <= 90) ||
          (c >= 97 && c <= 122) ||
          (c >= 48 && c <= 57) ||
          c === 43 ||
          c === 46 ||
          c === 45
        )
          j++;
        else break;
      }
      const schemeLength = j - i - 1;
      if (s.charCodeAt(j) === 58 && schemeLength >= 2 && schemeLength <= 32) {
        let k = j + 1;
        for (; k < s.length; k++) {
          const c = s.charCodeAt(k);
          if (c === 62 || c <= 32 || c === 60 || c === 127) break;
        }
        if (s.charCodeAt(k) === 62) {
          this.autolink(s.slice(i + 1, k), s.slice(i + 1, k));
          this.pos = k + 1;
          return true;
        }
      }
    }
    EMAIL.lastIndex = i + 1;
    const m = EMAIL.exec(s);
    if (m) {
      const address = m[0].slice(0, -1);
      this.autolink(`mailto:${address}`, address);
      this.pos = i + 1 + m[0].length;
      return true;
    }
    const end = this.htmlEnd(i);
    if (end < 0) return false;
    append(this.root, new Node("html", s.slice(i, end)));
    this.pos = end;
    return true;
  }

  private autolink(href: string, text: string): void {
    const link = new Node("link");
    link.href = href;
    append(link, new Node("text", text));
    append(this.root, link);
  }

  private cachedIndexOf(needle: string, from: number): number {
    const hit = this.found.get(needle);
    if (hit && hit.from <= from && (hit.at === -1 || hit.at >= from)) return hit.at;
    const at = this.s.indexOf(needle, from);
    this.found.set(needle, { from, at });
    return at;
  }

  /** End of an inline HTML construct at i, or -1. */
  private htmlEnd(i: number): number {
    const s = this.s;
    const c = s.charCodeAt(i + 1);
    if (isLetter(c)) {
      let j = i + 2;
      while (isTagChar(s.charCodeAt(j))) j++;
      for (;;) {
        const w = skipWhite(s, j);
        const d = s.charCodeAt(w);
        if (d === 62) return w + 1;
        if (d === 47) return s.charCodeAt(w + 1) === 62 ? w + 2 : -1;
        if (w === j || !(isLetter(d) || d === 95 || d === 58)) return -1;
        j = w + 1;
        while (isAttrChar(s.charCodeAt(j))) j++;
        const eq = skipWhite(s, j);
        if (s.charCodeAt(eq) !== 61) continue;
        const v = skipWhite(s, eq + 1);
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
      j = skipWhite(s, j);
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
}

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

function skipWhite(s: string, i: number): number {
  for (;;) {
    const c = s.charCodeAt(i);
    if (c === 32 || c === 9 || c === 10) i++;
    else return i;
  }
}

function codePointBefore(s: string, i: number): number {
  const c = s.charCodeAt(i - 1);
  if (c >= 0xdc00 && c <= 0xdfff && i >= 2) {
    const h = s.charCodeAt(i - 2);
    if (h >= 0xd800 && h <= 0xdbff) return (h - 0xd800) * 0x400 + (c - 0xdc00) + 0x10000;
  }
  return c;
}

/** A valid link label: 1-999 characters, not blank, no unescaped brackets. */
function isLabel(raw: string): boolean {
  if (raw.length === 0 || raw.length > 999 || !/[^ \t\r\n]/.test(raw)) return false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    if (c === 92) i++;
    else if (c === 91 || c === 93) return false;
  }
  return true;
}

// ---- GFM bare URLs and addresses, on the finished tree, outside links

const CANDIDATE = /www\.|https?:\/\/|ftp:\/\/|@/g;

function autolinkLiterals(root: Node): void {
  const stack: Node[] = [root];
  for (let parent = stack.pop(); parent !== undefined; parent = stack.pop()) {
    let n = parent.first;
    while (n) {
      if (n.type === "text") {
        // A run of adjacent text nodes, leftover delimiters included, is merged so a URL is seen
        // whole.
        while (n.next && n.next.type === "text") {
          n.text += n.next.text;
          unlink(n.next);
        }
        n.delim = false;
        n = linkify(n);
      } else if (n.type === "em" || n.type === "strong" || n.type === "del") stack.push(n);
      n = n.next;
    }
  }
}

const isDomainChar = (c: number): boolean =>
  isLetter(c) || (c >= 48 && c <= 57) || c === 45 || c === 95;
const isLocalChar = (c: number): boolean =>
  isLetter(c) || (c >= 48 && c <= 57) || c === 46 || c === 43 || c === 45 || c === 95;

/** Split a text node around the bare links in it; returns the last node of the split. */
function linkify(node: Node): Node {
  const t = node.text;
  if (!t.includes("www.") && !t.includes("://") && !t.includes("@")) return node;
  const parts: (string | { href: string; text: string })[] = [];
  let last = 0;
  CANDIDATE.lastIndex = 0;
  for (let m = CANDIDATE.exec(t); m !== null; m = CANDIDATE.exec(t)) {
    const at = m.index;
    if (at < last) continue;
    if (m[0] === "@") {
      let s = at;
      while (s > last && isLocalChar(t.charCodeAt(s - 1))) s--;
      if (s === at) continue;
      let e = at + 1;
      let dots = 0;
      while (e < t.length) {
        const c = t.charCodeAt(e);
        if (isDomainChar(c)) e++;
        else if (c === 46 && isDomainChar(t.charCodeAt(e + 1))) {
          dots++;
          e++;
        } else break;
      }
      const end = t.charCodeAt(e - 1);
      if (dots === 0 || end === 45 || end === 95) continue;
      if (s > last) parts.push(t.slice(last, s));
      parts.push({ href: `mailto:${t.slice(s, e)}`, text: t.slice(s, e) });
      last = e;
      CANDIDATE.lastIndex = e;
      continue;
    }
    const before = at === 0 ? 32 : t.charCodeAt(at - 1);
    if (
      !(
        at === 0 ||
        isWhite(before) ||
        before === 42 ||
        before === 95 ||
        before === 126 ||
        before === 40
      )
    )
      continue;
    const www = m[0] === "www.";
    if (!www && at >= 1 && isLetter(t.charCodeAt(at - 1))) continue;
    const domainStart = www ? at : at + m[0].length;
    let e = domainStart;
    while (e < t.length && (isDomainChar(t.charCodeAt(e)) || t.charCodeAt(e) === 46)) e++;
    let de = e;
    while (de > domainStart && t.charCodeAt(de - 1) === 46) de--;
    const domain = t.slice(domainStart, de);
    const segments = domain.split(".");
    if (
      segments.length < 2 ||
      segments.some((x) => x.length === 0) ||
      segments.slice(-2).some((x) => x.includes("_"))
    )
      continue;
    while (e < t.length && !isWhite(t.charCodeAt(e)) && t.charCodeAt(e) !== 60) e++;
    e = trimTrail(t, at, e);
    if (e <= domainStart) continue;
    if (at > last) parts.push(t.slice(last, at));
    const text = t.slice(at, e);
    parts.push({ href: www ? `http://${text}` : text, text });
    last = e;
    CANDIDATE.lastIndex = e;
  }
  if (parts.length === 0) return node;
  if (last < t.length) parts.push(t.slice(last));
  let ref = node;
  for (const part of parts) {
    let n: Node;
    if (typeof part === "string") n = new Node("text", part);
    else {
      n = new Node("link");
      n.href = part.href;
      n.auto = true;
      append(n, new Node("text", part.text));
    }
    insertAfter(ref, n);
    ref = n;
  }
  unlink(node);
  return ref;
}

/** GFM's trailing-punctuation rule for bare URLs. */
function trimTrail(t: string, from: number, end: number): number {
  let open = 0;
  let close = 0;
  for (let i = from; i < end; i++) {
    const c = t.charCodeAt(i);
    if (c === 40) open++;
    else if (c === 41) close++;
  }
  for (;;) {
    const c = t.charCodeAt(end - 1);
    if (
      c === 63 ||
      c === 33 ||
      c === 46 ||
      c === 44 ||
      c === 58 ||
      c === 42 ||
      c === 95 ||
      c === 126
    )
      end--;
    else if (c === 41 && close > open) {
      end--;
      close--;
    } else if (c === 59) {
      let k = end - 2;
      while (
        k > from &&
        (isLetter(t.charCodeAt(k)) || (t.charCodeAt(k) >= 48 && t.charCodeAt(k) <= 57))
      )
        k--;
      if (k < end - 2 && t.charCodeAt(k) === 38) end = k;
      else return end;
    } else return end;
    if (end <= from) return end;
  }
}
