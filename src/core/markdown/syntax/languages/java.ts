import {
  C_AT,
  C_COLON,
  C_DOT,
  C_DQUOTE,
  C_LBRACE,
  C_LBRACK,
  C_LPAREN,
  C_RBRACE,
  C_RBRACK,
  C_RPAREN,
  C_SEMI,
  C_SLASH,
  C_SQUOTE,
  C_STAR,
  isAllCaps,
  isDigit,
  isIdentPart,
  isIdentStart,
  isPascal,
  isWhitespace,
} from "../chars.ts";
import { Scanner, type TokenSpan } from "../scanner.ts";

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

export function tokenizeJava(text: string): TokenSpan[] {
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
      s.scanTripleDoubleQuote();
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
