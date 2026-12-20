import {
  C_BSLASH,
  C_COLON,
  C_DOLLAR,
  C_DOT,
  C_DQUOTE,
  C_EQ,
  C_GT,
  C_HASH,
  C_LBRACE,
  C_LBRACK,
  C_LPAREN,
  C_LT,
  C_MINUS,
  C_QMARK,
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
import { Scanner, type TokenSpan } from "../scanner.ts";

const PHP_KEYWORDS = new Set([
  "abstract",
  "and",
  "array",
  "as",
  "break",
  "callable",
  "case",
  "catch",
  "class",
  "clone",
  "const",
  "continue",
  "declare",
  "default",
  "die",
  "do",
  "echo",
  "else",
  "elseif",
  "empty",
  "enddeclare",
  "endfor",
  "endforeach",
  "endif",
  "endswitch",
  "endwhile",
  "enum",
  "eval",
  "exit",
  "extends",
  "final",
  "finally",
  "fn",
  "for",
  "foreach",
  "from",
  "function",
  "global",
  "goto",
  "if",
  "implements",
  "include",
  "include_once",
  "instanceof",
  "insteadof",
  "interface",
  "isset",
  "list",
  "match",
  "namespace",
  "new",
  "or",
  "parent",
  "print",
  "private",
  "protected",
  "public",
  "readonly",
  "require",
  "require_once",
  "return",
  "self",
  "static",
  "switch",
  "throw",
  "trait",
  "try",
  "unset",
  "use",
  "var",
  "while",
  "xor",
  "yield",
]);

const PHP_TYPES = new Set([
  "int",
  "float",
  "string",
  "bool",
  "void",
  "never",
  "mixed",
  "object",
  "iterable",
]);

const PHP_TYPE_DECL = new Set([
  "class",
  "interface",
  "trait",
  "enum",
  "extends",
  "implements",
  "new",
]);

function scanPhpDoubleQuote(s: Scanner): void {
  let segStart = s.i;
  s.i++; // opening "
  while (s.i < s.len) {
    const c = s.char();
    if (c === C_DQUOTE) {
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
    if (c === C_DOLLAR && isIdentStart(s.char(1))) {
      s.emit(segStart, s.i, "syntaxString");
      const varStart = s.i;
      s.i++;
      while (s.i < s.len && isIdentPart(s.char())) s.i++;
      const name = s.text.slice(varStart, s.i);
      s.emit(varStart, s.i, name === "$this" ? "syntaxKeyword" : "syntaxProperty");
      segStart = s.i;
      continue;
    }
    if (c === C_LBRACE && s.char(1) === C_DOLLAR) {
      s.emit(segStart, s.i, "syntaxString");
      s.emit(s.i, s.i + 1, "syntaxOperator");
      s.i++;
      const varStart = s.i;
      s.i++;
      while (s.i < s.len && isIdentPart(s.char())) s.i++;
      s.emit(varStart, s.i, "syntaxProperty");
      while (s.i < s.len && s.char() !== C_RBRACE && s.char() !== C_DQUOTE) s.i++;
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

export function tokenizePhp(text: string): TokenSpan[] {
  const s = new Scanner(text);
  let expectFunc = false;
  let expectType = false;
  let afterMember = false;

  while (s.i < s.len) {
    const c = s.char();
    if (isWhitespace(c)) {
      s.i++;
      continue;
    }
    // PHP open/close tags: <?php, <?=, ?>
    if (c === C_LT && s.char(1) === C_QMARK) {
      const start = s.i;
      if (text.slice(s.i, s.i + 5).toLowerCase() === "<?php") {
        s.i += 5;
      } else if (s.char(2) === C_EQ) {
        s.i += 3;
      } else {
        s.i += 2;
      }
      s.emit(start, s.i, "syntaxKeyword");
      continue;
    }
    if (c === C_QMARK && s.char(1) === C_GT) {
      s.emit(s.i, s.i + 2, "syntaxKeyword");
      s.i += 2;
      continue;
    }
    // Comments: //, /* */, and # (but not PHP 8 attribute #[ )
    if (c === C_SLASH && s.char(1) === C_SLASH) {
      s.skipLineComment();
      continue;
    }
    if (c === C_SLASH && s.char(1) === C_STAR) {
      s.skipBlockComment(2, "*/");
      continue;
    }
    if (c === C_HASH && s.char(1) === C_LBRACK) {
      s.emit(s.i, s.i + 2, "syntaxPunctuation");
      s.i += 2;
      expectType = true;
      continue;
    }
    if (c === C_HASH) {
      s.skipLineComment();
      continue;
    }
    // Heredoc / Nowdoc: <<<EOF or <<<'EOF' or <<<"EOF"
    if (c === C_LT && s.char(1) === C_LT && s.char(2) === C_LT) {
      const opStart = s.i;
      s.i += 3;
      s.emit(opStart, s.i, "syntaxOperator");
      while (s.i < s.len && isSpace(s.char())) s.i++;
      const delimStart = s.i;
      let quote = 0;
      if (s.char() === C_SQUOTE || s.char() === C_DQUOTE) {
        quote = s.char();
        s.i++;
      }
      const nameStart = s.i;
      while (s.i < s.len && isIdentPart(s.char())) s.i++;
      const delimiter = text.slice(nameStart, s.i);
      if (quote !== 0 && s.char() === quote) s.i++;
      s.emit(delimStart, s.i, "syntaxKeyword");
      if (delimiter.length > 0) {
        const nl = text.indexOf("\n", s.i);
        if (nl >= 0) {
          s.i = nl + 1;
          const bodyStart = s.i;
          let closed = false;
          while (s.i < s.len) {
            const lineStart = s.i;
            let lineEnd = text.indexOf("\n", s.i);
            if (lineEnd < 0) lineEnd = s.len;
            const trimmed = text.slice(lineStart, lineEnd).trimStart();
            if (
              trimmed === delimiter ||
              trimmed.startsWith(`${delimiter};`) ||
              trimmed.startsWith(`${delimiter},`)
            ) {
              s.emit(bodyStart, lineStart, "syntaxString");
              const delimPos = lineStart + (text.slice(lineStart, lineEnd).length - trimmed.length);
              s.emit(delimPos, delimPos + delimiter.length, "syntaxKeyword");
              s.i = delimPos + delimiter.length;
              closed = true;
              break;
            }
            s.i = lineEnd < s.len ? lineEnd + 1 : lineEnd;
          }
          if (!closed && bodyStart < s.len) s.emit(bodyStart, s.len, "syntaxString");
        }
      }
      expectFunc = false;
      expectType = false;
      afterMember = false;
      continue;
    }
    if (c === C_SQUOTE) {
      // Single-quoted PHP string: only \\ and \' are escapes
      let segStart = s.i;
      s.i++;
      while (s.i < s.len) {
        const ch = s.char();
        if (ch === C_BSLASH && (s.char(1) === C_SQUOTE || s.char(1) === C_BSLASH)) {
          s.emit(segStart, s.i, "syntaxString");
          s.emit(s.i, s.i + 2, "syntaxEscape");
          s.i += 2;
          segStart = s.i;
          continue;
        }
        if (ch === C_SQUOTE) {
          s.i++;
          break;
        }
        s.i++;
      }
      s.emit(segStart, s.i, "syntaxString");
      expectFunc = false;
      expectType = false;
      afterMember = false;
      continue;
    }
    if (c === C_DQUOTE) {
      scanPhpDoubleQuote(s);
      expectFunc = false;
      expectType = false;
      afterMember = false;
      continue;
    }
    // Variable $name
    if (c === C_DOLLAR && isIdentStart(s.char(1))) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && isIdentPart(s.char())) s.i++;
      const name = text.slice(start, s.i);
      s.emit(start, s.i, name === "$this" ? "syntaxKeyword" : "syntaxProperty");
      expectFunc = false;
      expectType = false;
      afterMember = false;
      continue;
    }
    if (isDigit(c) || (c === C_DOT && isDigit(s.char(1)))) {
      s.scanNumber();
      expectFunc = false;
      expectType = false;
      afterMember = false;
      continue;
    }
    // Member operators: ->, ?->, ::
    if (
      (c === C_MINUS && s.char(1) === C_GT) ||
      (c === C_COLON && s.char(1) === C_COLON) ||
      (c === C_QMARK && s.char(1) === C_MINUS && s.char(2) === C_GT)
    ) {
      const len = c === C_QMARK ? 3 : 2;
      s.emit(s.i, s.i + len, "syntaxOperator");
      s.i += len;
      afterMember = true;
      expectFunc = false;
      expectType = false;
      continue;
    }
    if (isIdentStart(c)) {
      const [start, word] = s.readIdent();
      const lower = word.toLowerCase();
      const next = s.peekNonSpace();
      if (expectFunc) {
        s.emit(start, s.i, "syntaxFunction");
      } else if (expectType) {
        s.emit(start, s.i, "syntaxType");
      } else if (afterMember) {
        s.emit(start, s.i, next === C_LPAREN ? "syntaxFunction" : "syntaxProperty");
      } else if (lower === "true" || lower === "false" || lower === "null") {
        s.emit(start, s.i, "syntaxNumber");
      } else if (PHP_KEYWORDS.has(lower)) {
        s.emit(start, s.i, "syntaxKeyword");
        expectFunc = lower === "function";
        expectType = PHP_TYPE_DECL.has(lower);
        afterMember = false;
        continue;
      } else if (PHP_TYPES.has(lower)) {
        s.emit(start, s.i, "syntaxType");
      } else if (next === C_LPAREN) {
        s.emit(start, s.i, "syntaxFunction");
      } else if (isPascal(word)) {
        s.emit(start, s.i, "syntaxType");
      } else if (isAllCaps(word)) {
        s.emit(start, s.i, "syntaxNumber");
      }
      expectFunc = false;
      expectType = false;
      afterMember = false;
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
      c === C_BSLASH
    ) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      expectFunc = false;
      expectType = false;
      afterMember = false;
      continue;
    }
    if ("+-*/%=!<>&|^~?.:".includes(text[s.i] ?? "")) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && "=>+-*&|?:<".includes(text[s.i] ?? "") && s.i - start < 3) s.i++;
      s.emit(start, s.i, "syntaxOperator");
      expectFunc = false;
      expectType = false;
      afterMember = false;
      continue;
    }
    s.i++;
    expectFunc = false;
    expectType = false;
    afterMember = false;
  }
  return s.spans;
}
