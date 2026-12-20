import {
  C_AT,
  C_COLON,
  C_DOT,
  C_DQUOTE,
  C_EQ,
  C_GT,
  C_HASH,
  C_LBRACE,
  C_LBRACK,
  C_LPAREN,
  C_MINUS,
  C_PLUS,
  C_RBRACE,
  C_RBRACK,
  C_RPAREN,
  C_SEMI,
  C_SLASH,
  C_SQUOTE,
  C_STAR,
  C_UNDERSCORE,
  isAlpha,
  isDigit,
  isIdentPart,
  isWhitespace,
} from "../chars.ts";
import { Scanner, type TokenSpan } from "../scanner.ts";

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

export function tokenizeCss(text: string): TokenSpan[] {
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
