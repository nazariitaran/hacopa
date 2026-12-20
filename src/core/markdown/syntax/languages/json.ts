import {
  C_BSLASH,
  C_COLON,
  C_DQUOTE,
  C_LBRACE,
  C_LBRACK,
  C_LF,
  C_MINUS,
  C_RBRACE,
  C_RBRACK,
  C_SLASH,
  C_STAR,
  isDigit,
  isIdentStart,
  isWhitespace,
} from "../chars.ts";
import { Scanner, type TokenSpan } from "../scanner.ts";

export function tokenizeJson(text: string): TokenSpan[] {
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
