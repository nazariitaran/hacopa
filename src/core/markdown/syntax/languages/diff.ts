// Unified diffs, as git and diff -u write them.

import { C_AT, C_BSLASH, C_CR, C_MINUS, C_PLUS, C_SPACE } from "../chars.ts";
import { Scanner, type TokenSpan } from "../scanner.ts";

const DIFF_HUNK = /@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/y;
const DIFF_HEADERS = [
  "diff ",
  "index ",
  "--- ",
  "+++ ",
  "old mode ",
  "new mode ",
  "deleted file mode ",
  "new file mode ",
  "copy from ",
  "copy to ",
  "rename from ",
  "rename to ",
  "similarity index ",
  "dissimilarity index ",
  "Binary files ",
];

export function tokenizeDiff(text: string): TokenSpan[] {
  const s = new Scanner(text);
  // Lines left in a hunk whose header gives its sizes. Inside one, `--- x` is a deleted line, not a
  // file header; a hunk without sizes, as hand-written diffs often have, falls back to the prefixes.
  let oldLeft = 0;
  let newLeft = 0;
  while (s.i < s.len) {
    const start = s.i;
    const nl = text.indexOf("\n", start);
    const next = nl < 0 ? s.len : nl + 1;
    let end = nl < 0 ? s.len : nl;
    if (end > start && text.charCodeAt(end - 1) === C_CR) end--;
    const c = text.charCodeAt(start);
    if (oldLeft > 0 || newLeft > 0) {
      if (c === C_PLUS) {
        s.emit(start, end, "syntaxInserted");
        newLeft--;
      } else if (c === C_MINUS) {
        s.emit(start, end, "syntaxDeleted");
        oldLeft--;
      } else if (c === C_BSLASH) {
        s.emit(start, end, "syntaxComment");
      } else if (c === C_SPACE || start === end) {
        oldLeft--;
        newLeft--;
      } else {
        oldLeft = 0;
        newLeft = 0;
        continue;
      }
      if (oldLeft < 0) oldLeft = 0;
      if (newLeft < 0) newLeft = 0;
    } else if (c === C_AT && text.startsWith("@@", start)) {
      DIFF_HUNK.lastIndex = start;
      const hunk = DIFF_HUNK.exec(text);
      if (hunk !== null) {
        oldLeft = hunk[1] === undefined ? 1 : Number(hunk[1]);
        newLeft = hunk[2] === undefined ? 1 : Number(hunk[2]);
        s.emit(start, DIFF_HUNK.lastIndex, "syntaxKeyword");
      } else {
        const close = text.lastIndexOf("@@", end - 2);
        s.emit(start, close >= start + 2 ? close + 2 : end, "syntaxKeyword");
      }
    } else if (DIFF_HEADERS.some((h) => text.startsWith(h, start))) {
      s.emit(start, end, "syntaxHeading");
    } else if (c === C_PLUS) {
      s.emit(start, end, "syntaxInserted");
    } else if (c === C_MINUS) {
      s.emit(start, end, "syntaxDeleted");
    } else if (c === C_BSLASH) {
      s.emit(start, end, "syntaxComment");
    }
    s.i = next;
  }
  return s.spans;
}
