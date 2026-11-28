// Which code fences hacopa highlights, and how the highlighter's capture names become theme tokens.
// Pure: the Tree-sitter highlighter itself lives in the TUI.
import { TOKENIZER_FILETYPES, type TokenizerFiletype } from "./syntax-highlight.ts";
import type { ColourToken } from "./themes/tokens.ts";

export { TOKENIZER_FILETYPES, type TokenizerFiletype, tokenizeCode } from "./syntax-highlight.ts";

/** The grammars OpenTUI bundles, by the filetype its Tree-sitter client knows them by. */
export const TREE_SITTER_FILETYPES = [
  "javascript",
  "typescript",
  "typescriptreact",
  "zig",
  "markdown",
] as const;
export type TreeSitterFiletype = (typeof TREE_SITTER_FILETYPES)[number];

/** Every code fence language hacopa highlights, via Tree-sitter or a built-in tokenizer. */
export const CODE_FILETYPES = [...TREE_SITTER_FILETYPES, ...TOKENIZER_FILETYPES] as const;
export type CodeFiletype = (typeof CODE_FILETYPES)[number];

const TREE_SITTER_SET: ReadonlySet<string> = new Set(TREE_SITTER_FILETYPES);

/** True when `filetype` is highlighted by OpenTUI's bundled Tree-sitter client. */
export function isTreeSitterFiletype(filetype: CodeFiletype): filetype is TreeSitterFiletype {
  return TREE_SITTER_SET.has(filetype);
}

/** A fence's language name, in lower case, to its filetype. A name not here is drawn plain. */
export const FENCE_NAMES: { readonly [name: string]: CodeFiletype } = {
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  javascript: "javascript",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  typescript: "typescript",
  tsx: "typescriptreact",
  zig: "zig",
  md: "markdown",
  markdown: "markdown",
  sh: "sh",
  bash: "sh",
  zsh: "sh",
  shell: "sh",
  python: "python",
  py: "python",
  json: "json",
  jsonc: "json",
  css: "css",
  html: "html",
  htm: "html",
  xml: "xml",
  svg: "xml",
  "c#": "csharp",
  cs: "csharp",
  csharp: "csharp",
  java: "java",
  lua: "lua",
  php: "php",
};

/** The filetype a fence's language name asks for, or none: a fence hacopa draws plain. */
export function codeFiletype(lang: string): CodeFiletype | undefined {
  const name = lang.toLowerCase();
  return Object.hasOwn(FENCE_NAMES, name) ? FENCE_NAMES[name] : undefined;
}

/** Whether `filetype` uses a built-in tokenizer rather than OpenTUI's Tree-sitter client. */
export function isTokenizerFiletype(filetype: CodeFiletype): filetype is TokenizerFiletype {
  return !TREE_SITTER_SET.has(filetype);
}

/**
 * A capture name of the bundled highlight queries to its colour; null draws the code's text colour.
 * A name not here takes its parent's (`keyword.return` takes `keyword`'s), and a name with no
 * parent here takes the text colour.
 */
export const CAPTURE_TOKENS: ReadonlyMap<string, ColourToken | null> = new Map<
  string,
  ColourToken | null
>([
  ["keyword", "syntaxKeyword"],
  ["variable.builtin", "syntaxKeyword"],
  ["markup.list", "syntaxKeyword"],
  ["string", "syntaxString"],
  ["character", "syntaxString"],
  ["markup.raw", "syntaxString"],
  ["string.escape", "syntaxEscape"],
  ["character.special", "syntaxEscape"],
  ["comment", "syntaxComment"],
  ["markup.quote", "syntaxComment"],
  ["number", "syntaxNumber"],
  ["boolean", "syntaxNumber"],
  ["constant", "syntaxNumber"],
  ["function", "syntaxFunction"],
  ["constructor", "syntaxFunction"],
  ["type", "syntaxType"],
  ["module", "syntaxType"],
  ["attribute", "syntaxType"],
  ["tag", "syntaxType"],
  ["property", "syntaxProperty"],
  ["variable.member", "syntaxProperty"],
  ["tag.attribute", "syntaxProperty"],
  ["label", "syntaxProperty"],
  ["operator", "syntaxOperator"],
  ["punctuation.special", "syntaxOperator"],
  ["punctuation", "syntaxPunctuation"],
  ["tag.delimiter", "syntaxPunctuation"],
  ["markup.heading", "syntaxHeading"],
  ["markup.link", "syntaxLink"],
  ["string.special.url", "syntaxLink"],
  ["variable", null],
  ["markup.strong", null],
  ["markup.italic", null],
  ["markup.strikethrough", null],
  ["markup.underline", null],
  ["embedded", null],
  ["conceal", null],
  ["spell", null],
  ["nospell", null],
  ["none", null],
]);

/** The colour a capture draws in, or null for the code's text colour. */
export function syntaxToken(capture: string): ColourToken | null {
  for (let name = capture; ; ) {
    const token = CAPTURE_TOKENS.get(name);
    if (token !== undefined) return token;
    const dot = name.lastIndexOf(".");
    if (dot < 0) return null;
    name = name.slice(0, dot);
  }
}

/** A capture as the highlighter gives it: UTF-16 offsets into the text, `end` excluded. */
export type Highlight = readonly [start: number, end: number, capture: string, ...rest: unknown[]];

/** A stretch of the text in one colour, `end` excluded; stretches do not overlap and are in order. */
export interface SyntaxSpan {
  readonly start: number;
  readonly end: number;
  readonly token: ColourToken;
}

interface Coloured {
  readonly start: number;
  readonly end: number;
  readonly token: ColourToken;
  readonly depth: number;
  readonly index: number;
}

function outranks(a: Coloured, b: Coloured): boolean {
  return a.depth !== b.depth ? a.depth > b.depth : a.index > b.index;
}

/**
 * The highlighter's captures as stretches of one colour each. Where captures overlap, the one with
 * the most specific name wins, and of those the later one, as OpenTUI's own `<code>` resolves them;
 * a capture drawn in the text colour wins nothing.
 */
export function syntaxSpans(highlights: readonly Highlight[]): SyntaxSpan[] {
  const items: Coloured[] = [];
  for (const [index, [start, end, capture]] of highlights.entries()) {
    const token = syntaxToken(capture);
    if (token === null || !(end > start)) continue;
    items.push({ start, end, token, depth: capture.split(".").length, index });
  }
  items.sort((a, b) => a.start - b.start);
  const points = [...new Set(items.flatMap((item) => [item.start, item.end]))].sort(
    (a, b) => a - b,
  );
  const spans: SyntaxSpan[] = [];
  let active: Coloured[] = [];
  let next = 0;
  for (let p = 0; p + 1 < points.length; p++) {
    const from = points[p] ?? 0;
    const to = points[p + 1] ?? 0;
    active = active.filter((item) => item.end > from);
    while (next < items.length && (items[next]?.start ?? 0) <= from) {
      const item = items[next++];
      if (item !== undefined && item.end > from) active.push(item);
    }
    let winner: Coloured | undefined;
    for (const item of active) if (winner === undefined || outranks(item, winner)) winner = item;
    if (winner === undefined) continue;
    const last = spans.at(-1);
    if (last !== undefined && last.end === from && last.token === winner.token) {
      spans[spans.length - 1] = { ...last, end: to };
    } else {
      spans.push({ start: from, end: to, token: winner.token });
    }
  }
  return spans;
}
