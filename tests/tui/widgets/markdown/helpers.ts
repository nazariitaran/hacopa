import { ICONS } from "../../../../src/core/icons.ts";
import { parsePage } from "../../../../src/core/markdown/segments.ts";
import { type LayoutOptions, layoutPage } from "../../../../src/tui/widgets/markdown/layout.ts";
import type { PageLayout, PageLine, RunStyle } from "../../../../src/tui/widgets/markdown/runs.ts";

/** The page's source laid out at a width, with the unicode icons and its own source lines. */
export function laidOut(
  source: string,
  width: number,
  options: Partial<LayoutOptions> = {},
): PageLayout {
  const lines = source.split(/\r\n|\r|\n/);
  return layoutPage(parsePage(source), {
    width,
    icons: ICONS.unicode,
    sourceLine: (line) => lines[line] ?? "",
    ...options,
  });
}

export function lineText(line: PageLine): string {
  return line.runs.map((run) => run.text).join("");
}

/** Each line's text, its spaces at the end trimmed. */
export function texts(layout: PageLayout): string[] {
  return layout.lines.map((line) => lineText(line).trimEnd());
}

/** A style as a person reads it: its token, `on` its background, then its attributes. */
export function styleName(style: RunStyle): string {
  const parts: string[] = [style.fg];
  if (style.bg !== undefined) parts.push(`on ${style.bg}`);
  for (const flag of ["bold", "italic", "underline", "strike"] as const) {
    if (style[flag] === true) parts.push(flag);
  }
  return parts.join(" ");
}

/**
 * The layout as a person reads it in a diff: each line's text, then its runs with their styles; a
 * run of blank cells with no background is left out.
 */
export function describeLayout(layout: PageLayout): string {
  const out: string[] = [];
  for (const [index, line] of layout.lines.entries()) {
    out.push(`${String(index).padStart(4)} ${lineText(line)}`);
    for (const run of line.runs) {
      if (run.text.trim() === "" && run.style.bg === undefined) continue;
      out.push(`       ${styleName(run.style)}: ${JSON.stringify(run.text)}`);
    }
  }
  return out.join("\n");
}

/** The styles of the runs whose text, its spaces at both ends trimmed, is `text`. */
export function stylesOf(layout: PageLayout, text: string): string[] {
  return layout.lines.flatMap((line) =>
    line.runs.filter((run) => run.text.trim() === text).map((run) => styleName(run.style)),
  );
}
