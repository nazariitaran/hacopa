import {
  C_AT,
  C_BSLASH,
  C_COLON,
  C_DOT,
  C_DQUOTE,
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
  isDigit,
  isIdentPart,
  isIdentStart,
  isPascal,
  isWhitespace,
} from "../chars.ts";
import { Scanner, type TokenSpan, words } from "../scanner.ts";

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

export function tokenizeZig(text: string): TokenSpan[] {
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
