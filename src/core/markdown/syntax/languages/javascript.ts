import {
  C_AT,
  C_BSLASH,
  C_BTICK,
  C_COLON,
  C_CR,
  C_DOLLAR,
  C_DOT,
  C_DQUOTE,
  C_EQ,
  C_GT,
  C_LBRACE,
  C_LBRACK,
  C_LF,
  C_LPAREN,
  C_LT,
  C_MINUS,
  C_RBRACE,
  C_RBRACK,
  C_RPAREN,
  C_SEMI,
  C_SLASH,
  C_SQUOTE,
  C_STAR,
  C_UNDERSCORE,
  isAllCaps,
  isAlpha,
  isDigit,
  isIdentPart,
  isIdentStart,
  isPascal,
  isSpace,
  isWhitespace,
} from "../chars.ts";
import { MAX_INTERP_DEPTH, Scanner, type TokenSpan, words } from "../scanner.ts";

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

export function tokenizeJsTs(text: string, ts: boolean, jsx: boolean): TokenSpan[] {
  const s = new Scanner(text);
  tokenizeJsTsInner(s, ts, jsx, false, 0);
  return s.spans;
}
