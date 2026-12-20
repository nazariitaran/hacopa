import {
  C_AMP,
  C_BSLASH,
  C_COLON,
  C_CR,
  C_DQUOTE,
  C_GT,
  C_HASH,
  C_LBRACE,
  C_LBRACK,
  C_LF,
  C_MINUS,
  C_QMARK,
  C_RBRACE,
  C_RBRACK,
  C_SPACE,
  C_SQUOTE,
  C_STAR,
  isSpace,
  isWhitespace,
} from "../chars.ts";
import { Scanner, type TokenSpan } from "../scanner.ts";

const YAML_CONSTANT = /^(?:true|True|TRUE|false|False|FALSE|null|Null|NULL|~)$/;
const YAML_NUMBER =
  /^(?:[-+]?(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?|0x[\da-fA-F]+|0o[0-7]+|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$/;
const YAML_BLOCK_HEADER = /[|>](?:[-+]?\d?|\d[-+])(?=[ \t\r\n]|$)/y;

const isYamlFlowMark = (c: number) =>
  c === 44 /* , */ || c === C_LBRACK || c === C_RBRACK || c === C_LBRACE || c === C_RBRACE;

/** True when the `:` at `at` ends a key: a space, the line's end or, in a flow, `,` `]` `}` next. */
function isYamlKeyColon(text: string, at: number, flow: boolean): boolean {
  if (text.charCodeAt(at) !== C_COLON) return false;
  const next = text.charCodeAt(at + 1);
  return Number.isNaN(next) || isWhitespace(next) || (flow && isYamlFlowMark(next));
}

/** True when the quoted scalar at `s.i` closes on its line and a `:` after it makes it a key. */
function isYamlQuotedKey(s: Scanner, flow: boolean): boolean {
  const quote = s.char();
  let k = s.i + 1;
  while (k < s.len) {
    const c = s.text.charCodeAt(k);
    if (c === C_LF) return false;
    if (c === C_BSLASH && quote === C_DQUOTE) k++;
    else if (c === quote) {
      if (quote === C_DQUOTE || s.text.charCodeAt(k + 1) !== quote) break;
      k++;
    }
    k++;
  }
  k++;
  while (k < s.len && isSpace(s.text.charCodeAt(k))) k++;
  // In a flow, a quoted key needs no space after its colon: {"a":1}.
  return flow ? s.text.charCodeAt(k) === C_COLON : isYamlKeyColon(s.text, k, flow);
}

/** True at a `---` or `...` line; the caller checks that `s.i` is a line's start. */
const isYamlDocumentMark = (s: Scanner) =>
  (s.startsWith("---") || s.startsWith("...")) && (s.i + 3 >= s.len || isWhitespace(s.char(3)));

/** Scans a block scalar's lines, from a line's start: the blank ones and those past `parent`. */
function scanYamlBlockScalar(s: Scanner, parent: number): void {
  const start = s.i;
  let end = start;
  while (s.i < s.len) {
    let k = s.i;
    while (k < s.len && s.text.charCodeAt(k) === C_SPACE) k++;
    const indent = k - s.i;
    const nl = s.text.indexOf("\n", k);
    const lineEnd = nl < 0 ? s.len : nl;
    const blank = k === lineEnd || (s.text.charCodeAt(k) === C_CR && k + 1 === lineEnd);
    if (!blank) {
      if (indent <= parent || (indent === 0 && isYamlDocumentMark(s))) break;
      end = lineEnd;
    }
    s.i = nl < 0 ? s.len : nl + 1;
  }
  s.emit(start, end, "syntaxString");
}

export function tokenizeYaml(text: string): TokenSpan[] {
  const s = new Scanner(text);
  let lineStart = 0;
  let flowDepth = 0;
  // The column of the line's innermost key or `-`: a block scalar's lines are indented past it.
  let parent = -1;

  while (s.i < s.len) {
    const c = s.char();
    if (c === C_LF) {
      s.i++;
      lineStart = s.i;
      parent = -1;
      continue;
    }
    if (isWhitespace(c)) {
      s.i++;
      continue;
    }
    const flow = flowDepth > 0;
    const next = s.char(1);
    const nextEnds = Number.isNaN(next) || isWhitespace(next);
    if (s.i === lineStart) {
      if (isYamlDocumentMark(s)) {
        s.emit(s.i, s.i + 3, "syntaxPunctuation");
        s.i += 3;
        flowDepth = 0;
        continue;
      }
      if (c === 37 /* % */ && !flow) {
        const start = s.i;
        while (s.i < s.len && s.char() !== C_LF) s.i++;
        s.emit(start, s.i, "syntaxKeyword");
        continue;
      }
    }
    if (c === C_HASH && (s.i === 0 || isWhitespace(s.char(-1)))) {
      s.skipLineComment();
      continue;
    }
    if ((c === C_MINUS || c === C_QMARK || c === C_COLON) && nextEnds) {
      if (!flow && c !== C_COLON) parent = s.i - lineStart;
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      continue;
    }
    if (c === C_LBRACK || c === C_LBRACE) flowDepth++;
    else if (flow && (c === C_RBRACK || c === C_RBRACE)) flowDepth--;
    if (c === C_LBRACK || c === C_LBRACE || (flow && (isYamlFlowMark(c) || c === C_COLON))) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      continue;
    }
    // Tag, anchor and alias: !!str, !Ref, &base, *base
    if (c === 33 /* ! */ || ((c === C_AMP || c === C_STAR) && !nextEnds)) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && !isWhitespace(s.char()) && !(flow && isYamlFlowMark(s.char()))) s.i++;
      s.emit(start, s.i, c === 33 ? "syntaxType" : "syntaxParameter");
      continue;
    }
    if (c === C_DQUOTE || c === C_SQUOTE) {
      const start = s.i;
      const key = isYamlQuotedKey(s, flow);
      if (key && !flow) parent = s.i - lineStart;
      s.scanQuotedString(c, {
        multiline: true,
        escapes: c === C_DQUOTE,
        doubleQuoteEscape: c === C_SQUOTE,
        token: key ? "syntaxProperty" : "syntaxString",
      });
      // A quoted scalar may end on a later line than it starts.
      const lastBreak = text.slice(start, s.i).lastIndexOf("\n");
      if (lastBreak >= 0) lineStart = start + lastBreak + 1;
      continue;
    }
    if (!flow && (c === 124 /* | */ || c === C_GT)) {
      YAML_BLOCK_HEADER.lastIndex = s.i;
      if (YAML_BLOCK_HEADER.test(text)) {
        s.emit(s.i, YAML_BLOCK_HEADER.lastIndex, "syntaxOperator");
        s.i = YAML_BLOCK_HEADER.lastIndex;
        while (s.i < s.len && isSpace(s.char())) s.i++;
        if (s.char() === C_HASH) s.skipLineComment();
        while (s.i < s.len && s.char() !== C_LF) s.i++;
        s.i++;
        if (parent < 0) {
          // The header has a line of its own, under its key: that line's indent stands in.
          while (isSpace(text.charCodeAt(lineStart + parent + 1))) parent++;
        }
        scanYamlBlockScalar(s, parent);
        lineStart = s.i;
        parent = -1;
        continue;
      }
    }
    // A plain scalar: up to a key's colon, a comment, the line's end or, in a flow, its marks
    const start = s.i;
    let end = start;
    while (s.i < s.len) {
      const p = s.char();
      if (p === C_LF || (flow && isYamlFlowMark(p))) break;
      if (p === C_COLON && isYamlKeyColon(text, s.i, flow)) break;
      if (p === C_HASH && isWhitespace(s.char(-1))) break;
      s.i++;
      if (!isWhitespace(p)) end = s.i;
    }
    if (s.char() === C_COLON) {
      if (!flow) parent = start - lineStart;
      s.emit(start, end, "syntaxProperty");
      continue;
    }
    // No scalar of these kinds is longer, so a long one is not matched at all.
    const value = end - start <= 64 ? text.slice(start, end) : "";
    const constant = YAML_CONSTANT.test(value) || YAML_NUMBER.test(value);
    s.emit(start, end, constant ? "syntaxNumber" : "syntaxString");
  }
  return s.spans;
}
