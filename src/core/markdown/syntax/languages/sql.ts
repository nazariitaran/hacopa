// SQL: the standard, with the PostgreSQL, MySQL, SQLite and SQL Server forms people paste.

import {
  C_AT,
  C_BTICK,
  C_COLON,
  C_DOLLAR,
  C_DOT,
  C_DQUOTE,
  C_LBRACK,
  C_LPAREN,
  C_MINUS,
  C_QMARK,
  C_RPAREN,
  C_SEMI,
  C_SLASH,
  C_SQUOTE,
  C_STAR,
  isDigit,
  isIdentPart,
  isIdentStart,
  isWhitespace,
} from "../chars.ts";
import { Scanner, type TokenSpan, words } from "../scanner.ts";

const SQL_KEYWORDS = words(
  "abort action add after all alter analyze and any array as asc attach autoincrement before begin between by cascade case cast check collate column commit conflict constraint create cross current current_date current_time current_timestamp database declare default deferrable deferred delete desc detach distinct do drop each else end escape except exclusive exists explain fetch filter first following for foreign from full function glob grant group having if ignore ilike immediate in index inner insert instead intersect into is isnull join key language last lateral left like limit match materialized natural no not nothing notnull nulls of offset on only or order outer over partition plan pragma preceding primary procedure range recursive references regexp reindex release rename replace restrict return returning returns revoke right rollback row rows savepoint schema select sequence set similar table temp temporary then ties to transaction trigger truncate unbounded union unique update using vacuum values view virtual when where window with without",
);

const SQL_TYPES = words(
  "bigint bigserial binary bit blob bool boolean bytea char character clob date datetime dec decimal double enum float float4 float8 inet int int2 int4 int8 integer interval json jsonb longtext mediumint mediumtext money nchar numeric nvarchar real serial smallint smallserial text time timestamp timestamptz tinyint tinytext uuid varbinary varchar varying xml year zone",
);

const SQL_CONSTANTS = words("null true false unknown");

/** Keywords after which a name before `(` is a table, not a function call: `INSERT INTO t (a)`. */
const SQL_BEFORE_TABLE = words("exists into on references table");

/** Letters that, directly before a quote, make a string literal: E'..', N'..', X'..', B'..'. */
const isSqlStringPrefix = (c: number) =>
  c === 69 || c === 101 || c === 78 || c === 110 || c === 88 || c === 120 || c === 66 || c === 98;

/** If a PostgreSQL dollar quote (`$$` or `$tag$`) opens at `at`, returns its delimiter. */
function sqlDollarTag(text: string, at: number): string | undefined {
  let k = at + 1;
  if (isIdentStart(text.charCodeAt(k))) {
    while (k < text.length && isIdentPart(text.charCodeAt(k))) k++;
  }
  return text.charCodeAt(k) === C_DOLLAR ? text.slice(at, k + 1) : undefined;
}

export function tokenizeSql(text: string): TokenSpan[] {
  const s = new Scanner(text);
  let afterDot = false;
  let afterCast = false;
  let afterTableWord = false;
  // The next `]` and line break at or after the scan, -1 when none is left: kept between `[`s so
  // a line of unclosed ones is read once.
  let nextRbrack = -2;
  let nextLf = -2;

  while (s.i < s.len) {
    const c = s.char();
    if (isWhitespace(c)) {
      s.i++;
      continue;
    }
    if (c === C_MINUS && s.char(1) === C_MINUS) {
      s.skipLineComment();
      continue;
    }
    if (c === C_SLASH && s.char(1) === C_STAR) {
      s.skipBlockComment(2, "*/");
      continue;
    }
    const wasAfterDot = afterDot;
    const wasAfterCast = afterCast;
    const wasAfterTableWord: boolean = afterTableWord;
    afterDot = false;
    afterCast = false;
    afterTableWord = false;

    if (c === C_SQUOTE) {
      s.scanQuotedString(c, { multiline: true, escapes: false, doubleQuoteEscape: true });
      continue;
    }
    if (
      isSqlStringPrefix(c) &&
      s.char(1) === C_SQUOTE &&
      !isIdentPart(s.text.charCodeAt(s.i - 1))
    ) {
      s.emit(s.i, s.i + 1, "syntaxString");
      s.i++;
      const escapes = c === 69 || c === 101;
      s.scanQuotedString(C_SQUOTE, { multiline: true, escapes, doubleQuoteEscape: true });
      continue;
    }
    // Quoted identifiers stay plain, but are skipped whole so nothing inside reads as a keyword.
    if (c === C_DQUOTE || c === C_BTICK) {
      s.i++;
      while (s.i < s.len) {
        const q = s.char();
        s.i++;
        if (q !== c) continue;
        if (s.char() !== c) break;
        s.i++;
      }
      continue;
    }
    if (c === C_LBRACK && isIdentStart(s.char(1))) {
      if (nextRbrack !== -1 && nextRbrack < s.i) nextRbrack = text.indexOf("]", s.i);
      if (nextLf !== -1 && nextLf < s.i) nextLf = text.indexOf("\n", s.i);
      if (nextRbrack > 0 && (nextLf < 0 || nextRbrack < nextLf)) {
        s.i = nextRbrack + 1;
        continue;
      }
    }
    if (c === C_DOLLAR) {
      const tag = sqlDollarTag(text, s.i);
      if (tag !== undefined) {
        const start = s.i;
        const end = text.indexOf(tag, s.i + tag.length);
        s.i = end < 0 ? s.len : end + tag.length;
        s.emit(start, s.i, "syntaxString");
        continue;
      }
      if (isDigit(s.char(1))) {
        const start = s.i;
        s.i++;
        while (s.i < s.len && isDigit(s.char())) s.i++;
        s.emit(start, s.i, "syntaxEscape");
        continue;
      }
    }
    // Bind parameters: ?, ?1, :name, @name, and MySQL's @@system variables.
    if (
      c === C_QMARK ||
      ((c === C_COLON || c === C_AT) && s.char(1) !== C_COLON && isIdentStart(s.char(1))) ||
      (c === C_AT && s.char(1) === C_AT && isIdentStart(s.char(2)))
    ) {
      const start = s.i;
      s.i += c === C_AT && s.char(1) === C_AT ? 2 : 1;
      while (s.i < s.len && isIdentPart(s.char())) s.i++;
      s.emit(start, s.i, "syntaxEscape");
      continue;
    }
    if (isDigit(c) || (c === C_DOT && isDigit(s.char(1)))) {
      s.scanNumber();
      continue;
    }
    if (isIdentStart(c)) {
      const [start, word] = s.readIdent();
      const lower = word.toLowerCase();
      const next = s.peekNonSpace();
      if (wasAfterDot) {
        const call = next === C_LPAREN && !wasAfterTableWord;
        s.emit(start, s.i, call ? "syntaxFunction" : "syntaxProperty");
      } else if (wasAfterCast || SQL_TYPES.has(lower)) {
        s.emit(start, s.i, "syntaxType");
      } else if (SQL_CONSTANTS.has(lower)) {
        s.emit(start, s.i, "syntaxNumber");
      } else if (SQL_KEYWORDS.has(lower)) {
        s.emit(start, s.i, "syntaxKeyword");
        afterTableWord = SQL_BEFORE_TABLE.has(lower);
      } else if (!wasAfterTableWord && next === C_LPAREN) {
        s.emit(start, s.i, "syntaxFunction");
      }
      if (next === C_DOT && !SQL_KEYWORDS.has(lower)) afterTableWord = wasAfterTableWord;
      continue;
    }
    if (c === C_COLON && s.char(1) === C_COLON) {
      s.emit(s.i, s.i + 2, "syntaxOperator");
      s.i += 2;
      afterCast = true;
      continue;
    }
    if (c === C_DOT) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      afterDot = true;
      afterTableWord = wasAfterTableWord;
      continue;
    }
    if (c === C_LPAREN || c === C_RPAREN || c === C_SEMI || c === 44 /* , */) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      continue;
    }
    if ("=<>!|+-*/%&^~#@".includes(text[s.i] ?? "")) {
      const start = s.i;
      s.i++;
      // `?` and `@` start a bind parameter, so `x=?` and `x=@v` keep theirs.
      while (s.i < s.len && s.i - start < 3 && "=<>|&#~".includes(text[s.i] ?? "")) s.i++;
      s.emit(start, s.i, "syntaxOperator");
      continue;
    }
    s.i++;
  }
  return s.spans;
}
