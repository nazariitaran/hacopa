import { type LineRange, type LineSlice, parseLineRange } from "../core/line-range.ts";
import { usageError } from "./args.ts";
import type { CallLine } from "./registry.ts";

/** Checked before the project opens; its value is not echoed. */
export function linesFlag(line: CallLine): LineRange | undefined {
  const value = line.string("lines");
  if (value === undefined) return undefined;
  const range = parseLineRange(value);
  if (range === undefined) {
    throw usageError("--lines takes a line range: N-M, N- or N, from line 1", line.commandPath, {
      flag: "--lines",
    });
  }
  return range;
}

export function sliceText(slice: LineSlice): string {
  const head = `lines ${slice.from}-${slice.to} of ${slice.total}`;
  return `${head}\n${slice.text}\n`;
}
