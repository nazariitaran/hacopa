import {
  C_BSLASH,
  C_COLON,
  C_DOLLAR,
  C_DOT,
  C_DQUOTE,
  C_EQ,
  C_HASH,
  C_LBRACK,
  C_LPAREN,
  C_SLASH,
  C_SQUOTE,
  C_STAR,
  isAllCaps,
  isDigit,
  isIdentPart,
  isIdentStart,
  isPascal,
  isUpper,
  isWhitespace,
} from "../chars.ts";
import { Scanner, type TokenSpan, words } from "../scanner.ts";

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

export function tokenizeRust(text: string): TokenSpan[] {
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
