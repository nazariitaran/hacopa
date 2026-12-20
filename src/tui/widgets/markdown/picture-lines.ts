import { CELL_BOLD, type CellPicture } from "../../../core/drawing/picture.ts";
import type { PageLine, Run, RunStyle } from "./runs.ts";

/**
 * The picture as page lines, a line a row and a run for each stretch of cells drawn alike. A cell on
 * `background` has no `bg`, so the page's own background shows there. The runs belong to no segment.
 */
export function pictureLines(picture: CellPicture): PageLine[] {
  const { width, height, chars, fg, bg, attributes } = picture;
  const lines: PageLine[] = [];
  for (let y = 0; y < height; y++) {
    const runs: Run[] = [];
    let text = "";
    let style: RunStyle | null = null;
    let key = "";
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      // The cell a wide grapheme covers is drawn by that grapheme's run.
      if (chars[i] === "") continue;
      const front = fg[i] ?? "text";
      const back = bg[i] ?? "background";
      const bold = ((attributes[i] ?? 0) & CELL_BOLD) !== 0;
      const cellKey = `${front} ${back} ${bold}`;
      if (cellKey !== key) {
        if (style !== null) runs.push({ text, style });
        key = cellKey;
        text = "";
        style = {
          fg: front,
          ...(back === "background" ? {} : { bg: back }),
          ...(bold ? { bold: true as const } : {}),
        };
      }
      text += chars[i] ?? " ";
    }
    if (style !== null) runs.push({ text, style });
    lines.push({ runs });
  }
  return lines;
}
