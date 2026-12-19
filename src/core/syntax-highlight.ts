// Built-in linear-time syntax tokenizers for fenced code blocks.
// Pure: no file, database, network or OpenTUI import.
import type { ColourToken } from "./themes/tokens.ts";

/** A stretch of text in one colour, `end` excluded; non-overlapping and in order. */
export interface TokenSpan {
  readonly start: number;
  readonly end: number;
  readonly token: ColourToken;
}

/** Every code fence language hacopa highlights, all handled by built-in tokenizers in core. */
export const CODE_FILETYPES = [
  "javascript",
  "typescript",
  "typescriptreact",
  "zig",
  "markdown",
  "sh",
  "python",
  "json",
  "css",
  "html",
  "xml",
  "csharp",
  "java",
  "lua",
  "php",
  "sql",
  "diff",
  "rust",
  "yaml",
  "dockerfile",
] as const;
export type CodeFiletype = (typeof CODE_FILETYPES)[number];

/** Maximum nesting depth for interpolated expressions inside strings or shell substitutions. */
const MAX_INTERP_DEPTH = 16;

const words = (list: string): ReadonlySet<string> => new Set(list.split(" "));

// ---------------------------------------------------------------------------------------------
// Shared character predicates and span collector

const C_TAB = 9;
const C_LF = 10;
const C_CR = 13;
const C_SPACE = 32;
const C_DQUOTE = 34;
const C_HASH = 35;
const C_DOLLAR = 36;
const C_AMP = 38;
const C_SQUOTE = 39;
const C_LPAREN = 40;
const C_RPAREN = 41;
const C_STAR = 42;
const C_PLUS = 43;
const C_MINUS = 45;
const C_DOT = 46;
const C_SLASH = 47;
const C_0 = 48;
const C_9 = 57;
const C_COLON = 58;
const C_SEMI = 59;
const C_LT = 60;
const C_EQ = 61;
const C_GT = 62;
const C_QMARK = 63;
const C_AT = 64;
const C_A = 65;
const C_Z = 90;
const C_LBRACK = 91;
const C_BSLASH = 92;
const C_RBRACK = 93;
const C_UNDERSCORE = 95;
const C_BTICK = 96;
const C_a = 97;
const C_z = 122;
const C_LBRACE = 123;
const C_RBRACE = 125;

const isSpace = (c: number) => c === C_SPACE || c === C_TAB;
const isWhitespace = (c: number) => c === C_SPACE || c === C_TAB || c === C_LF || c === C_CR;
const isDigit = (c: number) => c >= C_0 && c <= C_9;
const isHex = (c: number) =>
  (c >= C_0 && c <= C_9) || (c >= C_A && c <= 70) || (c >= C_a && c <= 102);
const isOct = (c: number) => c >= C_0 && c <= 55;
const isBin = (c: number) => c === C_0 || c === 49;
const isUpper = (c: number) => c >= C_A && c <= C_Z;
const isLower = (c: number) => c >= C_a && c <= C_z;
const isAlpha = (c: number) => isUpper(c) || isLower(c);
const isIdentStart = (c: number) => isAlpha(c) || c === C_UNDERSCORE;
const isIdentPart = (c: number) => isIdentStart(c) || isDigit(c);
const isPascal = (word: string) =>
  word.length > 0 && isUpper(word.charCodeAt(0)) && /[a-z]/.test(word);
const isAllCaps = (word: string) =>
  word.length >= 2 && isUpper(word.charCodeAt(0)) && /^[A-Z][A-Z0-9_]+$/.test(word);

class Scanner {
  readonly text: string;
  readonly len: number;
  readonly spans: TokenSpan[] = [];
  i = 0;

  constructor(text: string) {
    this.text = text;
    this.len = text.length;
  }

  emit(start: number, end: number, token: ColourToken): void {
    if (end <= start) return;
    const last = this.spans.at(-1);
    if (last !== undefined && last.end === start && last.token === token) {
      this.spans[this.spans.length - 1] = { start: last.start, end, token };
    } else {
      this.spans.push({ start, end, token });
    }
  }

  char(offset = 0): number {
    return this.text.charCodeAt(this.i + offset);
  }

  startsWith(prefix: string): boolean {
    return this.text.startsWith(prefix, this.i);
  }

  atLineStart(): boolean {
    let k = this.i - 1;
    while (k >= 0 && isSpace(this.text.charCodeAt(k))) k--;
    return k < 0 || this.text.charCodeAt(k) === C_LF || this.text.charCodeAt(k) === C_CR;
  }

  skipLineComment(): void {
    const start = this.i;
    while (this.i < this.len && this.text.charCodeAt(this.i) !== C_LF) this.i++;
    this.emit(start, this.i, "syntaxComment");
  }

  skipBlockComment(openLen: number, close: string): void {
    const start = this.i;
    this.i += openLen;
    const end = this.text.indexOf(close, this.i);
    this.i = end < 0 ? this.len : end + close.length;
    this.emit(start, this.i, "syntaxComment");
  }

  /** Next non-whitespace character code at or after `from`, or NaN. */
  peekNonSpace(from = this.i): number {
    let k = from;
    while (k < this.len && isSpace(this.text.charCodeAt(k))) k++;
    return this.text.charCodeAt(k);
  }

  peekNonWhitespace(from = this.i): number {
    let k = from;
    while (k < this.len && isWhitespace(this.text.charCodeAt(k))) k++;
    return this.text.charCodeAt(k);
  }

  /**
   * Scans a quoted string starting at `this.i` (pointing at opening quote), highlighting `\`
   * escape sequences as `syntaxEscape` and the rest as `baseToken`.
   */
  scanQuotedString(
    quote: number,
    options: {
      readonly multiline?: boolean;
      readonly escapes?: boolean;
      readonly token?: ColourToken;
      readonly doubleQuoteEscape?: boolean;
    } = {},
  ): void {
    const {
      multiline = false,
      escapes = true,
      token = "syntaxString",
      doubleQuoteEscape = false,
    } = options;
    let segStart = this.i;
    this.i++; // opening quote
    while (this.i < this.len) {
      const c = this.text.charCodeAt(this.i);
      if (c === C_LF && !multiline) break;
      if (doubleQuoteEscape && c === quote && this.text.charCodeAt(this.i + 1) === quote) {
        this.emit(segStart, this.i, token);
        this.emit(this.i, this.i + 2, "syntaxEscape");
        this.i += 2;
        segStart = this.i;
        continue;
      }
      if (c === quote) {
        this.i++;
        break;
      }
      if (escapes && c === C_BSLASH && this.i + 1 < this.len) {
        const escStart = this.i;
        const escEnd = this.consumeEscape();
        this.emit(segStart, escStart, token);
        this.emit(escStart, escEnd, "syntaxEscape");
        segStart = escEnd;
        continue;
      }
      this.i++;
    }
    this.emit(segStart, this.i, token);
  }

  /** Consumes one `\` escape starting at `this.i`, returning the end index. */
  consumeEscape(): number {
    this.i++; // backslash
    if (this.i >= this.len) return this.i;
    const next = this.text.charCodeAt(this.i);
    this.i++;
    if (next === 120 /* x */) {
      for (let n = 0; n < 2 && this.i < this.len && isHex(this.text.charCodeAt(this.i)); n++) {
        this.i++;
      }
    } else if (next === 117 /* u */) {
      if (this.text.charCodeAt(this.i) === C_LBRACE) {
        this.i++;
        while (this.i < this.len && isHex(this.text.charCodeAt(this.i))) this.i++;
        if (this.text.charCodeAt(this.i) === C_RBRACE) this.i++;
      } else {
        for (let n = 0; n < 4 && this.i < this.len && isHex(this.text.charCodeAt(this.i)); n++) {
          this.i++;
        }
      }
    } else if (next === 85 /* U */) {
      for (let n = 0; n < 8 && this.i < this.len && isHex(this.text.charCodeAt(this.i)); n++) {
        this.i++;
      }
    } else if (next >= C_0 && next <= 55) {
      for (let n = 0; n < 2 && this.i < this.len && isOct(this.text.charCodeAt(this.i)); n++) {
        this.i++;
      }
    }
    return this.i;
  }

  /** Scans a numeric literal (decimal, hex, binary, octal, float, exponent, optional suffixes). */
  scanNumber(suffixes = ""): void {
    const start = this.i;
    if (this.text.charCodeAt(this.i) === C_0 && this.i + 1 < this.len) {
      const next = this.text.charCodeAt(this.i + 1);
      if (next === 120 || next === 88 /* x/X */) {
        this.i += 2;
        while (
          this.i < this.len &&
          (isHex(this.text.charCodeAt(this.i)) || this.text.charCodeAt(this.i) === C_UNDERSCORE)
        ) {
          this.i++;
        }
        // Optional hex float exponent (Lua / Java)
        if (this.text.charCodeAt(this.i) === C_DOT && isHex(this.text.charCodeAt(this.i + 1))) {
          this.i++;
          while (
            this.i < this.len &&
            (isHex(this.text.charCodeAt(this.i)) || this.text.charCodeAt(this.i) === C_UNDERSCORE)
          ) {
            this.i++;
          }
        }
        if (this.text.charCodeAt(this.i) === 112 || this.text.charCodeAt(this.i) === 80 /* p/P */) {
          this.i++;
          if (this.text.charCodeAt(this.i) === C_PLUS || this.text.charCodeAt(this.i) === C_MINUS) {
            this.i++;
          }
          while (this.i < this.len && isDigit(this.text.charCodeAt(this.i))) this.i++;
        }
        this.consumeSuffixes(suffixes);
        this.emit(start, this.i, "syntaxNumber");
        return;
      }
      if (next === 98 || next === 66 /* b/B */) {
        this.i += 2;
        while (
          this.i < this.len &&
          (isBin(this.text.charCodeAt(this.i)) || this.text.charCodeAt(this.i) === C_UNDERSCORE)
        ) {
          this.i++;
        }
        this.consumeSuffixes(suffixes);
        this.emit(start, this.i, "syntaxNumber");
        return;
      }
      if (next === 111 || next === 79 /* o/O */) {
        this.i += 2;
        while (
          this.i < this.len &&
          (isOct(this.text.charCodeAt(this.i)) || this.text.charCodeAt(this.i) === C_UNDERSCORE)
        ) {
          this.i++;
        }
        this.consumeSuffixes(suffixes);
        this.emit(start, this.i, "syntaxNumber");
        return;
      }
    }
    while (
      this.i < this.len &&
      (isDigit(this.text.charCodeAt(this.i)) || this.text.charCodeAt(this.i) === C_UNDERSCORE)
    ) {
      this.i++;
    }
    if (this.text.charCodeAt(this.i) === C_DOT && isDigit(this.text.charCodeAt(this.i + 1))) {
      this.i++;
      while (
        this.i < this.len &&
        (isDigit(this.text.charCodeAt(this.i)) || this.text.charCodeAt(this.i) === C_UNDERSCORE)
      ) {
        this.i++;
      }
    }
    if (this.text.charCodeAt(this.i) === 101 || this.text.charCodeAt(this.i) === 69 /* e/E */) {
      let k = this.i + 1;
      if (this.text.charCodeAt(k) === C_PLUS || this.text.charCodeAt(k) === C_MINUS) k++;
      if (isDigit(this.text.charCodeAt(k))) {
        this.i = k;
        while (
          this.i < this.len &&
          (isDigit(this.text.charCodeAt(this.i)) || this.text.charCodeAt(this.i) === C_UNDERSCORE)
        ) {
          this.i++;
        }
      }
    }
    this.consumeSuffixes(suffixes);
    this.emit(start, this.i, "syntaxNumber");
  }

  private consumeSuffixes(suffixes: string): void {
    if (suffixes.length === 0) return;
    while (this.i < this.len && suffixes.includes(this.text[this.i] ?? "")) this.i++;
  }

  /** Consumes an identifier starting at `this.i` and returns `[start, word]`. */
  readIdent(): [number, string] {
    const start = this.i;
    this.i++;
    while (this.i < this.len && isIdentPart(this.text.charCodeAt(this.i))) this.i++;
    return [start, this.text.slice(start, this.i)];
  }
}

// ---------------------------------------------------------------------------------------------
// 1. JSON / JSONC

function tokenizeJson(text: string): TokenSpan[] {
  const s = new Scanner(text);
  while (s.i < s.len) {
    const c = s.char();
    if (isWhitespace(c)) {
      s.i++;
      continue;
    }
    if (c === C_SLASH && s.char(1) === C_SLASH) {
      s.skipLineComment();
      continue;
    }
    if (c === C_SLASH && s.char(1) === C_STAR) {
      s.skipBlockComment(2, "*/");
      continue;
    }
    if (c === C_DQUOTE) {
      // Peek end of string to check whether it is an object key (followed by ':').
      const start = s.i;
      let k = s.i + 1;
      while (k < s.len) {
        const ch = text.charCodeAt(k);
        if (ch === C_BSLASH) k += 2;
        else if (ch === C_DQUOTE) {
          k++;
          break;
        } else if (ch === C_LF) break;
        else k++;
      }
      const isKey = s.peekNonWhitespace(k) === C_COLON;
      s.i = start;
      s.scanQuotedString(C_DQUOTE, { token: isKey ? "syntaxProperty" : "syntaxString" });
      continue;
    }
    if (isDigit(c) || (c === C_MINUS && isDigit(s.char(1)))) {
      const start = s.i;
      if (c === C_MINUS) s.i++;
      s.scanNumber();
      // Merge leading minus into the number span.
      if (c === C_MINUS && s.spans.length > 0) {
        const last = s.spans[s.spans.length - 1];
        if (last !== undefined && last.start === start + 1 && last.token === "syntaxNumber") {
          s.spans[s.spans.length - 1] = { start, end: last.end, token: "syntaxNumber" };
        }
      }
      continue;
    }
    if (isIdentStart(c)) {
      const [start, word] = s.readIdent();
      if (word === "true" || word === "false" || word === "null") {
        s.emit(start, s.i, "syntaxNumber");
      }
      continue;
    }
    if (
      c === C_LBRACE ||
      c === C_RBRACE ||
      c === C_LBRACK ||
      c === C_RBRACK ||
      c === C_COLON ||
      c === 44 /* , */
    ) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      continue;
    }
    s.i++;
  }
  return s.spans;
}

// ---------------------------------------------------------------------------------------------
// 2. Python

const PY_KEYWORDS = new Set([
  "and",
  "as",
  "assert",
  "async",
  "await",
  "break",
  "case",
  "class",
  "continue",
  "def",
  "del",
  "elif",
  "else",
  "except",
  "finally",
  "for",
  "from",
  "global",
  "if",
  "import",
  "in",
  "is",
  "lambda",
  "match",
  "nonlocal",
  "not",
  "or",
  "pass",
  "raise",
  "return",
  "try",
  "while",
  "with",
  "yield",
  "self",
  "cls",
]);

const PY_CONSTANTS = new Set(["True", "False", "None", "Ellipsis", "NotImplemented"]);

const PY_TYPES = new Set([
  "int",
  "float",
  "str",
  "bytes",
  "bool",
  "list",
  "dict",
  "set",
  "frozenset",
  "tuple",
  "object",
  "type",
  "range",
  "bytearray",
  "memoryview",
  "complex",
  "Exception",
  "BaseException",
  "ValueError",
  "TypeError",
  "KeyError",
  "IndexError",
  "AttributeError",
  "RuntimeError",
  "OSError",
  "IOError",
  "StopIteration",
  "NotImplementedError",
  "AssertionError",
]);

const PY_STRING_PREFIXES = new Set([
  "r",
  "u",
  "b",
  "f",
  "rb",
  "br",
  "rf",
  "fr",
  "R",
  "U",
  "B",
  "F",
  "rB",
  "Rb",
  "RB",
  "bR",
  "Br",
  "BR",
  "rF",
  "Rf",
  "RF",
  "fR",
  "Fr",
  "FR",
]);

function scanPythonString(
  s: Scanner,
  prefixLen: number,
  raw: boolean,
  fstring: boolean,
  depth: number,
): void {
  const quoteStart = s.i;
  s.i += prefixLen;
  const quote = s.char();
  const triple = s.char(1) === quote && s.char(2) === quote;
  const delimLen = triple ? 3 : 1;
  s.i += delimLen;
  let segStart = quoteStart;
  while (s.i < s.len) {
    const c = s.char();
    if (!triple && c === C_LF) break;
    if (c === quote) {
      if (!triple) {
        s.i++;
        break;
      }
      if (s.char(1) === quote && s.char(2) === quote) {
        s.i += 3;
        break;
      }
    }
    if (c === C_BSLASH && s.i + 1 < s.len) {
      if (raw) {
        s.i += 2;
        continue;
      }
      const escStart = s.i;
      const escEnd = s.consumeEscape();
      s.emit(segStart, escStart, "syntaxString");
      s.emit(escStart, escEnd, "syntaxEscape");
      segStart = escEnd;
      continue;
    }
    if (fstring && c === C_LBRACE && depth < MAX_INTERP_DEPTH) {
      if (s.char(1) === C_LBRACE) {
        s.emit(segStart, s.i, "syntaxString");
        s.emit(s.i, s.i + 2, "syntaxEscape");
        s.i += 2;
        segStart = s.i;
        continue;
      }
      s.emit(segStart, s.i, "syntaxString");
      s.emit(s.i, s.i + 1, "syntaxOperator");
      s.i++;
      // Scan interpolated expression up to matching '}'
      tokenizePythonInner(s, true, depth + 1);
      if (s.char() === C_RBRACE) {
        s.emit(s.i, s.i + 1, "syntaxOperator");
        s.i++;
      }
      segStart = s.i;
      continue;
    }
    if (fstring && c === C_RBRACE && s.char(1) === C_RBRACE) {
      s.emit(segStart, s.i, "syntaxString");
      s.emit(s.i, s.i + 2, "syntaxEscape");
      s.i += 2;
      segStart = s.i;
      continue;
    }
    s.i++;
  }
  s.emit(segStart, s.i, "syntaxString");
}

function tokenizePythonInner(s: Scanner, stopAtRBrace: boolean, depth: number): void {
  let prevKeyword = "";
  let afterDot = false;
  let braceDepth = 0;

  while (s.i < s.len) {
    const c = s.char();
    if (stopAtRBrace) {
      if (c === C_LBRACE) braceDepth++;
      else if (c === C_RBRACE) {
        if (braceDepth === 0) return;
        braceDepth--;
      }
    }
    if (isWhitespace(c)) {
      s.i++;
      continue;
    }
    if (c === C_HASH) {
      s.skipLineComment();
      prevKeyword = "";
      afterDot = false;
      continue;
    }
    if (c === C_AT && s.atLineStart()) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && (isIdentPart(s.char()) || s.char() === C_DOT)) s.i++;
      s.emit(start, s.i, "syntaxType");
      prevKeyword = "";
      afterDot = false;
      continue;
    }
    // Prefixed strings: r"...", f"...", rb'...', etc.
    if (isAlpha(c)) {
      const p2 = s.text.slice(s.i, s.i + 2);
      const p1 = s.text[s.i] ?? "";
      const q2 = s.char(2);
      const q1 = s.char(1);
      if (PY_STRING_PREFIXES.has(p2) && (q2 === C_DQUOTE || q2 === C_SQUOTE)) {
        const lower = p2.toLowerCase();
        scanPythonString(s, 2, lower.includes("r"), lower.includes("f"), depth);
        prevKeyword = "";
        afterDot = false;
        continue;
      }
      if (PY_STRING_PREFIXES.has(p1) && (q1 === C_DQUOTE || q1 === C_SQUOTE)) {
        const lower = p1.toLowerCase();
        scanPythonString(s, 1, lower.includes("r"), lower.includes("f"), depth);
        prevKeyword = "";
        afterDot = false;
        continue;
      }
    }
    if (c === C_DQUOTE || c === C_SQUOTE) {
      scanPythonString(s, 0, false, false, depth);
      prevKeyword = "";
      afterDot = false;
      continue;
    }
    if (isDigit(c) || (c === C_DOT && isDigit(s.char(1)))) {
      s.scanNumber("jJ");
      prevKeyword = "";
      afterDot = false;
      continue;
    }
    if (isIdentStart(c)) {
      const [start, word] = s.readIdent();
      const next = s.peekNonSpace();
      if (prevKeyword === "def") {
        s.emit(start, s.i, "syntaxFunction");
      } else if (prevKeyword === "class") {
        s.emit(start, s.i, "syntaxType");
      } else if (PY_KEYWORDS.has(word)) {
        s.emit(start, s.i, "syntaxKeyword");
        prevKeyword = word === "def" || word === "class" ? word : "";
        afterDot = false;
        continue;
      } else if (PY_CONSTANTS.has(word)) {
        s.emit(start, s.i, "syntaxNumber");
      } else if (afterDot) {
        s.emit(start, s.i, next === C_LPAREN ? "syntaxFunction" : "syntaxProperty");
      } else if (PY_TYPES.has(word)) {
        s.emit(start, s.i, "syntaxType");
      } else if (next === C_LPAREN) {
        s.emit(start, s.i, isPascal(word) ? "syntaxType" : "syntaxFunction");
      } else if (isPascal(word)) {
        s.emit(start, s.i, "syntaxType");
      } else if (isAllCaps(word)) {
        s.emit(start, s.i, "syntaxNumber");
      }
      prevKeyword = "";
      afterDot = false;
      continue;
    }
    if (c === C_DOT) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      afterDot = true;
      prevKeyword = "";
      continue;
    }
    if (
      c === C_LPAREN ||
      c === C_RPAREN ||
      c === C_LBRACK ||
      c === C_RBRACK ||
      c === C_LBRACE ||
      c === C_RBRACE ||
      c === 44 /* , */ ||
      c === C_SEMI ||
      (c === C_COLON && s.char(1) !== C_EQ)
    ) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      prevKeyword = "";
      afterDot = false;
      continue;
    }
    if ("+-*/%=!<>&|^~@:".includes(s.text[s.i] ?? "")) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && "=>*/&|<".includes(s.text[s.i] ?? "") && s.i - start < 3) s.i++;
      s.emit(start, s.i, "syntaxOperator");
      prevKeyword = "";
      afterDot = false;
      continue;
    }
    s.i++;
    prevKeyword = "";
    afterDot = false;
  }
}

function tokenizePython(text: string): TokenSpan[] {
  const s = new Scanner(text);
  tokenizePythonInner(s, false, 0);
  return s.spans;
}

// ---------------------------------------------------------------------------------------------
// 3. Shell (sh / bash / zsh)

const SH_KEYWORDS = new Set([
  "if",
  "then",
  "else",
  "elif",
  "fi",
  "case",
  "esac",
  "for",
  "select",
  "while",
  "until",
  "do",
  "done",
  "in",
  "function",
  "time",
  "coproc",
  "return",
  "exit",
  "break",
  "continue",
  "export",
  "local",
  "readonly",
  "declare",
  "typeset",
  "unset",
  "shift",
  "trap",
  "eval",
  "exec",
  "source",
  "set",
  "shopt",
]);

/** Keywords after which the next word starts a command again. */
const SH_COMMAND_KEYWORDS = words("if then else elif while until do coproc");

/** Keywords whose words may be `NAME=value` assignments. */
const SH_DECLARE_KEYWORDS = words("export local readonly declare typeset");

/** Commands that run the word after them as a command: `sudo make`, `env A=1 cmd`. */
const SH_PREFIXES = words("sudo doas env command builtin nohup");

const SH_SPECIAL_VAR = new Set(["?", "$", "!", "#", "@", "*", "-", "0"]);

/** Characters that end an unquoted shell word. */
const SH_WORD_END = "\t\n\r ;|&()<>\"'$`\\";

const isShWordEnd = (c: number) =>
  Number.isNaN(c) || (c < 128 && SH_WORD_END.includes(String.fromCharCode(c)));

/**
 * Where the scanner is in a simple command: at its first word, among its arguments, after a
 * keyword that declares variables, after a prefix such as `sudo`, after `time` (whose flags take
 * no value), in a `case` pattern, or after `function`.
 */
type ShState = "command" | "args" | "declare" | "prefix" | "time" | "pattern" | "funcName";

/** No closing character: the commands run to the end of the text. */
const SH_NO_CLOSER = -1;

function scanShellVariable(s: Scanner, depth = 0): void {
  const start = s.i;
  const next = s.char(1);
  if (next === C_LBRACE) {
    s.emit(start, start + 2, "syntaxOperator");
    s.i += 2;
    let braceDepth = 1;
    const varStart = s.i;
    while (s.i < s.len && isIdentPart(s.char())) s.i++;
    if (s.i > varStart) s.emit(varStart, s.i, "syntaxProperty");
    while (s.i < s.len && braceDepth > 0) {
      const c = s.char();
      if (c === C_LBRACE) {
        braceDepth++;
        s.i++;
      } else if (c === C_RBRACE) {
        braceDepth--;
        if (braceDepth === 0) {
          s.emit(s.i, s.i + 1, "syntaxOperator");
          s.i++;
          break;
        }
        s.i++;
      } else if (c === C_DOLLAR && depth < MAX_INTERP_DEPTH) {
        scanShellVariable(s, depth + 1);
      } else if (c === C_DQUOTE && depth < MAX_INTERP_DEPTH) {
        scanShellDoubleQuote(s, depth + 1);
      } else if (c === C_SQUOTE) {
        s.scanQuotedString(C_SQUOTE, { multiline: true, escapes: false });
      } else {
        s.i++;
      }
    }
    return;
  }
  if (next === C_LPAREN) {
    const arith = s.char(2) === C_LPAREN;
    if (!arith && depth < MAX_INTERP_DEPTH) {
      s.emit(start, start + 2, "syntaxOperator");
      s.i += 2;
      scanShellCommands(s, depth + 1, C_RPAREN);
      if (s.char() === C_RPAREN) {
        s.emit(s.i, s.i + 1, "syntaxOperator");
        s.i++;
      }
      return;
    }
    const openLen = arith ? 3 : 2;
    s.emit(start, start + openLen, "syntaxOperator");
    s.i += openLen;
    scanShellBalanced(s, depth, arith ? 2 : 1);
    return;
  }
  if (next === C_SQUOTE) {
    // ANSI-C string $'...'
    s.emit(start, start + 1, "syntaxString");
    s.i++;
    s.scanQuotedString(C_SQUOTE, { multiline: true, escapes: true });
    return;
  }
  if (isIdentStart(next)) {
    s.emit(start, start + 1, "syntaxOperator");
    s.i++;
    const nameStart = s.i;
    while (s.i < s.len && isIdentPart(s.char())) s.i++;
    s.emit(nameStart, s.i, "syntaxProperty");
    return;
  }
  if (isDigit(next) || SH_SPECIAL_VAR.has(s.text[s.i + 1] ?? "")) {
    s.emit(start, start + 1, "syntaxOperator");
    s.emit(start + 1, start + 2, "syntaxProperty");
    s.i += 2;
    return;
  }
  s.i++;
}

/**
 * Scans arithmetic up to the `)` that closes `parenDepth` open parentheses, consuming it; after
 * an opening `((`, a closing `))` is one operator like it.
 */
function scanShellBalanced(s: Scanner, depth: number, parenDepth: number): void {
  let open = parenDepth;
  while (s.i < s.len && open > 0) {
    const c = s.char();
    if (c === C_LPAREN) {
      open++;
      s.i++;
    } else if (c === C_RPAREN && open === 2 && parenDepth === 2 && s.char(1) === C_RPAREN) {
      s.emit(s.i, s.i + 2, "syntaxOperator");
      s.i += 2;
      break;
    } else if (c === C_RPAREN) {
      open--;
      if (open === 0) {
        s.emit(s.i, s.i + 1, "syntaxOperator");
        s.i++;
        break;
      }
      s.i++;
    } else if (c === C_DOLLAR && depth < MAX_INTERP_DEPTH) {
      scanShellVariable(s, depth + 1);
    } else if (c === C_DQUOTE && depth < MAX_INTERP_DEPTH) {
      scanShellDoubleQuote(s, depth + 1);
    } else if (c === C_SQUOTE) {
      s.scanQuotedString(C_SQUOTE, { multiline: true, escapes: false });
    } else if (isDigit(c)) {
      s.scanNumber();
    } else {
      s.i++;
    }
  }
}

function scanShellDoubleQuote(s: Scanner, depth = 0): void {
  let segStart = s.i;
  s.i++; // opening "
  while (s.i < s.len) {
    const c = s.char();
    if (c === C_DQUOTE) {
      s.i++;
      break;
    }
    if (c === C_BSLASH && s.i + 1 < s.len) {
      s.emit(segStart, s.i, "syntaxString");
      s.emit(s.i, s.i + 2, "syntaxEscape");
      s.i += 2;
      segStart = s.i;
      continue;
    }
    if (c === C_DOLLAR && depth < MAX_INTERP_DEPTH) {
      const next = s.char(1);
      if (
        next === C_LBRACE ||
        next === C_LPAREN ||
        isIdentStart(next) ||
        isDigit(next) ||
        SH_SPECIAL_VAR.has(s.text[s.i + 1] ?? "")
      ) {
        s.emit(segStart, s.i, "syntaxString");
        scanShellVariable(s, depth + 1);
        segStart = s.i;
        continue;
      }
    }
    s.i++;
  }
  s.emit(segStart, s.i, "syntaxString");
}

/** Scans a backquoted command substitution, its inside as commands. */
function scanShellBackquote(s: Scanner, depth: number): void {
  if (depth >= MAX_INTERP_DEPTH) {
    s.scanQuotedString(C_BTICK, { multiline: true, escapes: true });
    return;
  }
  s.emit(s.i, s.i + 1, "syntaxOperator");
  s.i++;
  scanShellCommands(s, depth + 1, C_BTICK);
  if (s.char() === C_BTICK) {
    s.emit(s.i, s.i + 1, "syntaxOperator");
    s.i++;
  }
}

/** Scans the value after `NAME=`: one word, or an array in parentheses. */
function scanShellAssignValue(s: Scanner, depth: number, closer: number): void {
  if (s.char() === C_LPAREN) {
    s.emit(s.i, s.i + 1, "syntaxPunctuation");
    s.i++;
    while (s.i < s.len && s.char() !== C_RPAREN) {
      const c = s.char();
      const prev = s.text.charCodeAt(s.i - 1);
      if (c === C_HASH && (isWhitespace(prev) || prev === C_LPAREN)) s.skipLineComment();
      else if (c === C_DQUOTE) scanShellDoubleQuote(s, depth);
      else if (c === C_SQUOTE) s.scanQuotedString(C_SQUOTE, { multiline: true, escapes: false });
      else if (c === C_DOLLAR) scanShellVariable(s, depth);
      else if (c === C_BTICK) scanShellBackquote(s, depth);
      else if (c === C_BSLASH && s.i + 1 < s.len) {
        s.emit(s.i, s.i + 2, "syntaxEscape");
        s.i += 2;
      } else s.i++;
    }
    if (s.char() === C_RPAREN) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
    }
    return;
  }
  const start = s.i;
  let plain = true;
  while (s.i < s.len) {
    const c = s.char();
    if (c === closer || isWhitespace(c) || (c < 128 && ";|&()<>".includes(s.text[s.i] ?? ""))) {
      break;
    }
    if (c === C_DQUOTE) scanShellDoubleQuote(s, depth);
    else if (c === C_SQUOTE) s.scanQuotedString(C_SQUOTE, { multiline: true, escapes: false });
    else if (c === C_DOLLAR) scanShellVariable(s, depth);
    else if (c === C_BTICK) scanShellBackquote(s, depth);
    else if (c === C_BSLASH && s.i + 1 < s.len) {
      s.emit(s.i, s.i + 2, "syntaxEscape");
      s.i += 2;
    } else {
      s.i++;
      continue;
    }
    plain = false;
  }
  if (plain && /^(?:\d+|true|false)$/.test(s.text.slice(start, s.i))) {
    s.emit(start, s.i, "syntaxNumber");
  }
}

/** Consumes the `()` after a function's name, spaces allowed, if it is there. */
function scanShellFuncParens(s: Scanner): boolean {
  let open = s.i;
  while (open < s.len && isSpace(s.text.charCodeAt(open))) open++;
  if (s.text.charCodeAt(open) !== C_LPAREN) return false;
  let close = open + 1;
  while (close < s.len && isSpace(s.text.charCodeAt(close))) close++;
  if (s.text.charCodeAt(close) !== C_RPAREN) return false;
  s.emit(open, open + 1, "syntaxPunctuation");
  s.emit(close, close + 1, "syntaxPunctuation");
  s.i = close + 1;
  return true;
}

/** True when the character before `at` lets a word start there. */
function shWordStartsAt(text: string, at: number): boolean {
  if (at === 0) return true;
  const prev = text.charCodeAt(at - 1);
  return (
    isWhitespace(prev) ||
    prev === C_SEMI ||
    prev === 124 /* | */ ||
    prev === C_AMP ||
    prev === C_LPAREN
  );
}

/**
 * Scans shell commands from `s.i` until `closer` (left for the caller) or the end of the text;
 * `$(...)` and backquotes scan their inside with it too.
 */
function scanShellCommands(s: Scanner, depth: number, closer: number): void {
  const text = s.text;
  let state: ShState = "command";
  let expectIn: "for" | "case" | null = null;
  let caseDepth = 0;
  let parens = 0;
  let pendingHeredoc: { delimiter: string; stripTabs: boolean } | null = null;
  const afterWord = () => {
    if (state === "command" || state === "prefix" || state === "time" || state === "funcName") {
      state = "args";
    }
  };

  while (s.i < s.len) {
    const c = s.char();
    if (c === closer && (closer === C_BTICK || (parens === 0 && state !== "pattern"))) return;
    if (c === C_LF) {
      s.i++;
      if (state !== "pattern") state = "command";
      expectIn = null;
      if (pendingHeredoc !== null) {
        const { delimiter, stripTabs } = pendingHeredoc;
        pendingHeredoc = null;
        const bodyStart = s.i;
        let closed = false;
        while (s.i < s.len) {
          const lineStart = s.i;
          let lineEnd = text.indexOf("\n", s.i);
          if (lineEnd < 0) lineEnd = s.len;
          const rawLine = text.slice(lineStart, lineEnd);
          const check = stripTabs ? rawLine.replace(/^\t+/, "") : rawLine;
          if (check === delimiter) {
            s.emit(bodyStart, lineStart, "syntaxString");
            s.emit(lineStart, lineEnd, "syntaxKeyword");
            s.i = lineEnd < s.len ? lineEnd + 1 : lineEnd;
            closed = true;
            break;
          }
          s.i = lineEnd < s.len ? lineEnd + 1 : lineEnd;
        }
        if (!closed && bodyStart < s.len) {
          s.emit(bodyStart, s.len, "syntaxString");
        }
      }
      continue;
    }
    if (isSpace(c) || c === C_CR) {
      s.i++;
      continue;
    }
    // Comment: '#' when at start or preceded by whitespace / shell delimiter
    if (
      c === C_HASH &&
      (s.i === 0 || isWhitespace(text.charCodeAt(s.i - 1)) || ";|&({".includes(text[s.i - 1] ?? ""))
    ) {
      s.skipLineComment();
      continue;
    }
    if (c === C_SQUOTE) {
      s.scanQuotedString(C_SQUOTE, { multiline: true, escapes: false });
      afterWord();
      continue;
    }
    if (c === C_DQUOTE) {
      scanShellDoubleQuote(s, depth);
      afterWord();
      continue;
    }
    if (c === C_BTICK) {
      scanShellBackquote(s, depth);
      afterWord();
      continue;
    }
    if (c === C_DOLLAR) {
      scanShellVariable(s, depth);
      afterWord();
      continue;
    }
    // Heredoc operator: <<EOF, <<-EOF, <<'EOF', <<"EOF"
    if (c === C_LT && s.char(1) === C_LT && s.char(2) !== C_LT) {
      const opStart = s.i;
      s.i += 2;
      const stripTabs = s.char() === C_MINUS;
      if (stripTabs) s.i++;
      s.emit(opStart, s.i, "syntaxOperator");
      while (s.i < s.len && isSpace(s.char())) s.i++;
      const delimStart = s.i;
      let quote = 0;
      if (s.char() === C_SQUOTE || s.char() === C_DQUOTE) {
        quote = s.char();
        s.i++;
      }
      const nameStart = s.i;
      while (
        s.i < s.len &&
        (quote !== 0
          ? s.char() !== quote
          : !isWhitespace(s.char()) && !";|&()<>".includes(text[s.i] ?? ""))
      ) {
        s.i++;
      }
      const delimiter = text.slice(nameStart, s.i);
      if (quote !== 0 && s.char() === quote) s.i++;
      if (delimiter.length > 0) {
        s.emit(delimStart, s.i, "syntaxKeyword");
        pendingHeredoc = { delimiter, stripTabs };
      }
      afterWord();
      continue;
    }
    // Command separators and operators
    if (c === C_SEMI) {
      const start = s.i;
      s.i++;
      if (s.char() === C_SEMI) {
        s.i++;
        if (s.char() === C_AMP) s.i++;
      } else if (s.char() === C_AMP && caseDepth > 0) {
        s.i++;
      }
      s.emit(start, s.i, "syntaxPunctuation");
      state = s.i - start > 1 && caseDepth > 0 ? "pattern" : "command";
      expectIn = null;
      continue;
    }
    if (c === 124 /* | */ || c === C_AMP) {
      const start = s.i;
      s.i++;
      if (s.char() === c || (c === 124 && s.char() === C_AMP)) s.i++;
      s.emit(start, s.i, "syntaxOperator");
      if (!(state === "pattern" && c === 124 && s.i - start === 1)) state = "command";
      expectIn = null;
      continue;
    }
    if (c === C_LPAREN && s.char(1) === C_LPAREN) {
      s.emit(s.i, s.i + 2, "syntaxOperator");
      s.i += 2;
      scanShellBalanced(s, depth, 2);
      afterWord();
      continue;
    }
    if (c === C_LPAREN || c === C_RPAREN) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      if (state === "pattern") {
        if (c === C_RPAREN) state = "command";
      } else if (c === C_LPAREN) {
        parens++;
        state = "command";
      } else {
        if (parens > 0) parens--;
        state = "args";
      }
      continue;
    }
    if ((c === C_LBRACE || c === C_RBRACE) && state === "command") {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      if (c === C_RBRACE) state = "args";
      continue;
    }
    if (c === C_LBRACK || c === C_RBRACK) {
      const start = s.i;
      s.i++;
      if (s.char() === c) s.i++;
      s.emit(start, s.i, "syntaxOperator");
      afterWord();
      continue;
    }
    if (c === 33 /* ! */ && state === "command" && (s.i + 1 >= s.len || isWhitespace(s.char(1)))) {
      s.emit(s.i, s.i + 1, "syntaxOperator");
      s.i++;
      continue;
    }
    if (c === C_GT || c === C_LT || c === C_EQ || c === 33 /* ! */) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && ">=<!~&".includes(text[s.i] ?? "") && s.i - start < 3) s.i++;
      s.emit(start, s.i, "syntaxOperator");
      afterWord();
      continue;
    }
    // Standalone number, negative ones included
    if (isDigit(c) || (c === C_MINUS && isDigit(s.char(1)) && shWordStartsAt(text, s.i))) {
      const start = s.i;
      let k = c === C_MINUS ? s.i + 1 : s.i;
      while (k < s.len && isDigit(text.charCodeAt(k))) k++;
      if (text.charCodeAt(k) === C_DOT && isDigit(text.charCodeAt(k + 1))) {
        k++;
        while (k < s.len && isDigit(text.charCodeAt(k))) k++;
      }
      const after = text.charCodeAt(k);
      if (k === s.len || isWhitespace(after) || ";|&()<>]}+-*/,".includes(text[k] ?? "")) {
        s.i = k;
        s.emit(start, s.i, "syntaxNumber");
        afterWord();
        continue;
      }
    }
    // Flags: -f, -rf, --json, --dry-run; not `-` or `--` alone
    if (
      c === C_MINUS &&
      (state === "args" || state === "declare" || state === "prefix" || state === "time") &&
      shWordStartsAt(text, s.i) &&
      (isAlpha(s.char(1)) || (s.char(1) === C_MINUS && isAlpha(s.char(2))))
    ) {
      const start = s.i;
      s.i += 2;
      while (s.i < s.len && (isIdentPart(s.char()) || s.char() === C_MINUS)) s.i++;
      s.emit(start, s.i, "syntaxParameter");
      if (state === "prefix") state = "args";
      continue;
    }
    if (c === C_BSLASH && s.i + 1 < s.len) {
      s.emit(s.i, s.i + 2, "syntaxEscape");
      s.i += 2;
      continue;
    }
    // A word: a command, keyword, assignment, function name or plain argument
    if (state === "time") state = "command";
    const start = s.i;
    if (isIdentStart(c)) {
      s.readIdent();
      const assigns = state === "command" || state === "prefix" || state === "declare";
      const plusEq = s.char() === C_PLUS && s.char(1) === C_EQ;
      if (assigns && (s.char() === C_EQ || plusEq)) {
        s.emit(start, s.i, "syntaxProperty");
        const opLen = plusEq ? 2 : 1;
        s.emit(s.i, s.i + opLen, "syntaxOperator");
        s.i += opLen;
        scanShellAssignValue(s, depth, closer);
        continue;
      }
    }
    while (s.i < s.len && !isShWordEnd(s.char()) && s.char() !== closer) s.i++;
    if (s.i === start) {
      s.i++;
      continue;
    }
    const word = text.slice(start, s.i);
    if (state === "funcName") {
      s.emit(start, s.i, "syntaxFunction");
      scanShellFuncParens(s);
      state = "command";
      continue;
    }
    if (state === "pattern") {
      if (word === "esac") {
        s.emit(start, s.i, "syntaxKeyword");
        if (caseDepth > 0) caseDepth--;
        state = "args";
      }
      continue;
    }
    if (word === "true" || word === "false") {
      s.emit(start, s.i, "syntaxNumber");
      afterWord();
      continue;
    }
    if (state === "args" || state === "declare") {
      if (word === "in" && expectIn !== null) {
        s.emit(start, s.i, "syntaxKeyword");
        if (expectIn === "case") {
          caseDepth++;
          state = "pattern";
        }
        expectIn = null;
      }
      continue;
    }
    if (c === C_MINUS) {
      state = "args";
      continue;
    }
    if (state === "command" && SH_KEYWORDS.has(word)) {
      s.emit(start, s.i, "syntaxKeyword");
      if (SH_COMMAND_KEYWORDS.has(word)) state = "command";
      else if (SH_DECLARE_KEYWORDS.has(word)) state = "declare";
      else if (word === "exec") state = "prefix";
      else if (word === "time") state = "time";
      else if (word === "function") state = "funcName";
      else {
        state = "args";
        if (word === "for" || word === "select") expectIn = "for";
        else if (word === "case") expectIn = "case";
        else if (word === "esac" && caseDepth > 0) caseDepth--;
      }
      continue;
    }
    s.emit(start, s.i, "syntaxFunction");
    if (state === "command" && scanShellFuncParens(s)) continue;
    state = SH_PREFIXES.has(word) ? "prefix" : "args";
  }
}

function tokenizeSh(text: string): TokenSpan[] {
  const s = new Scanner(text);
  scanShellCommands(s, 0, SH_NO_CLOSER);
  return s.spans;
}

// ---------------------------------------------------------------------------------------------
// 4. CSS

const CSS_VALUE_KEYWORDS = new Set([
  "auto",
  "none",
  "inherit",
  "initial",
  "unset",
  "revert",
  "normal",
  "bold",
  "bolder",
  "lighter",
  "italic",
  "oblique",
  "block",
  "inline",
  "inline-block",
  "flex",
  "inline-flex",
  "grid",
  "inline-grid",
  "contents",
  "relative",
  "absolute",
  "fixed",
  "sticky",
  "static",
  "solid",
  "dashed",
  "dotted",
  "double",
  "hidden",
  "visible",
  "scroll",
  "clip",
  "center",
  "left",
  "right",
  "top",
  "bottom",
  "start",
  "end",
  "stretch",
  "baseline",
  "space-between",
  "space-around",
  "space-evenly",
  "row",
  "column",
  "row-reverse",
  "column-reverse",
  "wrap",
  "nowrap",
  "transparent",
  "currentColor",
  "pointer",
  "default",
  "border-box",
  "content-box",
  "contain",
  "cover",
  "ease",
  "ease-in",
  "ease-out",
  "ease-in-out",
  "linear",
  "infinite",
  "and",
  "not",
  "only",
  "or",
]);

const isCssIdent = (c: number) => isIdentPart(c) || c === C_MINUS;

/** True when `:` at `at` opens a pseudo-class/element (`::before`, `:hover`) rather than a property value. */
function isCssPseudoColon(text: string, at: number): boolean {
  const next = text.charCodeAt(at + 1);
  if (next === C_COLON) return true;
  if (!isAlpha(next) && next !== C_MINUS) return false;
  const limit = Math.min(text.length, at + 256);
  for (let k = at + 1; k < limit; k++) {
    const c = text.charCodeAt(k);
    if (c === C_LBRACE) return true;
    if (c === C_SEMI || c === C_RBRACE) return false;
  }
  return false;
}

function tokenizeCss(text: string): TokenSpan[] {
  const s = new Scanner(text);
  let braceDepth = 0;
  let inValue = false;

  while (s.i < s.len) {
    const c = s.char();
    if (isWhitespace(c)) {
      s.i++;
      continue;
    }
    if (c === C_SLASH && s.char(1) === C_STAR) {
      s.skipBlockComment(2, "*/");
      continue;
    }
    if (c === C_DQUOTE || c === C_SQUOTE) {
      s.scanQuotedString(c);
      continue;
    }
    if (c === C_LBRACE) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      braceDepth++;
      inValue = false;
      continue;
    }
    if (c === C_RBRACE) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      braceDepth = Math.max(0, braceDepth - 1);
      inValue = false;
      continue;
    }
    if (c === C_SEMI) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      inValue = false;
      continue;
    }
    if (c === C_COLON) {
      // Pseudo-element ::before or pseudo-class :hover outside a property value
      if (!inValue && isCssPseudoColon(text, s.i)) {
        const start = s.i;
        s.i++;
        if (s.char() === C_COLON) s.i++;
        if (isAlpha(s.char()) || s.char() === C_MINUS) {
          while (s.i < s.len && isCssIdent(s.char())) s.i++;
          s.emit(start, s.i, "syntaxKeyword");
          continue;
        }
        s.emit(start, s.i, "syntaxPunctuation");
        continue;
      }
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      if (braceDepth > 0) inValue = true;
      continue;
    }
    if (c === C_AT) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && isCssIdent(s.char())) s.i++;
      s.emit(start, s.i, "syntaxKeyword");
      continue;
    }
    // !important
    if (c === 33 /* ! */ && isAlpha(s.char(1))) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && isCssIdent(s.char())) s.i++;
      s.emit(start, s.i, "syntaxKeyword");
      continue;
    }
    // Hex colour in value, or ID selector outside block
    if (c === C_HASH) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && isCssIdent(s.char())) s.i++;
      s.emit(start, s.i, inValue ? "syntaxNumber" : "syntaxFunction");
      continue;
    }
    // Class selector .foo outside block
    if (
      c === C_DOT &&
      !inValue &&
      (isAlpha(s.char(1)) || s.char(1) === C_MINUS || s.char(1) === C_UNDERSCORE)
    ) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      const start = s.i;
      while (s.i < s.len && isCssIdent(s.char())) s.i++;
      s.emit(start, s.i, "syntaxProperty");
      continue;
    }
    // Numbers with optional units (px, rem, %, deg, ms, fr, etc.)
    if (
      isDigit(c) ||
      (c === C_DOT && isDigit(s.char(1))) ||
      (c === C_MINUS && (isDigit(s.char(1)) || (s.char(1) === C_DOT && isDigit(s.char(2)))))
    ) {
      const start = s.i;
      if (c === C_MINUS) s.i++;
      while (s.i < s.len && isDigit(s.char())) s.i++;
      if (s.char() === C_DOT && isDigit(s.char(1))) {
        s.i++;
        while (s.i < s.len && isDigit(s.char())) s.i++;
      }
      if (s.char() === 37 /* % */) {
        s.i++;
      } else if (isAlpha(s.char())) {
        while (s.i < s.len && isAlpha(s.char())) s.i++;
      }
      s.emit(start, s.i, "syntaxNumber");
      continue;
    }
    // Custom property --foo or identifier
    if (
      isAlpha(c) ||
      c === C_UNDERSCORE ||
      (c === C_MINUS && (isAlpha(s.char(1)) || s.char(1) === C_MINUS))
    ) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && isCssIdent(s.char())) s.i++;
      const word = text.slice(start, s.i);
      if (s.char() === C_LPAREN) {
        s.emit(start, s.i, "syntaxFunction");
      } else if (word.startsWith("--")) {
        s.emit(start, s.i, "syntaxProperty");
      } else if (braceDepth > 0 && !inValue) {
        // Check if this is actually a nested selector followed by '{' or property followed by ':'
        const next = s.peekNonSpace();
        s.emit(start, s.i, next === C_COLON ? "syntaxProperty" : "syntaxType");
      } else if (inValue) {
        if (CSS_VALUE_KEYWORDS.has(word)) s.emit(start, s.i, "syntaxKeyword");
      } else {
        s.emit(start, s.i, "syntaxType");
      }
      continue;
    }
    if (c === C_LPAREN || c === C_RPAREN || c === C_LBRACK || c === C_RBRACK || c === 44 /* , */) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      continue;
    }
    if (
      c === C_GT ||
      c === C_PLUS ||
      c === 126 /* ~ */ ||
      c === C_STAR ||
      c === C_EQ ||
      c === C_SLASH
    ) {
      s.emit(s.i, s.i + 1, "syntaxOperator");
      s.i++;
      continue;
    }
    s.i++;
  }
  return s.spans;
}

// ---------------------------------------------------------------------------------------------
// 5. HTML & 6. XML

const isMarkupNameChar = (c: number) =>
  isIdentPart(c) || c === C_MINUS || c === C_COLON || c === C_DOT;

function scanMarkupEntities(s: Scanner, from: number, to: number, baseToken?: ColourToken): void {
  let seg = from;
  let k = from;
  while (k < to) {
    if (s.text.charCodeAt(k) === C_AMP) {
      let e = k + 1;
      if (e < to && s.text.charCodeAt(e) === C_HASH) {
        e++;
        if (e < to && (s.text.charCodeAt(e) === 120 || s.text.charCodeAt(e) === 88)) {
          e++;
          while (e < to && isHex(s.text.charCodeAt(e))) e++;
        } else {
          while (e < to && isDigit(s.text.charCodeAt(e))) e++;
        }
      } else {
        while (e < to && (isAlpha(s.text.charCodeAt(e)) || isDigit(s.text.charCodeAt(e)))) e++;
      }
      if (e > k + 1 && e < to && s.text.charCodeAt(e) === C_SEMI) {
        if (baseToken !== undefined) s.emit(seg, k, baseToken);
        s.emit(k, e + 1, "syntaxEscape");
        k = e + 1;
        seg = k;
        continue;
      }
    }
    k++;
  }
  if (baseToken !== undefined) s.emit(seg, to, baseToken);
}

/** Finds the next `</tagName` (case-insensitive, followed by whitespace, `/` or `>`), or `text.length`. */
function findCloseTag(text: string, from: number, tagName: string): number {
  const n = tagName.length;
  for (let i = from; i + n + 2 <= text.length; i++) {
    if (text.charCodeAt(i) !== C_LT || text.charCodeAt(i + 1) !== C_SLASH) continue;
    let matched = true;
    for (let j = 0; j < n; j++) {
      let c = text.charCodeAt(i + 2 + j);
      if (c >= C_A && c <= C_Z) c += 32;
      if (c !== tagName.charCodeAt(j)) {
        matched = false;
        break;
      }
    }
    if (!matched) continue;
    const after = text.charCodeAt(i + 2 + n);
    if (isWhitespace(after) || after === C_SLASH || after === C_GT) return i;
  }
  return text.length;
}

function tokenizeMarkup(text: string, isHtml: boolean): TokenSpan[] {
  const s = new Scanner(text);
  while (s.i < s.len) {
    const c = s.char();
    if (c === C_LT) {
      // Comment <!-- ... -->
      if (s.startsWith("<!--")) {
        s.skipBlockComment(4, "-->");
        continue;
      }
      // CDATA <![CDATA[ ... ]]>
      if (s.startsWith("<![CDATA[")) {
        s.emit(s.i, s.i + 9, "syntaxKeyword");
        s.i += 9;
        const end = text.indexOf("]]>", s.i);
        if (end < 0) {
          s.emit(s.i, s.len, "syntaxString");
          s.i = s.len;
        } else {
          s.emit(s.i, end, "syntaxString");
          s.emit(end, end + 3, "syntaxKeyword");
          s.i = end + 3;
        }
        continue;
      }
      // Processing instruction <?xml ... ?>
      if (s.char(1) === C_QMARK) {
        const piStart = s.i;
        s.i += 2;
        while (s.i < s.len && isMarkupNameChar(s.char())) s.i++;
        s.emit(piStart, s.i, "syntaxKeyword");
        scanTagAttributes(s, true);
        continue;
      }
      // Declaration <!DOCTYPE ...>
      if (s.char(1) === 33 /* ! */) {
        const start = s.i;
        s.i += 2;
        while (s.i < s.len && isMarkupNameChar(s.char())) s.i++;
        s.emit(start, s.i, "syntaxKeyword");
        while (s.i < s.len && s.char() !== C_GT) {
          if (s.char() === C_DQUOTE || s.char() === C_SQUOTE) {
            s.scanQuotedString(s.char(), { multiline: true, escapes: false });
          } else if (isAlpha(s.char())) {
            const wStart = s.i;
            while (s.i < s.len && isMarkupNameChar(s.char())) s.i++;
            s.emit(wStart, s.i, "syntaxType");
          } else {
            s.i++;
          }
        }
        if (s.char() === C_GT) {
          s.emit(s.i, s.i + 1, "syntaxPunctuation");
          s.i++;
        }
        continue;
      }
      // Opening or closing tag
      const closing = s.char(1) === C_SLASH;
      const nameOffset = closing ? 2 : 1;
      if (isAlpha(s.char(nameOffset)) || s.char(nameOffset) === C_UNDERSCORE) {
        s.emit(s.i, s.i + nameOffset, "syntaxPunctuation");
        s.i += nameOffset;
        const nameStart = s.i;
        while (s.i < s.len && isMarkupNameChar(s.char())) s.i++;
        const tagName = text.slice(nameStart, s.i).toLowerCase();
        s.emit(nameStart, s.i, "syntaxType");
        const selfClosed = scanTagAttributes(s, false);

        // Raw text inside HTML <style> or <script>
        if (isHtml && !closing && !selfClosed && (tagName === "style" || tagName === "script")) {
          const bodyEnd = findCloseTag(text, s.i, tagName);
          if (tagName === "style" && bodyEnd > s.i) {
            const offset = s.i;
            for (const span of tokenizeCss(text.slice(offset, bodyEnd))) {
              s.emit(offset + span.start, offset + span.end, span.token);
            }
          }
          s.i = bodyEnd;
        }
        continue;
      }
    }
    if (c === C_AMP) {
      const start = s.i;
      let end = s.i + 1;
      while (
        end < s.len &&
        end - start <= 16 &&
        text.charCodeAt(end) !== C_SEMI &&
        !isWhitespace(text.charCodeAt(end))
      ) {
        end++;
      }
      if (end < s.len && text.charCodeAt(end) === C_SEMI) {
        scanMarkupEntities(s, start, end + 1);
        s.i = end + 1;
        continue;
      }
    }
    s.i++;
  }
  return s.spans;
}

/** Scans tag attributes until `>` / `/>` / `?>`. Returns true if self-closing. */
function scanTagAttributes(s: Scanner, isPi: boolean): boolean {
  while (s.i < s.len) {
    const c = s.char();
    if (isWhitespace(c)) {
      s.i++;
      continue;
    }
    if (isPi && c === C_QMARK && s.char(1) === C_GT) {
      s.emit(s.i, s.i + 2, "syntaxKeyword");
      s.i += 2;
      return true;
    }
    if (!isPi && c === C_SLASH && s.char(1) === C_GT) {
      s.emit(s.i, s.i + 2, "syntaxPunctuation");
      s.i += 2;
      return true;
    }
    if (c === C_GT) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      return false;
    }
    if (isAlpha(c) || c === C_UNDERSCORE || c === C_COLON) {
      const attrStart = s.i;
      while (s.i < s.len && isMarkupNameChar(s.char())) s.i++;
      s.emit(attrStart, s.i, "syntaxProperty");
      while (s.i < s.len && isWhitespace(s.char())) s.i++;
      if (s.char() === C_EQ) {
        s.emit(s.i, s.i + 1, "syntaxOperator");
        s.i++;
        while (s.i < s.len && isWhitespace(s.char())) s.i++;
        const q = s.char();
        if (q === C_DQUOTE || q === C_SQUOTE) {
          const valStart = s.i;
          s.i++;
          while (s.i < s.len && s.char() !== q) s.i++;
          if (s.i < s.len) s.i++;
          scanMarkupEntities(s, valStart, s.i, "syntaxString");
        } else {
          const valStart = s.i;
          while (
            s.i < s.len &&
            !isWhitespace(s.char()) &&
            s.char() !== C_GT &&
            !(s.char() === C_SLASH && s.char(1) === C_GT)
          ) {
            s.i++;
          }
          s.emit(valStart, s.i, "syntaxString");
        }
      }
      continue;
    }
    s.i++;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// 7. C# & 8. Java (C-family languages with their own keywords, strings and annotations)

const CSHARP_KEYWORDS = new Set([
  "abstract",
  "as",
  "async",
  "await",
  "base",
  "break",
  "case",
  "catch",
  "checked",
  "class",
  "const",
  "continue",
  "default",
  "delegate",
  "do",
  "else",
  "enum",
  "event",
  "explicit",
  "extern",
  "finally",
  "fixed",
  "for",
  "foreach",
  "from",
  "get",
  "global",
  "goto",
  "group",
  "if",
  "implicit",
  "in",
  "init",
  "interface",
  "internal",
  "into",
  "is",
  "join",
  "let",
  "lock",
  "nameof",
  "namespace",
  "new",
  "notnull",
  "operator",
  "orderby",
  "out",
  "override",
  "params",
  "partial",
  "private",
  "protected",
  "public",
  "readonly",
  "record",
  "ref",
  "required",
  "return",
  "scoped",
  "sealed",
  "select",
  "set",
  "sizeof",
  "stackalloc",
  "static",
  "struct",
  "switch",
  "this",
  "throw",
  "try",
  "typeof",
  "unchecked",
  "unmanaged",
  "unsafe",
  "using",
  "value",
  "var",
  "virtual",
  "volatile",
  "when",
  "where",
  "while",
  "with",
  "yield",
]);

const CSHARP_TYPES = new Set([
  "bool",
  "byte",
  "sbyte",
  "char",
  "decimal",
  "double",
  "float",
  "int",
  "uint",
  "nint",
  "nuint",
  "long",
  "ulong",
  "object",
  "short",
  "ushort",
  "string",
  "void",
  "dynamic",
]);

const CSHARP_TYPE_DECL = new Set(["class", "struct", "interface", "enum", "record", "new"]);

const JAVA_KEYWORDS = new Set([
  "abstract",
  "assert",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "default",
  "do",
  "else",
  "enum",
  "exports",
  "extends",
  "final",
  "finally",
  "for",
  "goto",
  "if",
  "implements",
  "import",
  "instanceof",
  "interface",
  "module",
  "native",
  "new",
  "open",
  "opens",
  "package",
  "permits",
  "private",
  "protected",
  "provides",
  "public",
  "record",
  "requires",
  "return",
  "sealed",
  "static",
  "strictfp",
  "super",
  "switch",
  "synchronized",
  "this",
  "throw",
  "throws",
  "to",
  "transient",
  "transitive",
  "try",
  "uses",
  "var",
  "volatile",
  "when",
  "while",
  "with",
  "yield",
]);

const JAVA_TYPES = new Set([
  "boolean",
  "byte",
  "char",
  "double",
  "float",
  "int",
  "long",
  "short",
  "void",
]);

const JAVA_TYPE_DECL = new Set([
  "class",
  "interface",
  "enum",
  "record",
  "extends",
  "implements",
  "new",
]);

function scanCSharpInterpolatedString(
  s: Scanner,
  prefixLen: number,
  verbatim: boolean,
  depth: number,
): void {
  let segStart = s.i;
  s.i += prefixLen + 1; // prefix + opening "
  while (s.i < s.len) {
    const c = s.char();
    if (!verbatim && c === C_LF) break;
    if (verbatim && c === C_DQUOTE && s.char(1) === C_DQUOTE) {
      s.emit(segStart, s.i, "syntaxString");
      s.emit(s.i, s.i + 2, "syntaxEscape");
      s.i += 2;
      segStart = s.i;
      continue;
    }
    if (c === C_DQUOTE) {
      s.i++;
      break;
    }
    if (!verbatim && c === C_BSLASH && s.i + 1 < s.len) {
      const escStart = s.i;
      const escEnd = s.consumeEscape();
      s.emit(segStart, escStart, "syntaxString");
      s.emit(escStart, escEnd, "syntaxEscape");
      segStart = escEnd;
      continue;
    }
    if (c === C_LBRACE && depth < MAX_INTERP_DEPTH) {
      if (s.char(1) === C_LBRACE) {
        s.emit(segStart, s.i, "syntaxString");
        s.emit(s.i, s.i + 2, "syntaxEscape");
        s.i += 2;
        segStart = s.i;
        continue;
      }
      s.emit(segStart, s.i, "syntaxString");
      s.emit(s.i, s.i + 1, "syntaxOperator");
      s.i++;
      tokenizeCSharpInner(s, true, depth + 1);
      if (s.char() === C_RBRACE) {
        s.emit(s.i, s.i + 1, "syntaxOperator");
        s.i++;
      }
      segStart = s.i;
      continue;
    }
    if (c === C_RBRACE && s.char(1) === C_RBRACE) {
      s.emit(segStart, s.i, "syntaxString");
      s.emit(s.i, s.i + 2, "syntaxEscape");
      s.i += 2;
      segStart = s.i;
      continue;
    }
    s.i++;
  }
  s.emit(segStart, s.i, "syntaxString");
}

function scanTripleDoubleQuote(s: Scanner): void {
  let segStart = s.i;
  s.i += 3;
  while (s.i < s.len) {
    if (s.startsWith('"""')) {
      s.i += 3;
      break;
    }
    if (s.char() === C_BSLASH && s.i + 1 < s.len) {
      const escStart = s.i;
      const escEnd = s.consumeEscape();
      s.emit(segStart, escStart, "syntaxString");
      s.emit(escStart, escEnd, "syntaxEscape");
      segStart = escEnd;
      continue;
    }
    s.i++;
  }
  s.emit(segStart, s.i, "syntaxString");
}

function tokenizeCSharpInner(s: Scanner, stopAtRBrace: boolean, depth: number): void {
  let expectType = false;
  let afterDot = false;
  let braceDepth = 0;

  while (s.i < s.len) {
    const c = s.char();
    if (stopAtRBrace) {
      if (c === C_LBRACE) braceDepth++;
      else if (c === C_RBRACE) {
        if (braceDepth === 0) return;
        braceDepth--;
      }
    }
    if (isWhitespace(c)) {
      s.i++;
      continue;
    }
    if (c === C_SLASH && s.char(1) === C_SLASH) {
      s.skipLineComment();
      continue;
    }
    if (c === C_SLASH && s.char(1) === C_STAR) {
      s.skipBlockComment(2, "*/");
      continue;
    }
    // Preprocessor directive (#if, #region, #nullable, etc.)
    if (c === C_HASH && s.atLineStart()) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && isSpace(s.char())) s.i++;
      while (s.i < s.len && isIdentPart(s.char())) s.i++;
      s.emit(start, s.i, "syntaxKeyword");
      expectType = false;
      afterDot = false;
      continue;
    }
    // Verbatim / interpolated strings: $@"...", @$"...", $"...", @"..."
    if (
      (c === C_DOLLAR && s.char(1) === C_AT && s.char(2) === C_DQUOTE) ||
      (c === C_AT && s.char(1) === C_DOLLAR && s.char(2) === C_DQUOTE)
    ) {
      scanCSharpInterpolatedString(s, 2, true, depth);
      expectType = false;
      afterDot = false;
      continue;
    }
    if (c === C_DOLLAR && s.char(1) === C_DQUOTE) {
      scanCSharpInterpolatedString(s, 1, false, depth);
      expectType = false;
      afterDot = false;
      continue;
    }
    if (c === C_AT && s.char(1) === C_DQUOTE) {
      s.emit(s.i, s.i + 1, "syntaxString");
      s.i++;
      s.scanQuotedString(C_DQUOTE, { multiline: true, escapes: false, doubleQuoteEscape: true });
      expectType = false;
      afterDot = false;
      continue;
    }
    if (c === C_DQUOTE && s.char(1) === C_DQUOTE && s.char(2) === C_DQUOTE) {
      scanTripleDoubleQuote(s);
      expectType = false;
      afterDot = false;
      continue;
    }
    if (c === C_DQUOTE || c === C_SQUOTE) {
      s.scanQuotedString(c);
      expectType = false;
      afterDot = false;
      continue;
    }
    // Verbatim identifier @class
    if (c === C_AT && isIdentStart(s.char(1))) {
      s.i++;
      s.readIdent();
      expectType = false;
      afterDot = false;
      continue;
    }
    if (isDigit(c) || (c === C_DOT && isDigit(s.char(1)))) {
      s.scanNumber("uUlLfFdDmM");
      expectType = false;
      afterDot = false;
      continue;
    }
    if (isIdentStart(c)) {
      const [start, word] = s.readIdent();
      const next = s.peekNonSpace();
      if (CSHARP_KEYWORDS.has(word)) {
        s.emit(start, s.i, "syntaxKeyword");
        expectType = CSHARP_TYPE_DECL.has(word);
        afterDot = false;
        continue;
      }
      if (word === "true" || word === "false" || word === "null") {
        s.emit(start, s.i, "syntaxNumber");
      } else if (CSHARP_TYPES.has(word) || expectType) {
        s.emit(start, s.i, "syntaxType");
      } else if (next === C_LPAREN) {
        s.emit(start, s.i, "syntaxFunction");
      } else if (afterDot) {
        s.emit(start, s.i, "syntaxProperty");
      } else if (isPascal(word)) {
        s.emit(start, s.i, "syntaxType");
      } else if (isAllCaps(word)) {
        s.emit(start, s.i, "syntaxNumber");
      }
      expectType = false;
      afterDot = false;
      continue;
    }
    if (c === C_DOT) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      afterDot = true;
      expectType = false;
      continue;
    }
    if (
      c === C_LPAREN ||
      c === C_RPAREN ||
      c === C_LBRACK ||
      c === C_RBRACK ||
      c === C_LBRACE ||
      c === C_RBRACE ||
      c === C_SEMI ||
      c === 44 /* , */ ||
      (c === C_COLON && s.char(1) !== C_COLON)
    ) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      expectType = false;
      afterDot = false;
      continue;
    }
    if ("+-*/%=!<>&|^~?:".includes(s.text[s.i] ?? "")) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && "=>+-&|?:<".includes(s.text[s.i] ?? "") && s.i - start < 3) s.i++;
      s.emit(start, s.i, "syntaxOperator");
      expectType = false;
      afterDot = false;
      continue;
    }
    s.i++;
    expectType = false;
    afterDot = false;
  }
}

function tokenizeCSharp(text: string): TokenSpan[] {
  const s = new Scanner(text);
  tokenizeCSharpInner(s, false, 0);
  return s.spans;
}

function tokenizeJava(text: string): TokenSpan[] {
  const s = new Scanner(text);
  let expectType = false;
  let afterDot = false;

  while (s.i < s.len) {
    const c = s.char();
    if (isWhitespace(c)) {
      s.i++;
      continue;
    }
    if (c === C_SLASH && s.char(1) === C_SLASH) {
      s.skipLineComment();
      continue;
    }
    if (c === C_SLASH && s.char(1) === C_STAR) {
      s.skipBlockComment(2, "*/");
      continue;
    }
    // Annotation @Override, @SuppressWarnings
    if (c === C_AT && isIdentStart(s.char(1))) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && (isIdentPart(s.char()) || s.char() === C_DOT)) s.i++;
      s.emit(start, s.i, "syntaxType");
      expectType = false;
      afterDot = false;
      continue;
    }
    // Java text blocks """..."""
    if (c === C_DQUOTE && s.char(1) === C_DQUOTE && s.char(2) === C_DQUOTE) {
      scanTripleDoubleQuote(s);
      expectType = false;
      afterDot = false;
      continue;
    }
    if (c === C_DQUOTE || c === C_SQUOTE) {
      s.scanQuotedString(c);
      expectType = false;
      afterDot = false;
      continue;
    }
    if (isDigit(c) || (c === C_DOT && isDigit(s.char(1)))) {
      s.scanNumber("lLfFdD");
      expectType = false;
      afterDot = false;
      continue;
    }
    if (isIdentStart(c)) {
      const [start, word] = s.readIdent();
      const next = s.peekNonSpace();
      if (JAVA_KEYWORDS.has(word)) {
        s.emit(start, s.i, "syntaxKeyword");
        expectType = JAVA_TYPE_DECL.has(word);
        afterDot = false;
        continue;
      }
      if (word === "true" || word === "false" || word === "null") {
        s.emit(start, s.i, "syntaxNumber");
      } else if (JAVA_TYPES.has(word) || expectType) {
        s.emit(start, s.i, "syntaxType");
      } else if (next === C_LPAREN) {
        s.emit(start, s.i, "syntaxFunction");
      } else if (afterDot) {
        s.emit(
          start,
          s.i,
          isPascal(word) ? "syntaxType" : isAllCaps(word) ? "syntaxNumber" : "syntaxProperty",
        );
      } else if (isPascal(word)) {
        s.emit(start, s.i, "syntaxType");
      } else if (isAllCaps(word)) {
        s.emit(start, s.i, "syntaxNumber");
      }
      expectType = false;
      afterDot = false;
      continue;
    }
    if (c === C_DOT) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      afterDot = true;
      expectType = false;
      continue;
    }
    if (
      c === C_LPAREN ||
      c === C_RPAREN ||
      c === C_LBRACK ||
      c === C_RBRACK ||
      c === C_LBRACE ||
      c === C_RBRACE ||
      c === C_SEMI ||
      c === 44 /* , */ ||
      (c === C_COLON && s.char(1) !== C_COLON)
    ) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      expectType = false;
      afterDot = false;
      continue;
    }
    if ("+-*/%=!<>&|^~?:".includes(text[s.i] ?? "")) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && "=>+-&|:<".includes(text[s.i] ?? "") && s.i - start < 3) s.i++;
      s.emit(start, s.i, "syntaxOperator");
      expectType = false;
      afterDot = false;
      continue;
    }
    s.i++;
    expectType = false;
    afterDot = false;
  }
  return s.spans;
}

// ---------------------------------------------------------------------------------------------
// 9. Lua

const LUA_KEYWORDS = new Set([
  "and",
  "break",
  "do",
  "else",
  "elseif",
  "end",
  "for",
  "function",
  "goto",
  "if",
  "in",
  "local",
  "not",
  "or",
  "repeat",
  "return",
  "then",
  "until",
  "while",
  "self",
]);

const LUA_STDLIBS = new Set(["table", "string", "math", "io", "os", "coroutine", "debug", "utf8"]);

/** If `s.text` at `at` starts with `[=*[`, returns the number of `=` characters, else -1. */
function luaLongBracketLevel(text: string, at: number): number {
  if (text.charCodeAt(at) !== C_LBRACK) return -1;
  let k = at + 1;
  while (k < text.length && text.charCodeAt(k) === C_EQ) k++;
  return text.charCodeAt(k) === C_LBRACK ? k - at - 1 : -1;
}

function scanLuaLongBracket(s: Scanner, level: number, token: ColourToken, start: number): void {
  const close = `]${"=".repeat(level)}]`;
  s.i += level + 2;
  const end = s.text.indexOf(close, s.i);
  s.i = end < 0 ? s.len : end + close.length;
  s.emit(start, s.i, token);
}

function tokenizeLua(text: string): TokenSpan[] {
  const s = new Scanner(text);
  let afterFunction = false;
  let afterMember = false;

  while (s.i < s.len) {
    const c = s.char();
    if (isWhitespace(c)) {
      s.i++;
      continue;
    }
    // Comments: --[[ ... ]] or -- ...
    if (c === C_MINUS && s.char(1) === C_MINUS) {
      const start = s.i;
      const level = luaLongBracketLevel(text, s.i + 2);
      if (level >= 0) {
        s.i += 2;
        scanLuaLongBracket(s, level, "syntaxComment", start);
      } else {
        s.skipLineComment();
      }
      continue;
    }
    // Long bracket string [[ ... ]] or [=[ ... ]=]
    if (c === C_LBRACK) {
      const level = luaLongBracketLevel(text, s.i);
      if (level >= 0) {
        scanLuaLongBracket(s, level, "syntaxString", s.i);
        afterFunction = false;
        afterMember = false;
        continue;
      }
    }
    if (c === C_DQUOTE || c === C_SQUOTE) {
      s.scanQuotedString(c);
      afterFunction = false;
      afterMember = false;
      continue;
    }
    if (isDigit(c) || (c === C_DOT && isDigit(s.char(1)))) {
      s.scanNumber();
      afterFunction = false;
      afterMember = false;
      continue;
    }
    // Labels ::name::
    if (c === C_COLON && s.char(1) === C_COLON) {
      s.emit(s.i, s.i + 2, "syntaxPunctuation");
      s.i += 2;
      if (isIdentStart(s.char())) {
        const [start] = s.readIdent();
        s.emit(start, s.i, "syntaxProperty");
        if (s.char() === C_COLON && s.char(1) === C_COLON) {
          s.emit(s.i, s.i + 2, "syntaxPunctuation");
          s.i += 2;
        }
      }
      afterFunction = false;
      afterMember = false;
      continue;
    }
    if (isIdentStart(c)) {
      const [start, word] = s.readIdent();
      const next = s.peekNonSpace();
      const isCall =
        next === C_LPAREN || next === C_DQUOTE || next === C_SQUOTE || next === C_LBRACE;
      if (LUA_KEYWORDS.has(word)) {
        s.emit(start, s.i, "syntaxKeyword");
        afterFunction = word === "function";
        afterMember = false;
        continue;
      }
      if (word === "true" || word === "false" || word === "nil") {
        s.emit(start, s.i, "syntaxNumber");
      } else if (afterFunction && next !== C_DOT && next !== C_COLON) {
        s.emit(start, s.i, "syntaxFunction");
        afterFunction = false;
        afterMember = false;
        continue;
      } else if (isCall) {
        s.emit(start, s.i, "syntaxFunction");
      } else if (afterMember) {
        s.emit(start, s.i, "syntaxProperty");
      } else if (LUA_STDLIBS.has(word) && next === C_DOT) {
        s.emit(start, s.i, "syntaxType");
      }
      afterMember = false;
      if (next !== C_DOT && next !== C_COLON) afterFunction = false;
      continue;
    }
    // Concat / varargs `..`, `...`
    if (c === C_DOT && s.char(1) === C_DOT) {
      const start = s.i;
      s.i += s.char(2) === C_DOT ? 3 : 2;
      s.emit(start, s.i, "syntaxOperator");
      afterFunction = false;
      afterMember = false;
      continue;
    }
    if (c === C_DOT || c === C_COLON) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      afterMember = true;
      continue;
    }
    if (
      c === C_LPAREN ||
      c === C_RPAREN ||
      c === C_LBRACK ||
      c === C_RBRACK ||
      c === C_LBRACE ||
      c === C_RBRACE ||
      c === C_SEMI ||
      c === 44 /* , */
    ) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      afterFunction = false;
      afterMember = false;
      continue;
    }
    if ("+-*/%^#&~|=<>".includes(text[s.i] ?? "")) {
      const start = s.i;
      s.i++;
      if (s.i < s.len && "=/<>".includes(text[s.i] ?? "")) s.i++;
      s.emit(start, s.i, "syntaxOperator");
      afterFunction = false;
      afterMember = false;
      continue;
    }
    s.i++;
    afterFunction = false;
    afterMember = false;
  }
  return s.spans;
}

// ---------------------------------------------------------------------------------------------
// 10. PHP

const PHP_KEYWORDS = new Set([
  "abstract",
  "and",
  "array",
  "as",
  "break",
  "callable",
  "case",
  "catch",
  "class",
  "clone",
  "const",
  "continue",
  "declare",
  "default",
  "die",
  "do",
  "echo",
  "else",
  "elseif",
  "empty",
  "enddeclare",
  "endfor",
  "endforeach",
  "endif",
  "endswitch",
  "endwhile",
  "enum",
  "eval",
  "exit",
  "extends",
  "final",
  "finally",
  "fn",
  "for",
  "foreach",
  "from",
  "function",
  "global",
  "goto",
  "if",
  "implements",
  "include",
  "include_once",
  "instanceof",
  "insteadof",
  "interface",
  "isset",
  "list",
  "match",
  "namespace",
  "new",
  "or",
  "parent",
  "print",
  "private",
  "protected",
  "public",
  "readonly",
  "require",
  "require_once",
  "return",
  "self",
  "static",
  "switch",
  "throw",
  "trait",
  "try",
  "unset",
  "use",
  "var",
  "while",
  "xor",
  "yield",
]);

const PHP_TYPES = new Set([
  "int",
  "float",
  "string",
  "bool",
  "void",
  "never",
  "mixed",
  "object",
  "iterable",
]);

const PHP_TYPE_DECL = new Set([
  "class",
  "interface",
  "trait",
  "enum",
  "extends",
  "implements",
  "new",
]);

function scanPhpDoubleQuote(s: Scanner): void {
  let segStart = s.i;
  s.i++; // opening "
  while (s.i < s.len) {
    const c = s.char();
    if (c === C_DQUOTE) {
      s.i++;
      break;
    }
    if (c === C_BSLASH && s.i + 1 < s.len) {
      const escStart = s.i;
      const escEnd = s.consumeEscape();
      s.emit(segStart, escStart, "syntaxString");
      s.emit(escStart, escEnd, "syntaxEscape");
      segStart = escEnd;
      continue;
    }
    if (c === C_DOLLAR && isIdentStart(s.char(1))) {
      s.emit(segStart, s.i, "syntaxString");
      const varStart = s.i;
      s.i++;
      while (s.i < s.len && isIdentPart(s.char())) s.i++;
      const name = s.text.slice(varStart, s.i);
      s.emit(varStart, s.i, name === "$this" ? "syntaxKeyword" : "syntaxProperty");
      segStart = s.i;
      continue;
    }
    if (c === C_LBRACE && s.char(1) === C_DOLLAR) {
      s.emit(segStart, s.i, "syntaxString");
      s.emit(s.i, s.i + 1, "syntaxOperator");
      s.i++;
      const varStart = s.i;
      s.i++;
      while (s.i < s.len && isIdentPart(s.char())) s.i++;
      s.emit(varStart, s.i, "syntaxProperty");
      while (s.i < s.len && s.char() !== C_RBRACE && s.char() !== C_DQUOTE) s.i++;
      if (s.char() === C_RBRACE) {
        s.emit(s.i, s.i + 1, "syntaxOperator");
        s.i++;
      }
      segStart = s.i;
      continue;
    }
    s.i++;
  }
  s.emit(segStart, s.i, "syntaxString");
}

function tokenizePhp(text: string): TokenSpan[] {
  const s = new Scanner(text);
  let expectFunc = false;
  let expectType = false;
  let afterMember = false;

  while (s.i < s.len) {
    const c = s.char();
    if (isWhitespace(c)) {
      s.i++;
      continue;
    }
    // PHP open/close tags: <?php, <?=, ?>
    if (c === C_LT && s.char(1) === C_QMARK) {
      const start = s.i;
      if (text.slice(s.i, s.i + 5).toLowerCase() === "<?php") {
        s.i += 5;
      } else if (s.char(2) === C_EQ) {
        s.i += 3;
      } else {
        s.i += 2;
      }
      s.emit(start, s.i, "syntaxKeyword");
      continue;
    }
    if (c === C_QMARK && s.char(1) === C_GT) {
      s.emit(s.i, s.i + 2, "syntaxKeyword");
      s.i += 2;
      continue;
    }
    // Comments: //, /* */, and # (but not PHP 8 attribute #[ )
    if (c === C_SLASH && s.char(1) === C_SLASH) {
      s.skipLineComment();
      continue;
    }
    if (c === C_SLASH && s.char(1) === C_STAR) {
      s.skipBlockComment(2, "*/");
      continue;
    }
    if (c === C_HASH && s.char(1) === C_LBRACK) {
      s.emit(s.i, s.i + 2, "syntaxPunctuation");
      s.i += 2;
      expectType = true;
      continue;
    }
    if (c === C_HASH) {
      s.skipLineComment();
      continue;
    }
    // Heredoc / Nowdoc: <<<EOF or <<<'EOF' or <<<"EOF"
    if (c === C_LT && s.char(1) === C_LT && s.char(2) === C_LT) {
      const opStart = s.i;
      s.i += 3;
      s.emit(opStart, s.i, "syntaxOperator");
      while (s.i < s.len && isSpace(s.char())) s.i++;
      const delimStart = s.i;
      let quote = 0;
      if (s.char() === C_SQUOTE || s.char() === C_DQUOTE) {
        quote = s.char();
        s.i++;
      }
      const nameStart = s.i;
      while (s.i < s.len && isIdentPart(s.char())) s.i++;
      const delimiter = text.slice(nameStart, s.i);
      if (quote !== 0 && s.char() === quote) s.i++;
      s.emit(delimStart, s.i, "syntaxKeyword");
      if (delimiter.length > 0) {
        const nl = text.indexOf("\n", s.i);
        if (nl >= 0) {
          s.i = nl + 1;
          const bodyStart = s.i;
          let closed = false;
          while (s.i < s.len) {
            const lineStart = s.i;
            let lineEnd = text.indexOf("\n", s.i);
            if (lineEnd < 0) lineEnd = s.len;
            const trimmed = text.slice(lineStart, lineEnd).trimStart();
            if (
              trimmed === delimiter ||
              trimmed.startsWith(`${delimiter};`) ||
              trimmed.startsWith(`${delimiter},`)
            ) {
              s.emit(bodyStart, lineStart, "syntaxString");
              const delimPos = lineStart + (text.slice(lineStart, lineEnd).length - trimmed.length);
              s.emit(delimPos, delimPos + delimiter.length, "syntaxKeyword");
              s.i = delimPos + delimiter.length;
              closed = true;
              break;
            }
            s.i = lineEnd < s.len ? lineEnd + 1 : lineEnd;
          }
          if (!closed && bodyStart < s.len) s.emit(bodyStart, s.len, "syntaxString");
        }
      }
      expectFunc = false;
      expectType = false;
      afterMember = false;
      continue;
    }
    if (c === C_SQUOTE) {
      // Single-quoted PHP string: only \\ and \' are escapes
      let segStart = s.i;
      s.i++;
      while (s.i < s.len) {
        const ch = s.char();
        if (ch === C_BSLASH && (s.char(1) === C_SQUOTE || s.char(1) === C_BSLASH)) {
          s.emit(segStart, s.i, "syntaxString");
          s.emit(s.i, s.i + 2, "syntaxEscape");
          s.i += 2;
          segStart = s.i;
          continue;
        }
        if (ch === C_SQUOTE) {
          s.i++;
          break;
        }
        s.i++;
      }
      s.emit(segStart, s.i, "syntaxString");
      expectFunc = false;
      expectType = false;
      afterMember = false;
      continue;
    }
    if (c === C_DQUOTE) {
      scanPhpDoubleQuote(s);
      expectFunc = false;
      expectType = false;
      afterMember = false;
      continue;
    }
    // Variable $name
    if (c === C_DOLLAR && isIdentStart(s.char(1))) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && isIdentPart(s.char())) s.i++;
      const name = text.slice(start, s.i);
      s.emit(start, s.i, name === "$this" ? "syntaxKeyword" : "syntaxProperty");
      expectFunc = false;
      expectType = false;
      afterMember = false;
      continue;
    }
    if (isDigit(c) || (c === C_DOT && isDigit(s.char(1)))) {
      s.scanNumber();
      expectFunc = false;
      expectType = false;
      afterMember = false;
      continue;
    }
    // Member operators: ->, ?->, ::
    if (
      (c === C_MINUS && s.char(1) === C_GT) ||
      (c === C_COLON && s.char(1) === C_COLON) ||
      (c === C_QMARK && s.char(1) === C_MINUS && s.char(2) === C_GT)
    ) {
      const len = c === C_QMARK ? 3 : 2;
      s.emit(s.i, s.i + len, "syntaxOperator");
      s.i += len;
      afterMember = true;
      expectFunc = false;
      expectType = false;
      continue;
    }
    if (isIdentStart(c)) {
      const [start, word] = s.readIdent();
      const lower = word.toLowerCase();
      const next = s.peekNonSpace();
      if (expectFunc) {
        s.emit(start, s.i, "syntaxFunction");
      } else if (expectType) {
        s.emit(start, s.i, "syntaxType");
      } else if (afterMember) {
        s.emit(start, s.i, next === C_LPAREN ? "syntaxFunction" : "syntaxProperty");
      } else if (lower === "true" || lower === "false" || lower === "null") {
        s.emit(start, s.i, "syntaxNumber");
      } else if (PHP_KEYWORDS.has(lower)) {
        s.emit(start, s.i, "syntaxKeyword");
        expectFunc = lower === "function";
        expectType = PHP_TYPE_DECL.has(lower);
        afterMember = false;
        continue;
      } else if (PHP_TYPES.has(lower)) {
        s.emit(start, s.i, "syntaxType");
      } else if (next === C_LPAREN) {
        s.emit(start, s.i, "syntaxFunction");
      } else if (isPascal(word)) {
        s.emit(start, s.i, "syntaxType");
      } else if (isAllCaps(word)) {
        s.emit(start, s.i, "syntaxNumber");
      }
      expectFunc = false;
      expectType = false;
      afterMember = false;
      continue;
    }
    if (
      c === C_LPAREN ||
      c === C_RPAREN ||
      c === C_LBRACK ||
      c === C_RBRACK ||
      c === C_LBRACE ||
      c === C_RBRACE ||
      c === C_SEMI ||
      c === 44 /* , */ ||
      c === C_BSLASH
    ) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      expectFunc = false;
      expectType = false;
      afterMember = false;
      continue;
    }
    if ("+-*/%=!<>&|^~?.:".includes(text[s.i] ?? "")) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && "=>+-*&|?:<".includes(text[s.i] ?? "") && s.i - start < 3) s.i++;
      s.emit(start, s.i, "syntaxOperator");
      expectFunc = false;
      expectType = false;
      afterMember = false;
      continue;
    }
    s.i++;
    expectFunc = false;
    expectType = false;
    afterMember = false;
  }
  return s.spans;
}

// ---------------------------------------------------------------------------------------------
// 11. JavaScript, TypeScript & TSX

const JS_KEYWORDS = words(
  "as async await break case catch class const continue debugger default delete do else export extends finally for from function get if import in instanceof let new of return set static super switch this throw try typeof var void while with yield",
);

const TS_KEYWORDS = words(
  "abstract asserts declare enum implements infer interface is keyof module namespace override private protected public readonly satisfies type",
);

const TS_PRIMITIVE_TYPES = words(
  "any bigint boolean never number object string symbol unknown void",
);

const JS_CONSTANTS = words("true false null undefined NaN Infinity");

const JS_TYPE_DECL = words("class interface type enum extends implements new");

const JS_REGEX_PRECEDING_KW = words(
  "return case throw in instanceof typeof void delete new yield await else do of",
);

const isJsIdentStart = (c: number) => isIdentStart(c) || c === C_DOLLAR;
const isJsIdentPart = (c: number) => isIdentPart(c) || c === C_DOLLAR;

function scanJsTemplate(s: Scanner, ts: boolean, jsx: boolean, depth: number): void {
  let segStart = s.i;
  s.i++; // opening `
  while (s.i < s.len) {
    const c = s.char();
    if (c === C_BTICK) {
      s.i++;
      break;
    }
    if (c === C_BSLASH && s.i + 1 < s.len) {
      const escStart = s.i;
      const escEnd = s.consumeEscape();
      s.emit(segStart, escStart, "syntaxString");
      s.emit(escStart, escEnd, "syntaxEscape");
      segStart = escEnd;
      continue;
    }
    if (c === C_DOLLAR && s.char(1) === C_LBRACE && depth < MAX_INTERP_DEPTH) {
      s.emit(segStart, s.i, "syntaxString");
      s.emit(s.i, s.i + 2, "syntaxOperator");
      s.i += 2;
      tokenizeJsTsInner(s, ts, jsx, true, depth + 1);
      if (s.char() === C_RBRACE) {
        s.emit(s.i, s.i + 1, "syntaxOperator");
        s.i++;
      }
      segStart = s.i;
      continue;
    }
    s.i++;
  }
  s.emit(segStart, s.i, "syntaxString");
}

function scanJsRegex(s: Scanner): boolean {
  // Look ahead to verify a valid single-line regex literal before committing.
  let k = s.i + 1;
  let inClass = false;
  while (k < s.len) {
    const c = s.text.charCodeAt(k);
    if (c === C_LF || c === C_CR) return false;
    if (c === C_BSLASH) {
      k += 2;
      continue;
    }
    if (c === C_LBRACK) inClass = true;
    else if (c === C_RBRACK) inClass = false;
    else if (c === C_SLASH && !inClass) {
      k++;
      while (k < s.len && isAlpha(s.text.charCodeAt(k))) k++;
      s.emit(s.i, k, "syntaxString");
      s.i = k;
      return true;
    }
    k++;
  }
  return false;
}

function scanJsxTag(s: Scanner, ts: boolean, depth: number): boolean {
  // Fragment <> or </>
  if (s.char(1) === C_GT) {
    s.emit(s.i, s.i + 2, "syntaxPunctuation");
    s.i += 2;
    return true;
  }
  if (s.char(1) === C_SLASH && s.char(2) === C_GT) {
    s.emit(s.i, s.i + 3, "syntaxPunctuation");
    s.i += 3;
    return true;
  }
  const closing = s.char(1) === C_SLASH;
  const off = closing ? 2 : 1;
  if (!isAlpha(s.char(off)) && s.char(off) !== C_UNDERSCORE) return false;
  s.emit(s.i, s.i + off, "syntaxPunctuation");
  s.i += off;
  const nameStart = s.i;
  while (s.i < s.len && (isIdentPart(s.char()) || s.char() === C_MINUS || s.char() === C_DOT)) {
    s.i++;
  }
  s.emit(nameStart, s.i, "syntaxType");
  while (s.i < s.len) {
    const c = s.char();
    if (isWhitespace(c)) {
      s.i++;
      continue;
    }
    if (c === C_SLASH && s.char(1) === C_GT) {
      s.emit(s.i, s.i + 2, "syntaxPunctuation");
      s.i += 2;
      return true;
    }
    if (c === C_GT) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      return true;
    }
    if (c === C_LBRACE && depth < MAX_INTERP_DEPTH) {
      s.emit(s.i, s.i + 1, "syntaxOperator");
      s.i++;
      tokenizeJsTsInner(s, ts, true, true, depth + 1);
      if (s.char() === C_RBRACE) {
        s.emit(s.i, s.i + 1, "syntaxOperator");
        s.i++;
      }
      continue;
    }
    if (isAlpha(c) || c === C_UNDERSCORE) {
      const aStart = s.i;
      while (
        s.i < s.len &&
        (isIdentPart(s.char()) || s.char() === C_MINUS || s.char() === C_COLON)
      ) {
        s.i++;
      }
      s.emit(aStart, s.i, "syntaxProperty");
      while (s.i < s.len && isSpace(s.char())) s.i++;
      if (s.char() === C_EQ) {
        s.emit(s.i, s.i + 1, "syntaxOperator");
        s.i++;
        while (s.i < s.len && isSpace(s.char())) s.i++;
        if (s.char() === C_DQUOTE || s.char() === C_SQUOTE) {
          s.scanQuotedString(s.char());
        } else if (s.char() === C_LBRACE && depth < MAX_INTERP_DEPTH) {
          s.emit(s.i, s.i + 1, "syntaxOperator");
          s.i++;
          tokenizeJsTsInner(s, ts, true, true, depth + 1);
          if (s.char() === C_RBRACE) {
            s.emit(s.i, s.i + 1, "syntaxOperator");
            s.i++;
          }
        }
      }
      continue;
    }
    break;
  }
  return true;
}

function tokenizeJsTsInner(
  s: Scanner,
  ts: boolean,
  jsx: boolean,
  stopAtRBrace: boolean,
  depth: number,
): void {
  let expectFunc = false;
  let expectType = false;
  let afterDot = false;
  let canRegex = true;
  let afterJsx = false;
  let braceDepth = 0;

  // Shebang at byte 0
  if (s.i === 0 && s.startsWith("#!")) s.skipLineComment();

  while (s.i < s.len) {
    const c = s.char();
    if (stopAtRBrace) {
      if (c === C_LBRACE) braceDepth++;
      else if (c === C_RBRACE) {
        if (braceDepth === 0) return;
        braceDepth--;
      }
    }
    if (isWhitespace(c)) {
      s.i++;
      continue;
    }
    if (c === C_SLASH && s.char(1) === C_SLASH) {
      s.skipLineComment();
      continue;
    }
    if (c === C_SLASH && s.char(1) === C_STAR) {
      s.skipBlockComment(2, "*/");
      continue;
    }
    if (c === C_SLASH && canRegex && scanJsRegex(s)) {
      canRegex = false;
      expectFunc = false;
      expectType = false;
      afterDot = false;
      continue;
    }
    if (c === C_DQUOTE || c === C_SQUOTE) {
      s.scanQuotedString(c);
      canRegex = false;
      expectFunc = false;
      expectType = false;
      afterDot = false;
      continue;
    }
    if (c === C_BTICK) {
      scanJsTemplate(s, ts, jsx, depth);
      canRegex = false;
      expectFunc = false;
      expectType = false;
      afterDot = false;
      continue;
    }
    if (c === C_AT && isJsIdentStart(s.char(1))) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && (isJsIdentPart(s.char()) || s.char() === C_DOT)) s.i++;
      s.emit(start, s.i, "syntaxType");
      expectFunc = false;
      expectType = false;
      afterDot = false;
      continue;
    }
    if (jsx && c === C_LT && (canRegex || afterJsx || s.char(1) === C_SLASH)) {
      const next = s.char(1);
      if (next === C_SLASH || next === C_GT || isAlpha(next)) {
        if (scanJsxTag(s, ts, depth)) {
          canRegex = false;
          afterJsx = true;
          expectFunc = false;
          expectType = false;
          afterDot = false;
          continue;
        }
      }
    }
    afterJsx = false;
    if (isDigit(c) || (c === C_DOT && isDigit(s.char(1)))) {
      s.scanNumber("n");
      canRegex = false;
      expectFunc = false;
      expectType = false;
      afterDot = false;
      continue;
    }
    if (isJsIdentStart(c)) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && isJsIdentPart(s.char())) s.i++;
      const word = s.text.slice(start, s.i);
      const next = s.peekNonSpace();
      if (expectFunc) {
        s.emit(start, s.i, "syntaxFunction");
        canRegex = false;
      } else if (expectType) {
        s.emit(start, s.i, "syntaxType");
        canRegex = false;
      } else if (afterDot) {
        s.emit(start, s.i, next === C_LPAREN ? "syntaxFunction" : "syntaxProperty");
        canRegex = false;
      } else if (JS_KEYWORDS.has(word) || (ts && TS_KEYWORDS.has(word))) {
        s.emit(start, s.i, "syntaxKeyword");
        expectFunc = word === "function";
        expectType = JS_TYPE_DECL.has(word);
        afterDot = false;
        canRegex = JS_REGEX_PRECEDING_KW.has(word);
        continue;
      } else if (JS_CONSTANTS.has(word)) {
        s.emit(start, s.i, "syntaxNumber");
        canRegex = false;
      } else if (ts && TS_PRIMITIVE_TYPES.has(word)) {
        s.emit(start, s.i, "syntaxType");
        canRegex = false;
      } else if (next === C_LPAREN) {
        s.emit(start, s.i, "syntaxFunction");
        canRegex = false;
      } else if (isPascal(word)) {
        s.emit(start, s.i, "syntaxType");
        canRegex = false;
      } else if (isAllCaps(word)) {
        s.emit(start, s.i, "syntaxNumber");
        canRegex = false;
      } else {
        canRegex = false;
      }
      expectFunc = false;
      expectType = false;
      afterDot = false;
      continue;
    }
    if (c === C_DOT) {
      if (s.char(1) === C_DOT && s.char(2) === C_DOT) {
        s.emit(s.i, s.i + 3, "syntaxOperator");
        s.i += 3;
        canRegex = true;
        afterDot = false;
      } else {
        s.emit(s.i, s.i + 1, "syntaxPunctuation");
        s.i++;
        afterDot = true;
        canRegex = false;
      }
      expectFunc = false;
      expectType = false;
      continue;
    }
    if (
      c === C_LPAREN ||
      c === C_LBRACK ||
      c === C_LBRACE ||
      c === 44 /* , */ ||
      c === C_SEMI ||
      c === C_COLON
    ) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      canRegex = true;
      expectFunc = false;
      expectType = false;
      afterDot = false;
      continue;
    }
    if (c === C_RPAREN || c === C_RBRACK || c === C_RBRACE) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      canRegex = false;
      expectFunc = false;
      expectType = false;
      afterDot = false;
      continue;
    }
    if ("+-*/%=!<>&|^~?".includes(s.text[s.i] ?? "")) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && "=>+-*&|?:<".includes(s.text[s.i] ?? "") && s.i - start < 3) s.i++;
      s.emit(start, s.i, "syntaxOperator");
      const op = s.text.slice(start, s.i);
      canRegex = op !== "++" && op !== "--";
      expectFunc = false;
      expectType = false;
      afterDot = false;
      continue;
    }
    s.i++;
    canRegex = false;
    expectFunc = false;
    expectType = false;
    afterDot = false;
  }
}

function tokenizeJsTs(text: string, ts: boolean, jsx: boolean): TokenSpan[] {
  const s = new Scanner(text);
  tokenizeJsTsInner(s, ts, jsx, false, 0);
  return s.spans;
}

// ---------------------------------------------------------------------------------------------
// 12. Zig

const ZIG_KEYWORDS = words(
  "addrspace align allowzero and anyframe anytype asm async await break callconv catch comptime const continue defer else enum errdefer error export extern fn for if inline linksection noalias noinline nosuspend opaque or orelse packed pub resume return struct suspend switch test threadlocal try union unreachable usingnamespace var volatile while",
);

const ZIG_TYPES = words(
  "void bool noreturn type anyerror anyopaque usize isize c_char c_short c_ushort c_int c_uint c_long c_ulong c_longlong c_ulonglong c_longdouble f16 f32 f64 f80 f128 comptime_int comptime_float",
);

const ZIG_CONSTANTS = words("true false null undefined");

const isZigIntType = (word: string): boolean => {
  if (word.length < 2) return false;
  const first = word.charCodeAt(0);
  if (first !== 105 /* i */ && first !== 117 /* u */) return false;
  for (let k = 1; k < word.length; k++) {
    if (!isDigit(word.charCodeAt(k))) return false;
  }
  return true;
};

function tokenizeZig(text: string): TokenSpan[] {
  const s = new Scanner(text);
  let expectFunc = false;
  let afterDot = false;

  while (s.i < s.len) {
    const c = s.char();
    if (isWhitespace(c)) {
      s.i++;
      continue;
    }
    if (c === C_SLASH && s.char(1) === C_SLASH) {
      s.skipLineComment();
      continue;
    }
    // Multiline string literal: \\... to end of line
    if (c === C_BSLASH && s.char(1) === C_BSLASH) {
      const start = s.i;
      while (s.i < s.len && s.char() !== C_LF) s.i++;
      s.emit(start, s.i, "syntaxString");
      expectFunc = false;
      afterDot = false;
      continue;
    }
    if (c === C_DQUOTE || c === C_SQUOTE) {
      s.scanQuotedString(c);
      expectFunc = false;
      afterDot = false;
      continue;
    }
    // Builtin call: @import, @as, @intCast, etc.
    if (c === C_AT && isIdentStart(s.char(1))) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && isIdentPart(s.char())) s.i++;
      s.emit(start, s.i, "syntaxFunction");
      expectFunc = false;
      afterDot = false;
      continue;
    }
    if (isDigit(c)) {
      s.scanNumber();
      expectFunc = false;
      afterDot = false;
      continue;
    }
    if (isIdentStart(c)) {
      const [start, word] = s.readIdent();
      const next = s.peekNonSpace();
      if (expectFunc) {
        s.emit(start, s.i, "syntaxFunction");
      } else if (ZIG_KEYWORDS.has(word)) {
        s.emit(start, s.i, "syntaxKeyword");
        expectFunc = word === "fn";
        afterDot = false;
        continue;
      } else if (ZIG_CONSTANTS.has(word)) {
        s.emit(start, s.i, "syntaxNumber");
      } else if (ZIG_TYPES.has(word) || isZigIntType(word)) {
        s.emit(start, s.i, "syntaxType");
      } else if (next === C_LPAREN) {
        s.emit(start, s.i, "syntaxFunction");
      } else if (afterDot) {
        s.emit(start, s.i, "syntaxProperty");
      } else if (isPascal(word)) {
        s.emit(start, s.i, "syntaxType");
      }
      expectFunc = false;
      afterDot = false;
      continue;
    }
    if (c === C_DOT) {
      if (s.char(1) === C_DOT) {
        const len = s.char(2) === C_DOT ? 3 : 2;
        s.emit(s.i, s.i + len, "syntaxOperator");
        s.i += len;
        afterDot = false;
      } else {
        s.emit(s.i, s.i + 1, "syntaxPunctuation");
        s.i++;
        afterDot = true;
      }
      expectFunc = false;
      continue;
    }
    if (
      c === C_LPAREN ||
      c === C_RPAREN ||
      c === C_LBRACK ||
      c === C_RBRACK ||
      c === C_LBRACE ||
      c === C_RBRACE ||
      c === C_SEMI ||
      c === 44 /* , */ ||
      c === C_COLON
    ) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      expectFunc = false;
      afterDot = false;
      continue;
    }
    if ("+-*/%=!<>&|^~?".includes(text[s.i] ?? "")) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && "=>+-*%&|<".includes(text[s.i] ?? "") && s.i - start < 3) s.i++;
      s.emit(start, s.i, "syntaxOperator");
      expectFunc = false;
      afterDot = false;
      continue;
    }
    s.i++;
    expectFunc = false;
    afterDot = false;
  }
  return s.spans;
}

// ---------------------------------------------------------------------------------------------
// 13. Markdown

const MD_NESTED_LANGS: Readonly<Record<string, CodeFiletype>> = {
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
  rust: "rust",
  rs: "rust",
  yaml: "yaml",
  yml: "yaml",
  dockerfile: "dockerfile",
  docker: "dockerfile",
  containerfile: "dockerfile",
};

function tokenizeMarkdownInline(s: Scanner, lineStart: number, lineEnd: number): void {
  let k = lineStart;
  while (k < lineEnd) {
    const c = s.text.charCodeAt(k);
    if (c === C_BSLASH && k + 1 < lineEnd) {
      s.emit(k, k + 2, "syntaxEscape");
      k += 2;
      continue;
    }
    // Inline code `...`
    if (c === C_BTICK) {
      const start = k;
      let ticks = 0;
      while (k < lineEnd && s.text.charCodeAt(k) === C_BTICK) {
        ticks++;
        k++;
      }
      const close = "`".repeat(ticks);
      const end = s.text.indexOf(close, k);
      if (end >= 0 && end + ticks <= lineEnd) {
        k = end + ticks;
        s.emit(start, k, "syntaxString");
      } else {
        s.emit(start, start + ticks, "syntaxPunctuation");
      }
      continue;
    }
    // Wiki link [[...]]
    if (c === C_LBRACK && s.text.charCodeAt(k + 1) === C_LBRACK) {
      const end = s.text.indexOf("]]", k + 2);
      if (end >= 0 && end + 2 <= lineEnd) {
        s.emit(k, end + 2, "syntaxLink");
        k = end + 2;
        continue;
      }
    }
    // Standard markdown link [text](url)
    if (c === C_LBRACK) {
      const closeBrack = s.text.indexOf("]", k + 1);
      if (
        closeBrack >= 0 &&
        closeBrack < lineEnd &&
        s.text.charCodeAt(closeBrack + 1) === C_LPAREN
      ) {
        const closeParen = s.text.indexOf(")", closeBrack + 2);
        if (closeParen >= 0 && closeParen < lineEnd) {
          s.emit(k, closeBrack + 1, "syntaxLink");
          s.emit(closeBrack + 1, closeBrack + 2, "syntaxPunctuation");
          s.emit(closeBrack + 2, closeParen, "syntaxLink");
          s.emit(closeParen, closeParen + 1, "syntaxPunctuation");
          k = closeParen + 1;
          continue;
        }
      }
    }
    // Autolink <https://...>
    if (
      c === C_LT &&
      (s.text.startsWith("http://", k + 1) || s.text.startsWith("https://", k + 1))
    ) {
      const end = s.text.indexOf(">", k + 1);
      if (end >= 0 && end < lineEnd) {
        s.emit(k, end + 1, "syntaxLink");
        k = end + 1;
        continue;
      }
    }
    // Bare URL https://... or http://...
    if (
      (s.text.startsWith("https://", k) || s.text.startsWith("http://", k)) &&
      (k === lineStart || isSpace(s.text.charCodeAt(k - 1)))
    ) {
      const start = k;
      while (k < lineEnd && !isWhitespace(s.text.charCodeAt(k))) k++;
      s.emit(start, k, "syntaxLink");
      continue;
    }
    // Emphasis / strong / strike markers: **, __, ~~, *, _
    if (c === C_STAR || c === 126 /* ~ */) {
      const start = k;
      while (k < lineEnd && s.text.charCodeAt(k) === c) k++;
      s.emit(start, k, "syntaxPunctuation");
      continue;
    }
    k++;
  }
}

function tokenizeMarkdown(text: string, depth = 0): TokenSpan[] {
  const s = new Scanner(text);
  let fenceChar = 0;
  let fenceLen = 0;
  let fenceLang: CodeFiletype | undefined;
  let fenceBodyStart = -1;

  while (s.i < s.len) {
    const lineStart = s.i;
    let lineEnd = text.indexOf("\n", lineStart);
    if (lineEnd < 0) lineEnd = s.len;
    const nextLine = lineEnd < s.len ? lineEnd + 1 : lineEnd;

    let lead = lineStart;
    while (lead < lineEnd && lead - lineStart < 3 && text.charCodeAt(lead) === C_SPACE) lead++;

    // Inside a fenced code block
    if (fenceChar !== 0) {
      let fEnd = lead;
      while (fEnd < lineEnd && text.charCodeAt(fEnd) === fenceChar) fEnd++;
      if (fEnd - lead >= fenceLen && text.slice(fEnd, lineEnd).trim().length === 0) {
        if (fenceBodyStart >= 0 && lineStart > fenceBodyStart) {
          if (fenceLang !== undefined && depth < 1) {
            for (const span of tokenizeCodeInner(
              fenceLang,
              text.slice(fenceBodyStart, lineStart),
              depth + 1,
            )) {
              s.emit(fenceBodyStart + span.start, fenceBodyStart + span.end, span.token);
            }
          } else {
            s.emit(fenceBodyStart, lineStart, "syntaxString");
          }
        }
        s.emit(lead, fEnd, "syntaxPunctuation");
        fenceChar = 0;
        fenceLen = 0;
        fenceLang = undefined;
        fenceBodyStart = -1;
      }
      s.i = nextLine;
      continue;
    }

    const first = text.charCodeAt(lead);

    // Fenced code opening: ``` or ~~~
    if (first === C_BTICK || first === 126 /* ~ */) {
      let fEnd = lead;
      while (fEnd < lineEnd && text.charCodeAt(fEnd) === first) fEnd++;
      if (fEnd - lead >= 3) {
        s.emit(lead, fEnd, "syntaxPunctuation");
        const info = text.slice(fEnd, lineEnd).trim();
        const langWord = info.split(/\s+/)[0] ?? "";
        if (langWord.length > 0) {
          const langStart = text.indexOf(langWord, fEnd);
          if (langStart >= 0 && langStart + langWord.length <= lineEnd) {
            s.emit(langStart, langStart + langWord.length, "syntaxType");
          }
        }
        fenceChar = first;
        fenceLen = fEnd - lead;
        const lower = langWord.toLowerCase();
        fenceLang = Object.hasOwn(MD_NESTED_LANGS, lower) ? MD_NESTED_LANGS[lower] : undefined;
        fenceBodyStart = nextLine;
        s.i = nextLine;
        continue;
      }
    }

    // ATX heading: # .. ######
    if (first === C_HASH) {
      let hEnd = lead;
      while (hEnd < lineEnd && text.charCodeAt(hEnd) === C_HASH && hEnd - lead < 6) hEnd++;
      if (hEnd === lineEnd || isSpace(text.charCodeAt(hEnd))) {
        s.emit(lead, lineEnd, "syntaxHeading");
        s.i = nextLine;
        continue;
      }
    }

    // Block quote: >
    if (first === C_GT) {
      s.emit(lead, lineEnd, "syntaxComment");
      s.i = nextLine;
      continue;
    }

    // Hacopa directives: ::: or ::
    if (first === C_COLON && text.charCodeAt(lead + 1) === C_COLON) {
      let dEnd = lead + 2;
      if (text.charCodeAt(dEnd) === C_COLON) dEnd++;
      while (dEnd < lineEnd && isSpace(text.charCodeAt(dEnd))) dEnd++;
      while (
        dEnd < lineEnd &&
        (isIdentPart(text.charCodeAt(dEnd)) || text.charCodeAt(dEnd) === C_MINUS)
      ) {
        dEnd++;
      }
      s.emit(lead, dEnd, "syntaxKeyword");
      s.i = nextLine;
      continue;
    }

    // Thematic break: --- / *** / ___
    const trimmed = text.slice(lead, lineEnd).trim();
    if (
      trimmed.length >= 3 &&
      (trimmed.replace(/[- \t]/g, "") === "" ||
        trimmed.replace(/[* \t]/g, "") === "" ||
        trimmed.replace(/[_ \t]/g, "") === "")
    ) {
      s.emit(lead, lineEnd, "syntaxPunctuation");
      s.i = nextLine;
      continue;
    }

    // Bullet / ordered list marker (+ optional GFM task box)
    let inlineStart = lead;
    let markerPos = lineStart;
    while (markerPos < lineEnd && isSpace(text.charCodeAt(markerPos))) markerPos++;
    const mc = text.charCodeAt(markerPos);
    if (
      (mc === C_MINUS || mc === C_STAR || mc === C_PLUS) &&
      isSpace(text.charCodeAt(markerPos + 1))
    ) {
      s.emit(markerPos, markerPos + 1, "syntaxKeyword");
      inlineStart = markerPos + 2;
      if (
        text.charCodeAt(inlineStart) === C_LBRACK &&
        (text.charCodeAt(inlineStart + 1) === C_SPACE ||
          text.charCodeAt(inlineStart + 1) === 120 /* x */ ||
          text.charCodeAt(inlineStart + 1) === 88) /* X */ &&
        text.charCodeAt(inlineStart + 2) === C_RBRACK
      ) {
        s.emit(inlineStart, inlineStart + 3, "syntaxKeyword");
        inlineStart += 3;
      }
    } else if (isDigit(mc)) {
      let numEnd = markerPos;
      while (numEnd < lineEnd && isDigit(text.charCodeAt(numEnd))) numEnd++;
      if (
        (text.charCodeAt(numEnd) === C_DOT || text.charCodeAt(numEnd) === C_RPAREN) &&
        isSpace(text.charCodeAt(numEnd + 1))
      ) {
        s.emit(markerPos, numEnd + 1, "syntaxKeyword");
        inlineStart = numEnd + 2;
      }
    }

    tokenizeMarkdownInline(s, inlineStart, lineEnd);
    s.i = nextLine;
  }

  // Unclosed fence at EOF
  if (fenceChar !== 0 && fenceBodyStart >= 0 && fenceBodyStart < s.len) {
    if (fenceLang !== undefined && depth < 1) {
      for (const span of tokenizeCodeInner(fenceLang, text.slice(fenceBodyStart), depth + 1)) {
        s.emit(fenceBodyStart + span.start, fenceBodyStart + span.end, span.token);
      }
    } else {
      s.emit(fenceBodyStart, s.len, "syntaxString");
    }
  }
  return s.spans;
}

// ---------------------------------------------------------------------------------------------
// SQL (the standard, with the PostgreSQL, MySQL, SQLite and SQL Server forms people paste)

const SQL_KEYWORDS = words(
  "abort action add after all alter analyze and any array as asc attach autoincrement before begin between by cascade case cast check collate column commit conflict constraint create cross current current_date current_time current_timestamp database declare default deferrable deferred delete desc detach distinct do drop each else end escape except exclusive exists explain fetch filter first following for foreign from full function glob grant group having if ignore ilike immediate in index inner insert instead intersect into is isnull join key language last lateral left like limit match materialized natural no not nothing notnull nulls of offset on only or order outer over partition plan pragma preceding primary procedure range recursive references regexp reindex release rename replace restrict return returning returns revoke right rollback row rows savepoint schema select sequence set similar table temp temporary then ties to transaction trigger truncate unbounded union unique update using vacuum values view virtual when where window with without",
);

const SQL_TYPES = words(
  "bigint bigserial binary bit blob bool boolean bytea char character clob date datetime dec decimal double enum float float4 float8 inet int int2 int4 int8 integer interval json jsonb longtext mediumint mediumtext money nchar numeric nvarchar real serial smallint smallserial text time timestamp timestamptz tinyint tinytext uuid varbinary varchar varying xml year zone",
);

const SQL_CONSTANTS = words("null true false unknown");

/** Keywords after which a name before `(` is a table, not a function call: `INSERT INTO t (a)`. */
const SQL_BEFORE_TABLE = words("exists into on references table");

/** Letters that, directly before a quote, make a string literal: E'..', N'..', X'..', B'..'. */
const isSqlStringPrefix = (c: number) =>
  c === 69 || c === 101 || c === 78 || c === 110 || c === 88 || c === 120 || c === 66 || c === 98;

/** If a PostgreSQL dollar quote (`$$` or `$tag$`) opens at `at`, returns its delimiter. */
function sqlDollarTag(text: string, at: number): string | undefined {
  let k = at + 1;
  if (isIdentStart(text.charCodeAt(k))) {
    while (k < text.length && isIdentPart(text.charCodeAt(k))) k++;
  }
  return text.charCodeAt(k) === C_DOLLAR ? text.slice(at, k + 1) : undefined;
}

function tokenizeSql(text: string): TokenSpan[] {
  const s = new Scanner(text);
  let afterDot = false;
  let afterCast = false;
  let afterTableWord = false;
  // The next `]` and line break at or after the scan, -1 when none is left: kept between `[`s so
  // a line of unclosed ones is read once.
  let nextRbrack = -2;
  let nextLf = -2;

  while (s.i < s.len) {
    const c = s.char();
    if (isWhitespace(c)) {
      s.i++;
      continue;
    }
    if (c === C_MINUS && s.char(1) === C_MINUS) {
      s.skipLineComment();
      continue;
    }
    if (c === C_SLASH && s.char(1) === C_STAR) {
      s.skipBlockComment(2, "*/");
      continue;
    }
    const wasAfterDot = afterDot;
    const wasAfterCast = afterCast;
    const wasAfterTableWord: boolean = afterTableWord;
    afterDot = false;
    afterCast = false;
    afterTableWord = false;

    if (c === C_SQUOTE) {
      s.scanQuotedString(c, { multiline: true, escapes: false, doubleQuoteEscape: true });
      continue;
    }
    if (
      isSqlStringPrefix(c) &&
      s.char(1) === C_SQUOTE &&
      !isIdentPart(s.text.charCodeAt(s.i - 1))
    ) {
      s.emit(s.i, s.i + 1, "syntaxString");
      s.i++;
      const escapes = c === 69 || c === 101;
      s.scanQuotedString(C_SQUOTE, { multiline: true, escapes, doubleQuoteEscape: true });
      continue;
    }
    // Quoted identifiers stay plain, but are skipped whole so nothing inside reads as a keyword.
    if (c === C_DQUOTE || c === C_BTICK) {
      s.i++;
      while (s.i < s.len) {
        const q = s.char();
        s.i++;
        if (q !== c) continue;
        if (s.char() !== c) break;
        s.i++;
      }
      continue;
    }
    if (c === C_LBRACK && isIdentStart(s.char(1))) {
      if (nextRbrack !== -1 && nextRbrack < s.i) nextRbrack = text.indexOf("]", s.i);
      if (nextLf !== -1 && nextLf < s.i) nextLf = text.indexOf("\n", s.i);
      if (nextRbrack > 0 && (nextLf < 0 || nextRbrack < nextLf)) {
        s.i = nextRbrack + 1;
        continue;
      }
    }
    if (c === C_DOLLAR) {
      const tag = sqlDollarTag(text, s.i);
      if (tag !== undefined) {
        const start = s.i;
        const end = text.indexOf(tag, s.i + tag.length);
        s.i = end < 0 ? s.len : end + tag.length;
        s.emit(start, s.i, "syntaxString");
        continue;
      }
      if (isDigit(s.char(1))) {
        const start = s.i;
        s.i++;
        while (s.i < s.len && isDigit(s.char())) s.i++;
        s.emit(start, s.i, "syntaxEscape");
        continue;
      }
    }
    // Bind parameters: ?, ?1, :name, @name, and MySQL's @@system variables.
    if (
      c === C_QMARK ||
      ((c === C_COLON || c === C_AT) && s.char(1) !== C_COLON && isIdentStart(s.char(1))) ||
      (c === C_AT && s.char(1) === C_AT && isIdentStart(s.char(2)))
    ) {
      const start = s.i;
      s.i += c === C_AT && s.char(1) === C_AT ? 2 : 1;
      while (s.i < s.len && isIdentPart(s.char())) s.i++;
      s.emit(start, s.i, "syntaxEscape");
      continue;
    }
    if (isDigit(c) || (c === C_DOT && isDigit(s.char(1)))) {
      s.scanNumber();
      continue;
    }
    if (isIdentStart(c)) {
      const [start, word] = s.readIdent();
      const lower = word.toLowerCase();
      const next = s.peekNonSpace();
      if (wasAfterDot) {
        const call = next === C_LPAREN && !wasAfterTableWord;
        s.emit(start, s.i, call ? "syntaxFunction" : "syntaxProperty");
      } else if (wasAfterCast || SQL_TYPES.has(lower)) {
        s.emit(start, s.i, "syntaxType");
      } else if (SQL_CONSTANTS.has(lower)) {
        s.emit(start, s.i, "syntaxNumber");
      } else if (SQL_KEYWORDS.has(lower)) {
        s.emit(start, s.i, "syntaxKeyword");
        afterTableWord = SQL_BEFORE_TABLE.has(lower);
      } else if (!wasAfterTableWord && next === C_LPAREN) {
        s.emit(start, s.i, "syntaxFunction");
      }
      if (next === C_DOT && !SQL_KEYWORDS.has(lower)) afterTableWord = wasAfterTableWord;
      continue;
    }
    if (c === C_COLON && s.char(1) === C_COLON) {
      s.emit(s.i, s.i + 2, "syntaxOperator");
      s.i += 2;
      afterCast = true;
      continue;
    }
    if (c === C_DOT) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      afterDot = true;
      afterTableWord = wasAfterTableWord;
      continue;
    }
    if (c === C_LPAREN || c === C_RPAREN || c === C_SEMI || c === 44 /* , */) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      continue;
    }
    if ("=<>!|+-*/%&^~#@".includes(text[s.i] ?? "")) {
      const start = s.i;
      s.i++;
      // `?` and `@` start a bind parameter, so `x=?` and `x=@v` keep theirs.
      while (s.i < s.len && s.i - start < 3 && "=<>|&#~".includes(text[s.i] ?? "")) s.i++;
      s.emit(start, s.i, "syntaxOperator");
      continue;
    }
    s.i++;
  }
  return s.spans;
}

// ---------------------------------------------------------------------------------------------
// Diff (unified, as git and diff -u write it)

const DIFF_HUNK = /@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/y;
const DIFF_HEADERS = [
  "diff ",
  "index ",
  "--- ",
  "+++ ",
  "old mode ",
  "new mode ",
  "deleted file mode ",
  "new file mode ",
  "copy from ",
  "copy to ",
  "rename from ",
  "rename to ",
  "similarity index ",
  "dissimilarity index ",
  "Binary files ",
];

function tokenizeDiff(text: string): TokenSpan[] {
  const s = new Scanner(text);
  // Lines left in a hunk whose header gives its sizes. Inside one, `--- x` is a deleted line, not a
  // file header; a hunk without sizes, as hand-written diffs often have, falls back to the prefixes.
  let oldLeft = 0;
  let newLeft = 0;
  while (s.i < s.len) {
    const start = s.i;
    const nl = text.indexOf("\n", start);
    const next = nl < 0 ? s.len : nl + 1;
    let end = nl < 0 ? s.len : nl;
    if (end > start && text.charCodeAt(end - 1) === C_CR) end--;
    const c = text.charCodeAt(start);
    if (oldLeft > 0 || newLeft > 0) {
      if (c === C_PLUS) {
        s.emit(start, end, "syntaxInserted");
        newLeft--;
      } else if (c === C_MINUS) {
        s.emit(start, end, "syntaxDeleted");
        oldLeft--;
      } else if (c === C_BSLASH) {
        s.emit(start, end, "syntaxComment");
      } else if (c === C_SPACE || start === end) {
        oldLeft--;
        newLeft--;
      } else {
        oldLeft = 0;
        newLeft = 0;
        continue;
      }
      if (oldLeft < 0) oldLeft = 0;
      if (newLeft < 0) newLeft = 0;
    } else if (c === C_AT && text.startsWith("@@", start)) {
      DIFF_HUNK.lastIndex = start;
      const hunk = DIFF_HUNK.exec(text);
      if (hunk !== null) {
        oldLeft = hunk[1] === undefined ? 1 : Number(hunk[1]);
        newLeft = hunk[2] === undefined ? 1 : Number(hunk[2]);
        s.emit(start, DIFF_HUNK.lastIndex, "syntaxKeyword");
      } else {
        const close = text.lastIndexOf("@@", end - 2);
        s.emit(start, close >= start + 2 ? close + 2 : end, "syntaxKeyword");
      }
    } else if (DIFF_HEADERS.some((h) => text.startsWith(h, start))) {
      s.emit(start, end, "syntaxHeading");
    } else if (c === C_PLUS) {
      s.emit(start, end, "syntaxInserted");
    } else if (c === C_MINUS) {
      s.emit(start, end, "syntaxDeleted");
    } else if (c === C_BSLASH) {
      s.emit(start, end, "syntaxComment");
    }
    s.i = next;
  }
  return s.spans;
}

// ---------------------------------------------------------------------------------------------
// Rust

const RUST_KEYWORDS = words(
  "as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self static struct super trait type unsafe use where while yield",
);

const RUST_TYPES = words(
  "Self bool char f32 f64 i8 i16 i32 i64 i128 isize str u8 u16 u32 u64 u128 usize",
);

const RUST_TYPE_DECL = words("enum struct trait type union");

/** The letters that may stand before a quote: `b".."`, `c".."`, `r".."`, `br#".."#`. */
const RUST_STRING_PREFIXES = words("b c r br cr");

const RUST_NUMBER_SUFFIX = /_*(?:[iu](?:8|16|32|64|128|size)|f(?:32|64))(?![A-Za-z0-9_])/y;

function skipRustBlockComment(s: Scanner): void {
  const start = s.i;
  let open = 0;
  do {
    if (s.startsWith("/*")) {
      open++;
      s.i += 2;
    } else if (s.startsWith("*/")) {
      open--;
      s.i += 2;
    } else {
      s.i++;
    }
  } while (s.i < s.len && open > 0);
  s.emit(start, s.i, "syntaxComment");
}

/** Scans a raw string whose `#`s or quote are at `s.i`, from its prefix at `start`, if it is one. */
function scanRustRawString(s: Scanner, start: number): boolean {
  let quote = s.i;
  while (s.text.charCodeAt(quote) === C_HASH) quote++;
  if (s.text.charCodeAt(quote) !== C_DQUOTE) return false;
  const close = `"${"#".repeat(quote - s.i)}`;
  const end = s.text.indexOf(close, quote + 1);
  s.i = end < 0 ? s.len : end + close.length;
  s.emit(start, s.i, "syntaxString");
  return true;
}

function tokenizeRust(text: string): TokenSpan[] {
  const s = new Scanner(text);
  let expect: "function" | "type" | null = null;
  let afterDot = false;

  while (s.i < s.len) {
    const c = s.char();
    if (isWhitespace(c)) {
      s.i++;
      continue;
    }
    if (c === C_SLASH && s.char(1) === C_SLASH) {
      s.skipLineComment();
      continue;
    }
    if (c === C_SLASH && s.char(1) === C_STAR) {
      skipRustBlockComment(s);
      continue;
    }
    const expected = expect;
    const wasAfterDot = afterDot;
    expect = null;
    afterDot = false;

    if (c === C_DQUOTE) {
      s.scanQuotedString(c, { multiline: true });
      continue;
    }
    if (c === C_SQUOTE) {
      const charLen = (text.codePointAt(s.i + 1) ?? 0) > 0xffff ? 2 : 1;
      if (s.char(1) === C_BSLASH || s.char(1 + charLen) === C_SQUOTE) {
        s.scanQuotedString(c);
      } else {
        const start = s.i;
        s.i++;
        while (s.i < s.len && isIdentPart(s.char())) s.i++;
        if (s.i - start > 1) s.emit(start, s.i, "syntaxParameter");
      }
      continue;
    }
    // Attribute: #[derive(Debug)], #![allow(dead_code)]
    if (c === C_HASH && (s.char(1) === C_LBRACK || s.startsWith("#!["))) {
      const open = s.i;
      s.i += s.char(1) === C_LBRACK ? 2 : 3;
      s.emit(open, s.i, "syntaxPunctuation");
      const start = s.i;
      while (s.i < s.len && (isIdentPart(s.char()) || s.char() === C_COLON)) s.i++;
      s.emit(start, s.i, "syntaxType");
      continue;
    }
    // Macro variable: $name, $crate
    if (c === C_DOLLAR && isIdentStart(s.char(1))) {
      const start = s.i;
      s.i++;
      s.readIdent();
      s.emit(start, s.i, "syntaxProperty");
      continue;
    }
    if (isDigit(c)) {
      const start = s.i;
      if (wasAfterDot) {
        // Tuple fields: `pair.0.1` is two of them, not the number 0.1.
        while (s.i < s.len && isDigit(s.char())) s.i++;
        s.emit(start, s.i, "syntaxNumber");
        continue;
      }
      s.scanNumber();
      RUST_NUMBER_SUFFIX.lastIndex = s.i;
      if (RUST_NUMBER_SUFFIX.test(text)) {
        s.emit(s.i, RUST_NUMBER_SUFFIX.lastIndex, "syntaxNumber");
        s.i = RUST_NUMBER_SUFFIX.lastIndex;
      }
      continue;
    }
    if (isIdentStart(c)) {
      const [start, word] = s.readIdent();
      if (RUST_STRING_PREFIXES.has(word)) {
        if (word.endsWith("r") && scanRustRawString(s, start)) continue;
        if (s.char() === C_DQUOTE || (word === "b" && s.char() === C_SQUOTE)) {
          s.emit(start, s.i, "syntaxString");
          s.scanQuotedString(s.char(), { multiline: s.char() === C_DQUOTE });
          continue;
        }
      }
      // Raw identifier: r#type is a name, not the keyword
      const raw = word === "r" && s.char() === C_HASH && isIdentStart(s.char(1));
      if (raw) {
        s.i++;
        s.readIdent();
      }
      const next = s.peekNonSpace();
      if (!raw && word === "macro_rules" && s.char() === 33 /* ! */) {
        s.i++;
        s.emit(start, s.i, "syntaxKeyword");
        expect = "function";
      } else if (expected !== null && !RUST_KEYWORDS.has(word)) {
        s.emit(start, s.i, expected === "function" ? "syntaxFunction" : "syntaxType");
      } else if (!raw && (RUST_KEYWORDS.has(word) || (word === "union" && isIdentStart(next)))) {
        s.emit(start, s.i, "syntaxKeyword");
        if (word === "fn") expect = "function";
        else if (RUST_TYPE_DECL.has(word)) expect = "type";
      } else if (word === "true" || word === "false") {
        s.emit(start, s.i, "syntaxNumber");
      } else if (s.char() === 33 /* ! */ && s.char(1) !== C_EQ) {
        s.i++;
        s.emit(start, s.i, "syntaxFunction");
      } else if (
        (RUST_TYPES.has(word) && !wasAfterDot) ||
        isPascal(word) ||
        (word.length === 1 && isUpper(c))
      ) {
        s.emit(start, s.i, "syntaxType");
      } else if (next === C_LPAREN || s.startsWith("::<")) {
        s.emit(start, s.i, "syntaxFunction");
      } else if (wasAfterDot) {
        s.emit(start, s.i, "syntaxProperty");
      } else if (isAllCaps(word)) {
        s.emit(start, s.i, "syntaxNumber");
      }
      continue;
    }
    if (c === C_DOT) {
      const start = s.i;
      s.i++;
      if (s.char() === C_DOT) {
        s.i++;
        if (s.char() === C_EQ || s.char() === C_DOT) s.i++;
        s.emit(start, s.i, "syntaxOperator");
      } else {
        s.emit(start, s.i, "syntaxPunctuation");
        afterDot = true;
      }
      continue;
    }
    if ("()[]{};,:".includes(text[s.i] ?? "")) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      continue;
    }
    if ("+-*/%=!<>&|^?@$#".includes(text[s.i] ?? "")) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && "=>&|<".includes(text[s.i] ?? "") && s.i - start < 3) s.i++;
      s.emit(start, s.i, "syntaxOperator");
      continue;
    }
    s.i++;
  }
  return s.spans;
}

// ---------------------------------------------------------------------------------------------
// YAML

const YAML_CONSTANT = /^(?:true|True|TRUE|false|False|FALSE|null|Null|NULL|~)$/;
const YAML_NUMBER =
  /^(?:[-+]?(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?|0x[\da-fA-F]+|0o[0-7]+|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$/;
const YAML_BLOCK_HEADER = /[|>](?:[-+]?\d?|\d[-+])(?=[ \t\r\n]|$)/y;

const isYamlFlowMark = (c: number) =>
  c === 44 /* , */ || c === C_LBRACK || c === C_RBRACK || c === C_LBRACE || c === C_RBRACE;

/** True when the `:` at `at` ends a key: a space, the line's end or, in a flow, `,` `]` `}` next. */
function isYamlKeyColon(text: string, at: number, flow: boolean): boolean {
  if (text.charCodeAt(at) !== C_COLON) return false;
  const next = text.charCodeAt(at + 1);
  return Number.isNaN(next) || isWhitespace(next) || (flow && isYamlFlowMark(next));
}

/** True when the quoted scalar at `s.i` closes on its line and a `:` after it makes it a key. */
function isYamlQuotedKey(s: Scanner, flow: boolean): boolean {
  const quote = s.char();
  let k = s.i + 1;
  while (k < s.len) {
    const c = s.text.charCodeAt(k);
    if (c === C_LF) return false;
    if (c === C_BSLASH && quote === C_DQUOTE) k++;
    else if (c === quote) {
      if (quote === C_DQUOTE || s.text.charCodeAt(k + 1) !== quote) break;
      k++;
    }
    k++;
  }
  k++;
  while (k < s.len && isSpace(s.text.charCodeAt(k))) k++;
  // In a flow, a quoted key needs no space after its colon: {"a":1}.
  return flow ? s.text.charCodeAt(k) === C_COLON : isYamlKeyColon(s.text, k, flow);
}

/** True at a `---` or `...` line; the caller checks that `s.i` is a line's start. */
const isYamlDocumentMark = (s: Scanner) =>
  (s.startsWith("---") || s.startsWith("...")) && (s.i + 3 >= s.len || isWhitespace(s.char(3)));

/** Scans a block scalar's lines, from a line's start: the blank ones and those past `parent`. */
function scanYamlBlockScalar(s: Scanner, parent: number): void {
  const start = s.i;
  let end = start;
  while (s.i < s.len) {
    let k = s.i;
    while (k < s.len && s.text.charCodeAt(k) === C_SPACE) k++;
    const indent = k - s.i;
    const nl = s.text.indexOf("\n", k);
    const lineEnd = nl < 0 ? s.len : nl;
    const blank = k === lineEnd || (s.text.charCodeAt(k) === C_CR && k + 1 === lineEnd);
    if (!blank) {
      if (indent <= parent || (indent === 0 && isYamlDocumentMark(s))) break;
      end = lineEnd;
    }
    s.i = nl < 0 ? s.len : nl + 1;
  }
  s.emit(start, end, "syntaxString");
}

function tokenizeYaml(text: string): TokenSpan[] {
  const s = new Scanner(text);
  let lineStart = 0;
  let flowDepth = 0;
  // The column of the line's innermost key or `-`: a block scalar's lines are indented past it.
  let parent = -1;

  while (s.i < s.len) {
    const c = s.char();
    if (c === C_LF) {
      s.i++;
      lineStart = s.i;
      parent = -1;
      continue;
    }
    if (isWhitespace(c)) {
      s.i++;
      continue;
    }
    const flow = flowDepth > 0;
    const next = s.char(1);
    const nextEnds = Number.isNaN(next) || isWhitespace(next);
    if (s.i === lineStart) {
      if (isYamlDocumentMark(s)) {
        s.emit(s.i, s.i + 3, "syntaxPunctuation");
        s.i += 3;
        flowDepth = 0;
        continue;
      }
      if (c === 37 /* % */ && !flow) {
        const start = s.i;
        while (s.i < s.len && s.char() !== C_LF) s.i++;
        s.emit(start, s.i, "syntaxKeyword");
        continue;
      }
    }
    if (c === C_HASH && (s.i === 0 || isWhitespace(s.char(-1)))) {
      s.skipLineComment();
      continue;
    }
    if ((c === C_MINUS || c === C_QMARK || c === C_COLON) && nextEnds) {
      if (!flow && c !== C_COLON) parent = s.i - lineStart;
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      continue;
    }
    if (c === C_LBRACK || c === C_LBRACE) flowDepth++;
    else if (flow && (c === C_RBRACK || c === C_RBRACE)) flowDepth--;
    if (c === C_LBRACK || c === C_LBRACE || (flow && (isYamlFlowMark(c) || c === C_COLON))) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      continue;
    }
    // Tag, anchor and alias: !!str, !Ref, &base, *base
    if (c === 33 /* ! */ || ((c === C_AMP || c === C_STAR) && !nextEnds)) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && !isWhitespace(s.char()) && !(flow && isYamlFlowMark(s.char()))) s.i++;
      s.emit(start, s.i, c === 33 ? "syntaxType" : "syntaxParameter");
      continue;
    }
    if (c === C_DQUOTE || c === C_SQUOTE) {
      const start = s.i;
      const key = isYamlQuotedKey(s, flow);
      if (key && !flow) parent = s.i - lineStart;
      s.scanQuotedString(c, {
        multiline: true,
        escapes: c === C_DQUOTE,
        doubleQuoteEscape: c === C_SQUOTE,
        token: key ? "syntaxProperty" : "syntaxString",
      });
      // A quoted scalar may end on a later line than it starts.
      const lastBreak = text.slice(start, s.i).lastIndexOf("\n");
      if (lastBreak >= 0) lineStart = start + lastBreak + 1;
      continue;
    }
    if (!flow && (c === 124 /* | */ || c === C_GT)) {
      YAML_BLOCK_HEADER.lastIndex = s.i;
      if (YAML_BLOCK_HEADER.test(text)) {
        s.emit(s.i, YAML_BLOCK_HEADER.lastIndex, "syntaxOperator");
        s.i = YAML_BLOCK_HEADER.lastIndex;
        while (s.i < s.len && isSpace(s.char())) s.i++;
        if (s.char() === C_HASH) s.skipLineComment();
        while (s.i < s.len && s.char() !== C_LF) s.i++;
        s.i++;
        if (parent < 0) {
          // The header has a line of its own, under its key: that line's indent stands in.
          while (isSpace(text.charCodeAt(lineStart + parent + 1))) parent++;
        }
        scanYamlBlockScalar(s, parent);
        lineStart = s.i;
        parent = -1;
        continue;
      }
    }
    // A plain scalar: up to a key's colon, a comment, the line's end or, in a flow, its marks
    const start = s.i;
    let end = start;
    while (s.i < s.len) {
      const p = s.char();
      if (p === C_LF || (flow && isYamlFlowMark(p))) break;
      if (p === C_COLON && isYamlKeyColon(text, s.i, flow)) break;
      if (p === C_HASH && isWhitespace(s.char(-1))) break;
      s.i++;
      if (!isWhitespace(p)) end = s.i;
    }
    if (s.char() === C_COLON) {
      if (!flow) parent = start - lineStart;
      s.emit(start, end, "syntaxProperty");
      continue;
    }
    // No scalar of these kinds is longer, so a long one is not matched at all.
    const value = end - start <= 64 ? text.slice(start, end) : "";
    const constant = YAML_CONSTANT.test(value) || YAML_NUMBER.test(value);
    s.emit(start, end, constant ? "syntaxNumber" : "syntaxString");
  }
  return s.spans;
}

// ---------------------------------------------------------------------------------------------
// Dockerfile

const DOCKER_INSTRUCTIONS = words(
  "add arg cmd copy entrypoint env expose from healthcheck label maintainer onbuild run shell stopsignal user volume workdir",
);

/** Instructions whose words are `NAME=value` pairs, or a name and its value. */
const DOCKER_PAIRS = words("arg env label");

const DOCKER_ESCAPE_DIRECTIVE =
  /^(?:[ \t]*#[ \t]*\w+[ \t]*=.*\n)*?[ \t]*#[ \t]*escape[ \t]*=[ \t]*`/i;
const DOCKER_JSON_ARRAY = /^\[\s*(?:"(?:\\.|[^"\\])*"\s*(?:,\s*"(?:\\.|[^"\\])*"\s*)*)?\]\s*$/;
/** A heredoc's opening, or something quoted or escaped that may hold what looks like one. */
const DOCKER_HEREDOC = /\\.|"(?:\\.|[^"\\])*"|'[^']*'|(?<!\S)\d*<<(-?)(["']?)([A-Za-z_][\w.-]*)\2/g;
const DOCKER_NUMBER = /^\d+(?:\.\d+)?(?:ms|[smh])?$/;

/** Scans one word that is no name or flag: quotes and variables coloured, a number if it is one. */
function scanDockerWord(s: Scanner): void {
  const start = s.i;
  let plain = true;
  while (s.i < s.len && !isWhitespace(s.char())) {
    const c = s.char();
    if (c === C_DQUOTE) scanShellDoubleQuote(s);
    else if (c === C_SQUOTE) s.scanQuotedString(c, { multiline: true, escapes: false });
    else if (c === C_DOLLAR) scanShellVariable(s);
    else if (c === C_BSLASH && " \"'$\\".includes(s.text[s.i + 1] ?? "x")) {
      s.emit(s.i, s.i + 2, "syntaxEscape");
      s.i += 2;
    } else {
      s.i++;
      continue;
    }
    plain = false;
  }
  const word = plain ? s.text.slice(start, s.i) : "";
  if (DOCKER_NUMBER.test(word) || word === "true" || word === "false") {
    s.emit(start, s.i, "syntaxNumber");
  }
}

/**
 * Scans one instruction, its continuation lines already joined, and returns what it is: for
 * `ONBUILD RUN` and `HEALTHCHECK CMD`, the inner one.
 */
function scanDockerInstruction(s: Scanner): string {
  const skipSpace = () => {
    while (s.i < s.len && isWhitespace(s.char())) s.i++;
  };
  let name = "";
  for (;;) {
    skipSpace();
    const start = s.i;
    while (s.i < s.len && isAlpha(s.char())) s.i++;
    const word = s.text.slice(start, s.i).toLowerCase();
    const known =
      name === "healthcheck" ? word === "cmd" || word === "none" : DOCKER_INSTRUCTIONS.has(word);
    if (!known || (s.i < s.len && !isWhitespace(s.char()))) {
      s.i = start;
      break;
    }
    s.emit(start, s.i, "syntaxKeyword");
    name = word;
    skipSpace();
    while (s.startsWith("--") && isAlpha(s.char(2))) {
      const flag = s.i;
      s.i += 2;
      while (s.i < s.len && (isIdentPart(s.char()) || s.char() === C_MINUS)) s.i++;
      s.emit(flag, s.i, "syntaxParameter");
      if (s.char() === C_EQ) {
        s.emit(s.i, s.i + 1, "syntaxOperator");
        s.i++;
        scanDockerWord(s);
      }
      skipSpace();
    }
    if (name !== "onbuild" && name !== "healthcheck") break;
  }

  if (s.char() === C_LBRACK && DOCKER_JSON_ARRAY.test(s.text.slice(s.i))) {
    while (s.i < s.len) {
      const c = s.char();
      if (c === C_DQUOTE) s.scanQuotedString(c, { multiline: true });
      else {
        if (!isWhitespace(c)) s.emit(s.i, s.i + 1, "syntaxPunctuation");
        s.i++;
      }
    }
    return name;
  }
  if (name === "run" || name === "cmd" || name === "entrypoint") {
    scanShellCommands(s, 0, SH_NO_CLOSER);
    return name;
  }
  let stageNext = false;
  let pairs = DOCKER_PAIRS.has(name);
  for (let index = 0; ; index++) {
    skipSpace();
    if (s.i >= s.len) return name;
    const start = s.i;
    if (pairs && isIdentStart(s.char())) {
      while (s.i < s.len && (isIdentPart(s.char()) || "-./".includes(s.text[s.i] ?? ""))) s.i++;
      const pair = s.char() === C_EQ;
      if (pair || ((index === 0 || name === "arg") && (s.i >= s.len || isWhitespace(s.char())))) {
        s.emit(start, s.i, "syntaxProperty");
        if (pair) {
          s.emit(s.i, s.i + 1, "syntaxOperator");
          s.i++;
          scanDockerWord(s);
        } else if (name !== "arg") {
          // `ENV NAME value`: the rest of the line is the one value, any `a=b` in it included.
          pairs = false;
        }
        continue;
      }
      s.i = start;
    } else if (pairs && s.char() === C_DQUOTE) {
      // A quoted label name: "com.example.vendor"="ACME"
      scanShellDoubleQuote(s);
      if (s.char() === C_EQ) {
        s.emit(s.i, s.i + 1, "syntaxOperator");
        s.i++;
      }
    } else if (name === "from") {
      while (s.i < s.len && !isWhitespace(s.char())) s.i++;
      const word = s.text.slice(start, s.i);
      if (stageNext) {
        s.emit(start, s.i, "syntaxType");
        stageNext = false;
        continue;
      }
      if (index > 0 && word.toLowerCase() === "as") {
        s.emit(start, s.i, "syntaxKeyword");
        stageNext = true;
        continue;
      }
      s.i = start;
    } else if ((name === "copy" || name === "add") && s.startsWith("<<")) {
      s.i += s.char(2) === C_MINUS ? 3 : 2;
      s.emit(start, s.i, "syntaxOperator");
      const delimiter = s.i;
      while (s.i < s.len && !isWhitespace(s.char())) s.i++;
      s.emit(delimiter, s.i, "syntaxKeyword");
      continue;
    } else if (name === "expose" && isDigit(s.char())) {
      while (s.i < s.len && isDigit(s.char())) s.i++;
      s.emit(start, s.i, "syntaxNumber");
      if (s.char() === C_MINUS || s.char() === C_SLASH) s.i++;
      continue;
    }
    scanDockerWord(s);
  }
}

function tokenizeDockerfile(text: string): TokenSpan[] {
  const s = new Scanner(text);
  const escapeChar = DOCKER_ESCAPE_DIRECTIVE.test(text) ? C_BTICK : C_BSLASH;
  const lineEnd = (from: number) => {
    const nl = text.indexOf("\n", from);
    return nl < 0 ? s.len : nl;
  };

  while (s.i < s.len) {
    // Docker drops an instruction's line continuations, and the comment lines between them, before
    // it reads it. Here spaces take their place, so every offset stays, and `cuts` holds their spans.
    const base = s.i;
    const cuts: TokenSpan[] = [];
    let joined = "";
    let started = false;
    let more = true;
    while (more && s.i < s.len) {
      const start = s.i;
      const end = lineEnd(start);
      s.i = Math.min(end + 1, s.len);
      let first = start;
      while (first < end && isWhitespace(text.charCodeAt(first))) first++;
      if (first === end || text.charCodeAt(first) === C_HASH) {
        if (first < end) cuts.push({ start: first, end, token: "syntaxComment" });
        joined += " ".repeat(s.i - start);
        more = started;
        continue;
      }
      started = true;
      let last = end - 1;
      while (isWhitespace(text.charCodeAt(last))) last--;
      more = text.charCodeAt(last) === escapeChar;
      if (more) {
        cuts.push({ start: last, end: last + 1, token: "syntaxEscape" });
        joined += text.slice(start, last) + " ".repeat(s.i - last);
      } else {
        joined += text.slice(start, end);
      }
    }

    const line = new Scanner(joined);
    const name = scanDockerInstruction(line);
    let cut = 0;
    for (const span of line.spans) {
      let from = base + span.start;
      const to = base + span.end;
      for (let next = cuts[cut]; next !== undefined && next.start < to; next = cuts[++cut]) {
        s.emit(from, next.start, span.token);
        s.emit(next.start, next.end, next.token);
        from = Math.max(from, next.end);
      }
      s.emit(from, to, span.token);
    }
    for (const rest of cuts.slice(cut)) s.emit(rest.start, rest.end, rest.token);

    if (name !== "run" && name !== "copy" && name !== "add") continue;
    const command = joined.trimEnd();
    // `RUN <<EOF` alone runs its body as a script, in the shell unless a `#!` line says otherwise.
    const bareRun = name === "run" && /^\s*(?:onbuild\s+)?run(?:\s+--\S+)*\s+\S+$/i.test(command);
    for (const [opening, dash, , delimiter] of joined.matchAll(DOCKER_HEREDOC)) {
      if (delimiter === undefined) continue;
      const bodyStart = s.i;
      let bodyEnd = s.len;
      let closeEnd = s.len;
      while (s.i < s.len) {
        const start = s.i;
        const end = lineEnd(start);
        s.i = Math.min(end + 1, s.len);
        const content = text.slice(start, end).replace(/\r$/, "");
        if ((dash === "-" ? content.replace(/^\t+/, "") : content) === delimiter) {
          bodyEnd = start;
          closeEnd = start + content.length;
          break;
        }
      }
      const body = text.slice(bodyStart, bodyEnd);
      if (bareRun && command.endsWith(opening) && !/^#!(?!.*sh\b)/.test(body)) {
        for (const span of tokenizeSh(body)) {
          s.emit(bodyStart + span.start, bodyStart + span.end, span.token);
        }
      } else {
        s.emit(bodyStart, bodyEnd, "syntaxString");
      }
      s.emit(bodyEnd, closeEnd, "syntaxKeyword");
    }
  }
  return s.spans;
}

// ---------------------------------------------------------------------------------------------
// Dispatch

function tokenizeCodeInner(filetype: CodeFiletype, text: string, depth: number): TokenSpan[] {
  switch (filetype) {
    case "javascript":
      return tokenizeJsTs(text, false, true);
    case "typescript":
      return tokenizeJsTs(text, true, false);
    case "typescriptreact":
      return tokenizeJsTs(text, true, true);
    case "zig":
      return tokenizeZig(text);
    case "markdown":
      return tokenizeMarkdown(text, depth);
    case "sh":
      return tokenizeSh(text);
    case "python":
      return tokenizePython(text);
    case "json":
      return tokenizeJson(text);
    case "css":
      return tokenizeCss(text);
    case "html":
      return tokenizeMarkup(text, true);
    case "xml":
      return tokenizeMarkup(text, false);
    case "csharp":
      return tokenizeCSharp(text);
    case "java":
      return tokenizeJava(text);
    case "lua":
      return tokenizeLua(text);
    case "php":
      return tokenizePhp(text);
    case "sql":
      return tokenizeSql(text);
    case "diff":
      return tokenizeDiff(text);
    case "rust":
      return tokenizeRust(text);
    case "yaml":
      return tokenizeYaml(text);
    case "dockerfile":
      return tokenizeDockerfile(text);
  }
}

/** Tokenizes a code block in one of the built-in languages into ordered, non-overlapping spans. */
export function tokenizeCode(filetype: CodeFiletype, text: string): TokenSpan[] {
  return tokenizeCodeInner(filetype, text, 0);
}
