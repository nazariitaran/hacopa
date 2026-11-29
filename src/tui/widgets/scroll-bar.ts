/** The geometry of OpenTUI's scrollbar. */
export interface ScrollBarSlot {
  scrollSize: number;
  viewportSize: number;
  scrollPosition: number;
}

/**
 * Sets how many rows a scrollbar covers and how many show; every size goes through here. OpenTUI
 * (0.9.2 to 0.9.9) sizes the thumb only when the view's size changes, cut to what could scroll at that moment,
 * so rows that arrive after the view would leave the thumb at its smallest.
 */
export function sizeScrollBar(bar: ScrollBarSlot, rows: number, view: number): void {
  // A scroll or a cursor move changes neither, and the thumb is sized for them already.
  if (bar.scrollSize === rows && bar.viewportSize === view) return;
  bar.scrollSize = rows;
  // The size it has already is ignored, so it takes another first. Rows that fit have no thumb.
  if (rows > view) bar.viewportSize = 0;
  bar.viewportSize = view;
}
