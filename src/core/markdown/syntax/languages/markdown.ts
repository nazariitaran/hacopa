import {
  C_BSLASH,
  C_BTICK,
  C_COLON,
  C_DOT,
  C_GT,
  C_HASH,
  C_LBRACK,
  C_LPAREN,
  C_LT,
  C_MINUS,
  C_PLUS,
  C_RBRACK,
  C_RPAREN,
  C_SPACE,
  C_STAR,
  isDigit,
  isIdentPart,
  isSpace,
  isWhitespace,
} from "../chars.ts";
import { type CodeFiletype, codeFiletype } from "../filetypes.ts";
import { Scanner, type TokenSpan } from "../scanner.ts";

/** Never markdown itself, so a fence nests one level deep at most. */
type NestedFiletype = Exclude<CodeFiletype, "markdown">;

function nestedFiletype(lang: string): NestedFiletype | undefined {
  const filetype = codeFiletype(lang);
  return filetype === "markdown" ? undefined : filetype;
}

function tokenizeMarkdownInline(s: Scanner, lineStart: number, lineEnd: number): void {
  let k = lineStart;
  while (k < lineEnd) {
    const c = s.text.charCodeAt(k);
    if (c === C_BSLASH && k + 1 < lineEnd) {
      s.emit(k, k + 2, "syntaxEscape");
      k += 2;
      continue;
    }
    // Inline code `...`
    if (c === C_BTICK) {
      const start = k;
      let ticks = 0;
      while (k < lineEnd && s.text.charCodeAt(k) === C_BTICK) {
        ticks++;
        k++;
      }
      const close = "`".repeat(ticks);
      const end = s.text.indexOf(close, k);
      if (end >= 0 && end + ticks <= lineEnd) {
        k = end + ticks;
        s.emit(start, k, "syntaxString");
      } else {
        s.emit(start, start + ticks, "syntaxPunctuation");
      }
      continue;
    }
    // Wiki link [[...]]
    if (c === C_LBRACK && s.text.charCodeAt(k + 1) === C_LBRACK) {
      const end = s.text.indexOf("]]", k + 2);
      if (end >= 0 && end + 2 <= lineEnd) {
        s.emit(k, end + 2, "syntaxLink");
        k = end + 2;
        continue;
      }
    }
    // Standard markdown link [text](url)
    if (c === C_LBRACK) {
      const closeBrack = s.text.indexOf("]", k + 1);
      if (
        closeBrack >= 0 &&
        closeBrack < lineEnd &&
        s.text.charCodeAt(closeBrack + 1) === C_LPAREN
      ) {
        const closeParen = s.text.indexOf(")", closeBrack + 2);
        if (closeParen >= 0 && closeParen < lineEnd) {
          s.emit(k, closeBrack + 1, "syntaxLink");
          s.emit(closeBrack + 1, closeBrack + 2, "syntaxPunctuation");
          s.emit(closeBrack + 2, closeParen, "syntaxLink");
          s.emit(closeParen, closeParen + 1, "syntaxPunctuation");
          k = closeParen + 1;
          continue;
        }
      }
    }
    // Autolink <https://...>
    if (
      c === C_LT &&
      (s.text.startsWith("http://", k + 1) || s.text.startsWith("https://", k + 1))
    ) {
      const end = s.text.indexOf(">", k + 1);
      if (end >= 0 && end < lineEnd) {
        s.emit(k, end + 1, "syntaxLink");
        k = end + 1;
        continue;
      }
    }
    // Bare URL https://... or http://...
    if (
      (s.text.startsWith("https://", k) || s.text.startsWith("http://", k)) &&
      (k === lineStart || isSpace(s.text.charCodeAt(k - 1)))
    ) {
      const start = k;
      while (k < lineEnd && !isWhitespace(s.text.charCodeAt(k))) k++;
      s.emit(start, k, "syntaxLink");
      continue;
    }
    // Emphasis / strong / strike markers: **, __, ~~, *, _
    if (c === C_STAR || c === 126 /* ~ */) {
      const start = k;
      while (k < lineEnd && s.text.charCodeAt(k) === c) k++;
      s.emit(start, k, "syntaxPunctuation");
      continue;
    }
    k++;
  }
}

export function tokenizeMarkdown(
  text: string,
  tokenizeNested: (filetype: NestedFiletype, text: string) => TokenSpan[],
): TokenSpan[] {
  const s = new Scanner(text);
  let fenceChar = 0;
  let fenceLen = 0;
  let fenceLang: NestedFiletype | undefined;
  let fenceBodyStart = -1;

  while (s.i < s.len) {
    const lineStart = s.i;
    let lineEnd = text.indexOf("\n", lineStart);
    if (lineEnd < 0) lineEnd = s.len;
    const nextLine = lineEnd < s.len ? lineEnd + 1 : lineEnd;

    let lead = lineStart;
    while (lead < lineEnd && lead - lineStart < 3 && text.charCodeAt(lead) === C_SPACE) lead++;

    // Inside a fenced code block
    if (fenceChar !== 0) {
      let fEnd = lead;
      while (fEnd < lineEnd && text.charCodeAt(fEnd) === fenceChar) fEnd++;
      if (fEnd - lead >= fenceLen && text.slice(fEnd, lineEnd).trim().length === 0) {
        if (fenceBodyStart >= 0 && lineStart > fenceBodyStart) {
          if (fenceLang !== undefined) {
            for (const span of tokenizeNested(fenceLang, text.slice(fenceBodyStart, lineStart))) {
              s.emit(fenceBodyStart + span.start, fenceBodyStart + span.end, span.token);
            }
          } else {
            s.emit(fenceBodyStart, lineStart, "syntaxString");
          }
        }
        s.emit(lead, fEnd, "syntaxPunctuation");
        fenceChar = 0;
        fenceLen = 0;
        fenceLang = undefined;
        fenceBodyStart = -1;
      }
      s.i = nextLine;
      continue;
    }

    const first = text.charCodeAt(lead);

    // Fenced code opening: ``` or ~~~
    if (first === C_BTICK || first === 126 /* ~ */) {
      let fEnd = lead;
      while (fEnd < lineEnd && text.charCodeAt(fEnd) === first) fEnd++;
      if (fEnd - lead >= 3) {
        s.emit(lead, fEnd, "syntaxPunctuation");
        const info = text.slice(fEnd, lineEnd).trim();
        const langWord = info.split(/\s+/)[0] ?? "";
        if (langWord.length > 0) {
          const langStart = text.indexOf(langWord, fEnd);
          if (langStart >= 0 && langStart + langWord.length <= lineEnd) {
            s.emit(langStart, langStart + langWord.length, "syntaxType");
          }
        }
        fenceChar = first;
        fenceLen = fEnd - lead;
        fenceLang = nestedFiletype(langWord);
        fenceBodyStart = nextLine;
        s.i = nextLine;
        continue;
      }
    }

    // ATX heading: # .. ######
    if (first === C_HASH) {
      let hEnd = lead;
      while (hEnd < lineEnd && text.charCodeAt(hEnd) === C_HASH && hEnd - lead < 6) hEnd++;
      if (hEnd === lineEnd || isSpace(text.charCodeAt(hEnd))) {
        s.emit(lead, lineEnd, "syntaxHeading");
        s.i = nextLine;
        continue;
      }
    }

    // Block quote: >
    if (first === C_GT) {
      s.emit(lead, lineEnd, "syntaxComment");
      s.i = nextLine;
      continue;
    }

    // Hacopa directives: ::: or ::
    if (first === C_COLON && text.charCodeAt(lead + 1) === C_COLON) {
      let dEnd = lead + 2;
      if (text.charCodeAt(dEnd) === C_COLON) dEnd++;
      while (dEnd < lineEnd && isSpace(text.charCodeAt(dEnd))) dEnd++;
      while (
        dEnd < lineEnd &&
        (isIdentPart(text.charCodeAt(dEnd)) || text.charCodeAt(dEnd) === C_MINUS)
      ) {
        dEnd++;
      }
      s.emit(lead, dEnd, "syntaxKeyword");
      s.i = nextLine;
      continue;
    }

    // Thematic break: --- / *** / ___
    const trimmed = text.slice(lead, lineEnd).trim();
    if (
      trimmed.length >= 3 &&
      (trimmed.replace(/[- \t]/g, "") === "" ||
        trimmed.replace(/[* \t]/g, "") === "" ||
        trimmed.replace(/[_ \t]/g, "") === "")
    ) {
      s.emit(lead, lineEnd, "syntaxPunctuation");
      s.i = nextLine;
      continue;
    }

    // Bullet / ordered list marker (+ optional GFM task box)
    let inlineStart = lead;
    let markerPos = lineStart;
    while (markerPos < lineEnd && isSpace(text.charCodeAt(markerPos))) markerPos++;
    const mc = text.charCodeAt(markerPos);
    if (
      (mc === C_MINUS || mc === C_STAR || mc === C_PLUS) &&
      isSpace(text.charCodeAt(markerPos + 1))
    ) {
      s.emit(markerPos, markerPos + 1, "syntaxKeyword");
      inlineStart = markerPos + 2;
      if (
        text.charCodeAt(inlineStart) === C_LBRACK &&
        (text.charCodeAt(inlineStart + 1) === C_SPACE ||
          text.charCodeAt(inlineStart + 1) === 120 /* x */ ||
          text.charCodeAt(inlineStart + 1) === 88) /* X */ &&
        text.charCodeAt(inlineStart + 2) === C_RBRACK
      ) {
        s.emit(inlineStart, inlineStart + 3, "syntaxKeyword");
        inlineStart += 3;
      }
    } else if (isDigit(mc)) {
      let numEnd = markerPos;
      while (numEnd < lineEnd && isDigit(text.charCodeAt(numEnd))) numEnd++;
      if (
        (text.charCodeAt(numEnd) === C_DOT || text.charCodeAt(numEnd) === C_RPAREN) &&
        isSpace(text.charCodeAt(numEnd + 1))
      ) {
        s.emit(markerPos, numEnd + 1, "syntaxKeyword");
        inlineStart = numEnd + 2;
      }
    }

    tokenizeMarkdownInline(s, inlineStart, lineEnd);
    s.i = nextLine;
  }

  // Unclosed fence at EOF
  if (fenceChar !== 0 && fenceBodyStart >= 0 && fenceBodyStart < s.len) {
    if (fenceLang !== undefined) {
      for (const span of tokenizeNested(fenceLang, text.slice(fenceBodyStart))) {
        s.emit(fenceBodyStart + span.start, fenceBodyStart + span.end, span.token);
      }
    } else {
      s.emit(fenceBodyStart, s.len, "syntaxString");
    }
  }
  return s.spans;
}
