const ESC = 0x1b;
const BEL = 0x07;
const ST = 0x9c;
const CSI_8BIT = 0x9b;
const STRING_8BIT = new Set([0x90, 0x98, 0x9d, 0x9e, 0x9f]);
const STRING_INTRODUCERS = new Set(["]", "P", "X", "^", "_"].map((c) => c.charCodeAt(0)));
const LEFT_BRACKET = 0x5b;
const BACKSLASH = 0x5c;

function isControl(c: number): boolean {
  return (c < 0x20 && c !== 0x0a && c !== 0x09) || (c >= 0x7f && c <= 0x9f);
}

/** Returns the index after a CSI body that starts at `i`. */
function skipCsi(text: string, i: number): number {
  let j = i;
  while (j < text.length) {
    const c = text.charCodeAt(j);
    if (c >= 0x20 && c <= 0x3f) j++;
    else if (c >= 0x40 && c <= 0x7e) return j + 1;
    else return j;
  }
  return j;
}

/** Returns the index after an OSC, DCS, SOS, PM or APC body that starts at `i`. */
function skipString(text: string, i: number): number {
  for (let j = i; j < text.length; j++) {
    const c = text.charCodeAt(j);
    if (c === BEL || c === ST) return j + 1;
    if (c === ESC && text.charCodeAt(j + 1) === BACKSLASH) return j + 2;
  }
  return text.length;
}

/** Returns the index after an escape sequence whose ESC is at `i`. */
function skipEscape(text: string, i: number): number {
  const next = text.charCodeAt(i + 1);
  if (next === LEFT_BRACKET) return skipCsi(text, i + 2);
  if (STRING_INTRODUCERS.has(next)) return skipString(text, i + 2);
  let j = i + 1;
  while (j < text.length && text.charCodeAt(j) >= 0x20 && text.charCodeAt(j) <= 0x2f) j++;
  const final = text.charCodeAt(j);
  return final >= 0x30 && final <= 0x7e ? j + 1 : j;
}

/**
 * Removes terminal escape sequences and every C0 and C1 control character except newline and tab.
 * A single forward scan, so hostile input costs linear time.
 */
export function sanitize(text: string): string {
  let out = "";
  let runStart = 0;
  let i = 0;
  while (i < text.length) {
    const c = text.charCodeAt(i);
    if (!isControl(c)) {
      i++;
      continue;
    }
    out += text.slice(runStart, i);
    if (c === ESC) i = skipEscape(text, i);
    else if (c === CSI_8BIT) i = skipCsi(text, i + 1);
    else if (STRING_8BIT.has(c)) i = skipString(text, i + 1);
    else i++;
    runStart = i;
  }
  return runStart === 0 ? text : out + text.slice(runStart);
}
