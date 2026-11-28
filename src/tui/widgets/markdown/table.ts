// A GFM table on lines: each cell wrapped to its column, a row as tall as its tallest cell. Pure.
import type { Cell, TableBlock } from "../../../core/markdown/segments.ts";
import { cutRuns, padRuns, type Run, type RunStyle, runsWidth } from "./runs.ts";
import { type TokenLooks, tokenStyle, wrapTokens } from "./wrap.ts";

const BORDER: RunStyle = { fg: "border" };
const PLAIN: RunStyle = { fg: "text" };
const HEADER: RunStyle = { fg: "text", bold: true };
const SEPARATOR = " │ ";
const SEPARATOR_CELLS = 3;

/** What a header cell's text is drawn on, in a block whose text has `base`. */
export function headerBase(base: RunStyle): RunStyle {
  return { ...base, ...HEADER, fg: base.fg };
}

/** The cell's text on one line, for its width: its tokens as runs, line breaks as spaces. */
function cellRuns(
  cell: Cell | undefined,
  base: RunStyle,
  segment: string,
  looks: TokenLooks | undefined,
): Run[] {
  const runs: Run[] = [];
  let column = 0;
  for (const token of cell?.tokens ?? []) {
    const text = token.text.replace(/[\n\t]/g, " ");
    const look = looks?.get(token);
    const style = look?.style ?? tokenStyle(token, base);
    if (text.length > 0) runs.push({ text, style, segment, column });
    if (look?.after !== undefined) runs.push({ text: look.after, style });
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
  base: RunStyle,
): Run[] {
  const shown = cutRuns(runs, width, true, base);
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
 * The table's lines at `width` cells: the header in bold, a rule under it, then the rows, with a
 * rule between them once any row takes more than one line. `key` is the block's segment key prefix:
 * a cell's segment is `<key>:<row>.<column>`, the header row 0. `looks` gives tokens drawn in place
 * of `tokenStyle()`, with what they add.
 */
export function tableLines(
  table: TableBlock,
  base: RunStyle,
  width: number,
  key: string,
  looks?: TokenLooks,
): Run[][] {
  const rows = [table.header, ...table.rows];
  let columns = table.header.length;
  for (const row of table.rows) columns = Math.max(columns, row.length);
  const fits = Math.max(1, Math.floor((width + SEPARATOR_CELLS) / (1 + SEPARATOR_CELLS)));
  const count = Math.min(columns, fits);
  const header = headerBase(base);
  const runs = rows.map((row, r) =>
    Array.from({ length: count }, (_, c) =>
      cellRuns(row[c], r === 0 ? header : base, `${key}:${r}.${c}`, looks),
    ),
  );
  const natural = Array.from({ length: count }, () => 0);
  for (const row of runs) {
    for (const [c, cell] of row.entries()) natural[c] = Math.max(natural[c] ?? 0, runsWidth(cell));
  }
  const widths = columnWidths(natural, width);
  const rowLines = (row: readonly Cell[], r: number): Run[][] => {
    const style = r === 0 ? header : base;
    const wrapped = widths.map((cells, c) => {
      const tokens = row[c]?.tokens ?? [];
      return tokens.length === 0 ? [] : wrapTokens(tokens, style, cells, `${key}:${r}.${c}`, looks);
    });
    const height = Math.max(1, ...wrapped.map((lines) => lines.length));
    return Array.from({ length: height }, (_, at) => {
      const out: Run[] = [];
      for (const [c, cells] of widths.entries()) {
        if (c > 0) out.push({ text: SEPARATOR, style: BORDER });
        out.push(...aligned(wrapped[c]?.[at] ?? [], cells, table.align[c], style));
      }
      return out;
    });
  };
  const rule: Run[] = [
    { text: widths.map((cells) => "─".repeat(cells)).join("─┼─"), style: BORDER },
  ];
  const [head = [], ...body] = rows.map(rowLines);
  const ruled = body.some((lines) => lines.length > 1);
  return [
    ...head,
    rule,
    ...body.flatMap((lines, r) => (ruled && r > 0 ? [rule, ...lines] : lines)),
  ];
}
