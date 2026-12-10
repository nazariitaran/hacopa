import { type LineRange, type LineSlice, parseLineRange } from "../core/line-range.ts";
import { usageError } from "./args.ts";
import type { CallLine } from "./registry.ts";

/** `--lines`, checked before the project opens; its value is not echoed. */
export function linesFlag(line: CallLine, command: string): LineRange | undefined {
  const value = line.string("lines");
  if (value === undefined) return undefined;
  const range = parseLineRange(value);
  if (range === undefined) {
    throw usageError("--lines takes a line range: N-M, N- or N, from line 1", command.split(" "), {
      flag: "--lines",
    });
  }
  return range;
}

/** The body as text output shows it with a range: which lines, of how many, then those lines. */
export function sliceText(slice: LineSlice): string {
  const head = `lines ${slice.from}-${slice.to} of ${slice.total}`;
  return `${head}\n${slice.text}\n`;
}
