// A progress bar's cells. Pure, so the TUI reader, widget kit and markdown exporter share it.

export const PROGRESS_DONE_CELL = "█";
export const PROGRESS_LEFT_CELL = "░";

/**
 * The cells of a bar `width` wide that `done` of `total` fills: at least one once any is done, and
 * not all until all are. None with nothing to count.
 */
export function filledCells(done: number, total: number, width: number): number {
  if (total <= 0 || width <= 0) return 0;
  let filled = Math.round((Math.min(done, total) / total) * width);
  if (done > 0 && filled === 0) filled = 1;
  if (done < total && filled === width && width >= 2) filled = width - 1;
  return filled;
}
