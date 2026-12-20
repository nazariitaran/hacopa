import type { ColourToken } from "../../../themes/tokens.ts";
import {
  C_COLON,
  C_DOT,
  C_DQUOTE,
  C_EQ,
  C_LBRACE,
  C_LBRACK,
  C_LPAREN,
  C_MINUS,
  C_RBRACE,
  C_RBRACK,
  C_RPAREN,
  C_SEMI,
  C_SQUOTE,
  isDigit,
  isIdentStart,
  isWhitespace,
} from "../chars.ts";
import { Scanner, type TokenSpan } from "../scanner.ts";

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

export function tokenizeLua(text: string): TokenSpan[] {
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
