/** Scanners shared by the block and inline steps: escapes, entities, link destinations, titles. */

// The table of 2,125 names is loaded on the first named reference, so a page without one, and
// every module that imports the parser without parsing, skips its cost.
let entities: Readonly<Record<string, string>> | undefined;
function named(name: string): string | undefined {
  if (entities === undefined) {
    entities = (require("./entities.ts") as typeof import("./entities.ts")).ENTITIES;
  }
  return entities[name];
}

export const isSpaceOrTab = (c: number): boolean => c === 32 || c === 9;

const ASCII_PUNCT = new Uint8Array(128);
for (const c of "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~") ASCII_PUNCT[c.charCodeAt(0)] = 1;
export const isAsciiPunct = (c: number): boolean => c < 128 && ASCII_PUNCT[c] === 1;

/**
 * Parentheses nested in a link destination at most: the spec allows a limit, which keeps `[a](`
 * repeated linear.
 */
export const MAX_PARENS = 32;

/** `&name;`, `&#123;`, `&#x1F;` at i: the decoded text and the end, or null. */
export function entityAt(s: string, i: number): { text: string; end: number } | null {
  let j = i + 1;
  if (s.charCodeAt(j) === 35) {
    j++;
    const hex = s.charCodeAt(j) === 120 || s.charCodeAt(j) === 88;
    if (hex) j++;
    const from = j;
    const max = hex ? 6 : 7;
    while (j - from < max) {
      const c = s.charCodeAt(j);
      if ((c >= 48 && c <= 57) || (hex && ((c >= 65 && c <= 70) || (c >= 97 && c <= 102)))) j++;
      else break;
    }
    if (j === from || s.charCodeAt(j) !== 59) return null;
    const cp = Number.parseInt(s.slice(from, j), hex ? 16 : 10);
    const ok = cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff);
    return { text: ok ? String.fromCodePoint(cp) : "�", end: j + 1 };
  }
  const from = j;
  while (j - from < 32) {
    const c = s.charCodeAt(j);
    if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)) j++;
    else break;
  }
  if (j === from || s.charCodeAt(j) !== 59) return null;
  const text = named(s.slice(from, j));
  return text === undefined ? null : { text, end: j + 1 };
}

/** Backslash escapes and entity references decoded (link destinations, titles, info strings). */
export function unescapeString(s: string): string {
  if (!s.includes("\\") && !s.includes("&")) return s;
  let out = "";
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 92 && isAsciiPunct(s.charCodeAt(i + 1))) {
      out += s.slice(from, i) + s[i + 1];
      i++;
      from = i + 1;
    } else if (c === 38) {
      const e = entityAt(s, i);
      if (e) {
        out += s.slice(from, i) + e.text;
        i = e.end - 1;
        from = e.end;
      }
    }
  }
  return out + s.slice(from);
}

/** Label matching: case fold, collapse inner white space, trim. */
export const normalizeLabel = (label: string): string =>
  label
    .trim()
    .replace(/[ \t\r\n]+/g, " ")
    .toLowerCase()
    .toUpperCase();

/** A link destination at i: `<...>`, or a run with no space or control and balanced parentheses. */
export function parseDestination(s: string, i: number): { value: string; end: number } | null {
  if (s.charCodeAt(i) === 60) {
    for (let j = i + 1; j < s.length; j++) {
      const c = s.charCodeAt(j);
      if (c === 92 && isAsciiPunct(s.charCodeAt(j + 1))) j++;
      else if (c === 62) return { value: unescapeString(s.slice(i + 1, j)), end: j + 1 };
      else if (c === 60 || c === 10) return null;
    }
    return null;
  }
  let depth = 0;
  let j = i;
  for (; j < s.length; j++) {
    const c = s.charCodeAt(j);
    if (c === 92 && isAsciiPunct(s.charCodeAt(j + 1))) j++;
    else if (c === 40) {
      if (++depth > MAX_PARENS) return null;
    } else if (c === 41) {
      if (depth === 0) break;
      depth--;
    } else if (c <= 32 || c === 127) break;
  }
  if (depth !== 0) return null;
  return { value: unescapeString(s.slice(i, j)), end: j };
}

/** A link title at i: "...", '...' or (...). */
export function parseTitle(s: string, i: number): { value: string; end: number } | null {
  const open = s.charCodeAt(i);
  const close = open === 40 ? 41 : open;
  if (open !== 34 && open !== 39 && open !== 40) return null;
  for (let j = i + 1; j < s.length; j++) {
    const c = s.charCodeAt(j);
    if (c === 92 && isAsciiPunct(s.charCodeAt(j + 1))) j++;
    else if (c === close) return { value: unescapeString(s.slice(i + 1, j)), end: j + 1 };
    else if (open === 40 && c === 40) return null;
  }
  return null;
}
