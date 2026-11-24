// A GFM table on lines: one line a row, each cell cut with `…` to its column. Pure.
import type { Cell, TableBlock } from "../../../core/markdown/segments.ts";
import { cutRuns, padRuns, type Run, type RunStyle, runsWidth } from "./runs.ts";
import { tokenStyle } from "./wrap.ts";

const BORDER: RunStyle = { fg: "border" };
const PLAIN: RunStyle = { fg: "text" };
const HEADER: RunStyle = { fg: "text", bold: true };
const SEPARATOR = " │ ";
const SEPARATOR_CELLS = 3;

/** The cell's text on one line: its tokens as runs, line breaks as spaces. */
function cellRuns(cell: Cell | undefined, base: RunStyle, segment: string): Run[] {
  const runs: Run[] = [];
  let column = 0;
  for (const token of cell?.tokens ?? []) {
    const text = token.text.replace(/[\n\t]/g, " ");
    if (text.length > 0) {
      runs.push({ text, style: tokenStyle(token, base), segment, column });
    }
    column += Bun.stringWidth(token.text);
  }
  return runs;
}

/**
 * The widths of the columns shown: each as wide as its widest cell, and when they do not fit, the
 * widest cut first, down to one cell. Columns past those that fit at one cell are left out.
 */
function columnWidths(natural: number[], width: number): number[] {
  const fits = Math.max(1, Math.floor((width + SEPARATOR_CELLS) / (1 + SEPARATOR_CELLS)));
  const shown = natural.slice(0, fits).map((cells) => Math.max(1, cells));
  const room = Math.max(shown.length, width - SEPARATOR_CELLS * (shown.length - 1));
  const total = shown.reduce((sum, cells) => sum + cells, 0);
  if (total <= room) return shown;
  // Give each column its natural width up to an equal share of what is left, smallest first.
  const order = shown.map((_, index) => index).sort((a, b) => (shown[a] ?? 0) - (shown[b] ?? 0));
  const out = shown.slice();
  let left = room;
  for (const [rank, index] of order.entries()) {
    const share = Math.floor(left / (order.length - rank));
    const cells = Math.min(shown[index] ?? 1, Math.max(1, share));
    out[index] = cells;
    left -= cells;
  }
  return out;
}

function aligned(
  runs: Run[],
  width: number,
  align: "left" | "center" | "right" | undefined,
): Run[] {
  const shown = cutRuns(runs, width, true);
  const gap = Math.max(0, width - runsWidth(shown));
  if (gap === 0) return shown;
  const pad = (cells: number): Run[] =>
    cells > 0 ? [{ text: " ".repeat(cells), style: PLAIN }] : [];
  if (align === "right") return [...pad(gap), ...shown];
  if (align === "center") {
    const before = Math.floor(gap / 2);
    return [...pad(before), ...shown, ...pad(gap - before)];
  }
  return padRuns(shown, width, PLAIN);
}

/**
 * The table's lines at `width` cells: the header in bold, a rule under it, then a line a row. `key`
 * is the block's segment key prefix: a cell's segment is `<key>:<row>.<column>`, the header row 0.
 */
export function tableLines(table: TableBlock, base: RunStyle, width: number, key: string): Run[][] {
  const rows = [table.header, ...table.rows];
  let columns = table.header.length;
  for (const row of table.rows) columns = Math.max(columns, row.length);
  const fits = Math.max(1, Math.floor((width + SEPARATOR_CELLS) / (1 + SEPARATOR_CELLS)));
  const count = Math.min(columns, fits);
  const runs = rows.map((row, r) =>
    Array.from({ length: count }, (_, c) =>
      cellRuns(row[c], r === 0 ? { ...base, ...HEADER, fg: base.fg } : base, `${key}:${r}.${c}`),
    ),
  );
  const natural = Array.from({ length: count }, () => 0);
  for (const row of runs) {
    for (const [c, cell] of row.entries()) natural[c] = Math.max(natural[c] ?? 0, runsWidth(cell));
  }
  const widths = columnWidths(natural, width);
  const line = (cellsOf: Run[][]): Run[] => {
    const out: Run[] = [];
    for (const [c, cells] of widths.entries()) {
      if (c > 0) out.push({ text: SEPARATOR, style: BORDER });
      out.push(...aligned(cellsOf[c] ?? [], cells, table.align[c]));
    }
    return out;
  };
  const rule: Run[] = [
    { text: widths.map((cells) => "─".repeat(cells)).join("─┼─"), style: BORDER },
  ];
  const [header = [], ...body] = runs;
  return [line(header), rule, ...body.map(line)];
}
