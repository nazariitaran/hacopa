import {
  C_AT,
  C_BSLASH,
  C_COLON,
  C_DOT,
  C_DQUOTE,
  C_EQ,
  C_HASH,
  C_LBRACE,
  C_LBRACK,
  C_LF,
  C_LPAREN,
  C_RBRACE,
  C_RBRACK,
  C_RPAREN,
  C_SEMI,
  C_SQUOTE,
  isAllCaps,
  isAlpha,
  isDigit,
  isIdentPart,
  isIdentStart,
  isPascal,
  isWhitespace,
} from "../chars.ts";
import { MAX_INTERP_DEPTH, Scanner, type TokenSpan } from "../scanner.ts";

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

export function tokenizePython(text: string): TokenSpan[] {
  const s = new Scanner(text);
  tokenizePythonInner(s, false, 0);
  return s.spans;
}
