// Which code fences hacopa highlights, and how fence names map to built-in tokenizers.
// Pure: no file, database, network or OpenTUI import.
import { CODE_FILETYPES, type CodeFiletype, tokenizeCode } from "./syntax-highlight.ts";
import type { ColourToken } from "./themes/tokens.ts";

export { CODE_FILETYPES, type CodeFiletype, tokenizeCode };

/** A stretch of text in one colour, `end` excluded; stretches do not overlap and are in order. */
export interface SyntaxSpan {
  readonly start: number;
  readonly end: number;
  readonly token: ColourToken;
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
  sql: "sql",
  diff: "diff",
  patch: "diff",
  rust: "rust",
  rs: "rust",
  yaml: "yaml",
  yml: "yaml",
  dockerfile: "dockerfile",
  docker: "dockerfile",
  containerfile: "dockerfile",
};

/** The filetype a fence's language name asks for, or none: a fence hacopa draws plain. */
export function codeFiletype(lang: string): CodeFiletype | undefined {
  const name = lang.toLowerCase();
  return Object.hasOwn(FENCE_NAMES, name) ? FENCE_NAMES[name] : undefined;
}
