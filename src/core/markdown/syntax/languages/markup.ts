import type { ColourToken } from "../../../themes/tokens.ts";
import {
  C_A,
  C_AMP,
  C_COLON,
  C_DOT,
  C_DQUOTE,
  C_EQ,
  C_GT,
  C_HASH,
  C_LT,
  C_MINUS,
  C_QMARK,
  C_SEMI,
  C_SLASH,
  C_SQUOTE,
  C_UNDERSCORE,
  C_Z,
  isAlpha,
  isDigit,
  isHex,
  isIdentPart,
  isWhitespace,
} from "../chars.ts";
import { Scanner, type TokenSpan } from "../scanner.ts";
import { tokenizeCss } from "./css.ts";

const isMarkupNameChar = (c: number) =>
  isIdentPart(c) || c === C_MINUS || c === C_COLON || c === C_DOT;

function scanMarkupEntities(s: Scanner, from: number, to: number, baseToken?: ColourToken): void {
  let seg = from;
  let k = from;
  while (k < to) {
    if (s.text.charCodeAt(k) === C_AMP) {
      let e = k + 1;
      if (e < to && s.text.charCodeAt(e) === C_HASH) {
        e++;
        if (e < to && (s.text.charCodeAt(e) === 120 || s.text.charCodeAt(e) === 88)) {
          e++;
          while (e < to && isHex(s.text.charCodeAt(e))) e++;
        } else {
          while (e < to && isDigit(s.text.charCodeAt(e))) e++;
        }
      } else {
        while (e < to && (isAlpha(s.text.charCodeAt(e)) || isDigit(s.text.charCodeAt(e)))) e++;
      }
      if (e > k + 1 && e < to && s.text.charCodeAt(e) === C_SEMI) {
        if (baseToken !== undefined) s.emit(seg, k, baseToken);
        s.emit(k, e + 1, "syntaxEscape");
        k = e + 1;
        seg = k;
        continue;
      }
    }
    k++;
  }
  if (baseToken !== undefined) s.emit(seg, to, baseToken);
}

/** Finds the next `</tagName` (case-insensitive, followed by whitespace, `/` or `>`), or `text.length`. */
function findCloseTag(text: string, from: number, tagName: string): number {
  const n = tagName.length;
  for (let i = from; i + n + 2 <= text.length; i++) {
    if (text.charCodeAt(i) !== C_LT || text.charCodeAt(i + 1) !== C_SLASH) continue;
    let matched = true;
    for (let j = 0; j < n; j++) {
      let c = text.charCodeAt(i + 2 + j);
      if (c >= C_A && c <= C_Z) c += 32;
      if (c !== tagName.charCodeAt(j)) {
        matched = false;
        break;
      }
    }
    if (!matched) continue;
    const after = text.charCodeAt(i + 2 + n);
    if (isWhitespace(after) || after === C_SLASH || after === C_GT) return i;
  }
  return text.length;
}

export function tokenizeMarkup(text: string, isHtml: boolean): TokenSpan[] {
  const s = new Scanner(text);
  while (s.i < s.len) {
    const c = s.char();
    if (c === C_LT) {
      if (s.startsWith("<!--")) {
        s.skipBlockComment(4, "-->");
        continue;
      }
      if (s.startsWith("<![CDATA[")) {
        s.emit(s.i, s.i + 9, "syntaxKeyword");
        s.i += 9;
        const end = text.indexOf("]]>", s.i);
        if (end < 0) {
          s.emit(s.i, s.len, "syntaxString");
          s.i = s.len;
        } else {
          s.emit(s.i, end, "syntaxString");
          s.emit(end, end + 3, "syntaxKeyword");
          s.i = end + 3;
        }
        continue;
      }
      // Processing instruction <?xml ... ?>
      if (s.char(1) === C_QMARK) {
        const piStart = s.i;
        s.i += 2;
        while (s.i < s.len && isMarkupNameChar(s.char())) s.i++;
        s.emit(piStart, s.i, "syntaxKeyword");
        scanTagAttributes(s, true);
        continue;
      }
      // Declaration <!DOCTYPE ...>
      if (s.char(1) === 33 /* ! */) {
        const start = s.i;
        s.i += 2;
        while (s.i < s.len && isMarkupNameChar(s.char())) s.i++;
        s.emit(start, s.i, "syntaxKeyword");
        while (s.i < s.len && s.char() !== C_GT) {
          if (s.char() === C_DQUOTE || s.char() === C_SQUOTE) {
            s.scanQuotedString(s.char(), { multiline: true, escapes: false });
          } else if (isAlpha(s.char())) {
            const wStart = s.i;
            while (s.i < s.len && isMarkupNameChar(s.char())) s.i++;
            s.emit(wStart, s.i, "syntaxType");
          } else {
            s.i++;
          }
        }
        if (s.char() === C_GT) {
          s.emit(s.i, s.i + 1, "syntaxPunctuation");
          s.i++;
        }
        continue;
      }
      const closing = s.char(1) === C_SLASH;
      const nameOffset = closing ? 2 : 1;
      if (isAlpha(s.char(nameOffset)) || s.char(nameOffset) === C_UNDERSCORE) {
        s.emit(s.i, s.i + nameOffset, "syntaxPunctuation");
        s.i += nameOffset;
        const nameStart = s.i;
        while (s.i < s.len && isMarkupNameChar(s.char())) s.i++;
        const tagName = text.slice(nameStart, s.i).toLowerCase();
        s.emit(nameStart, s.i, "syntaxType");
        const selfClosed = scanTagAttributes(s, false);

        // Raw text inside HTML <style> or <script>
        if (isHtml && !closing && !selfClosed && (tagName === "style" || tagName === "script")) {
          const bodyEnd = findCloseTag(text, s.i, tagName);
          if (tagName === "style" && bodyEnd > s.i) {
            const offset = s.i;
            for (const span of tokenizeCss(text.slice(offset, bodyEnd))) {
              s.emit(offset + span.start, offset + span.end, span.token);
            }
          }
          s.i = bodyEnd;
        }
        continue;
      }
    }
    if (c === C_AMP) {
      const start = s.i;
      let end = s.i + 1;
      while (
        end < s.len &&
        end - start <= 16 &&
        text.charCodeAt(end) !== C_SEMI &&
        !isWhitespace(text.charCodeAt(end))
      ) {
        end++;
      }
      if (end < s.len && text.charCodeAt(end) === C_SEMI) {
        scanMarkupEntities(s, start, end + 1);
        s.i = end + 1;
        continue;
      }
    }
    s.i++;
  }
  return s.spans;
}

/** Scans tag attributes until `>` / `/>` / `?>`. Returns true if self-closing. */
function scanTagAttributes(s: Scanner, isPi: boolean): boolean {
  while (s.i < s.len) {
    const c = s.char();
    if (isWhitespace(c)) {
      s.i++;
      continue;
    }
    if (isPi && c === C_QMARK && s.char(1) === C_GT) {
      s.emit(s.i, s.i + 2, "syntaxKeyword");
      s.i += 2;
      return true;
    }
    if (!isPi && c === C_SLASH && s.char(1) === C_GT) {
      s.emit(s.i, s.i + 2, "syntaxPunctuation");
      s.i += 2;
      return true;
    }
    if (c === C_GT) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      return false;
    }
    if (isAlpha(c) || c === C_UNDERSCORE || c === C_COLON) {
      const attrStart = s.i;
      while (s.i < s.len && isMarkupNameChar(s.char())) s.i++;
      s.emit(attrStart, s.i, "syntaxProperty");
      while (s.i < s.len && isWhitespace(s.char())) s.i++;
      if (s.char() === C_EQ) {
        s.emit(s.i, s.i + 1, "syntaxOperator");
        s.i++;
        while (s.i < s.len && isWhitespace(s.char())) s.i++;
        const q = s.char();
        if (q === C_DQUOTE || q === C_SQUOTE) {
          const valStart = s.i;
          s.i++;
          while (s.i < s.len && s.char() !== q) s.i++;
          if (s.i < s.len) s.i++;
          scanMarkupEntities(s, valStart, s.i, "syntaxString");
        } else {
          const valStart = s.i;
          while (
            s.i < s.len &&
            !isWhitespace(s.char()) &&
            s.char() !== C_GT &&
            !(s.char() === C_SLASH && s.char(1) === C_GT)
          ) {
            s.i++;
          }
          s.emit(valStart, s.i, "syntaxString");
        }
      }
      continue;
    }
    s.i++;
  }
  return false;
}
