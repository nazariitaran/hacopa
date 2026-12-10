import { bodyLines } from "./body-lines.ts";
import { HacopaError } from "./errors.ts";

/** Lines `from` to `to` of a body, numbered from 1; `to` is `null` for "to the end". */
export interface LineRange {
  readonly from: number;
  readonly to: number | null;
}

/** The lines a range picked out of a body, and how many lines the body has. */
export interface LineSlice {
  readonly from: number;
  readonly to: number;
  readonly total: number;
  readonly text: string;
}

const RANGE = /^([1-9][0-9]*)(?:(-)([1-9][0-9]*)?)?$/;

/** `N-M`, `N-` (to the end) or `N` (one line); `undefined` for anything else. */
export function parseLineRange(text: string): LineRange | undefined {
  const match = RANGE.exec(text);
  if (match === null) return undefined;
  const from = Number(match[1]);
  if (!Number.isSafeInteger(from)) return undefined;
  if (match[2] === undefined) return { from, to: from };
  if (match[3] === undefined) return { from, to: null };
  const to = Number(match[3]);
  if (!Number.isSafeInteger(to) || to < from) return undefined;
  return { from, to };
}

/** A range that runs past the end stops at the last line; one that starts past it is refused. */
export function sliceLines(
  body: string | null | undefined,
  range: LineRange,
  what: string,
): LineSlice {
  const lines = bodyLines(body);
  const total = lines.length;
  if (range.from > total) {
    throw new HacopaError(
      "validation",
      `line ${range.from} is past the end: the ${what} has ${total} line${total === 1 ? "" : "s"}`,
      { rule: "line-range", total },
    );
  }
  const to = range.to === null ? total : Math.min(range.to, total);
  return { from: range.from, to, total, text: lines.slice(range.from - 1, to).join("\n") };
}
