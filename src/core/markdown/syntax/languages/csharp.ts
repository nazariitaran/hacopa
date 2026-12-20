import {
  C_AT,
  C_BSLASH,
  C_COLON,
  C_DOLLAR,
  C_DOT,
  C_DQUOTE,
  C_HASH,
  C_LBRACE,
  C_LBRACK,
  C_LF,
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
  isSpace,
  isWhitespace,
} from "../chars.ts";
import { MAX_INTERP_DEPTH, Scanner, type TokenSpan } from "../scanner.ts";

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

export function tokenizeCSharp(text: string): TokenSpan[] {
  const s = new Scanner(text);
  tokenizeCSharpInner(s, false, 0);
  return s.spans;
}
