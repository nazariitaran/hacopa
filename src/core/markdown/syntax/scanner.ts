import type { ColourToken } from "../../themes/tokens.ts";
import {
  C_0,
  C_BSLASH,
  C_CR,
  C_DOT,
  C_LBRACE,
  C_LF,
  C_MINUS,
  C_PLUS,
  C_RBRACE,
  C_UNDERSCORE,
  isBin,
  isDigit,
  isHex,
  isIdentPart,
  isOct,
  isSpace,
  isWhitespace,
} from "./chars.ts";

/** A stretch of text in one colour, `end` excluded; non-overlapping and in order. */
export interface TokenSpan {
  readonly start: number;
  readonly end: number;
  readonly token: ColourToken;
}

export const MAX_INTERP_DEPTH = 16;

export const words = (list: string): ReadonlySet<string> => new Set(list.split(" "));

export class Scanner {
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

  scanTripleDoubleQuote(): void {
    let segStart = this.i;
    this.i += 3;
    while (this.i < this.len) {
      if (this.startsWith('"""')) {
        this.i += 3;
        break;
      }
      if (this.char() === C_BSLASH && this.i + 1 < this.len) {
        const escStart = this.i;
        const escEnd = this.consumeEscape();
        this.emit(segStart, escStart, "syntaxString");
        this.emit(escStart, escEnd, "syntaxEscape");
        segStart = escEnd;
        continue;
      }
      this.i++;
    }
    this.emit(segStart, this.i, "syntaxString");
  }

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
