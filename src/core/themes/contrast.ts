import { HacopaError } from "../errors.ts";
import { COLOUR_TOKENS, type ColourToken, type Theme } from "./tokens.ts";

export interface ContrastPair {
  readonly fg: ColourToken;
  readonly bg: ColourToken;
  readonly minimum: number;
}

/** The backgrounds a widget draws on: the cursor row is `selection` with focus, `surface` without. */
const BACKGROUNDS: readonly ColourToken[] = ["background", "surface", "selection"];

/** The reader highlight backgrounds, which carry both prose and syntax-highlighted code. */
const COMMENT_BACKGROUNDS: readonly ColourToken[] = ["commentHighlight", "commentActive"];

const COLOURED: readonly ColourToken[] = [
  "mutedText",
  "accent",
  "focus",
  "error",
  "warning",
  "success",
  "statusBacklog",
  "statusUnstarted",
  "statusStarted",
  "statusComplete",
];

/** The colours of highlighted code, which is drawn on `surface` and comment highlights. */
const SYNTAX: readonly ColourToken[] = COLOUR_TOKENS.filter((token) => token.startsWith("syntax"));

/** The pairs the contrast check measures, with the WCAG ratio each needs. */
export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  ...BACKGROUNDS.map((bg): ContrastPair => ({ fg: "text", bg, minimum: 4.5 })),
  ...BACKGROUNDS.flatMap((bg) => COLOURED.map((fg): ContrastPair => ({ fg, bg, minimum: 3 }))),
  ...SYNTAX.map((fg): ContrastPair => ({ fg, bg: "surface", minimum: 3 })),
  ...COMMENT_BACKGROUNDS.map((bg): ContrastPair => ({ fg: "text", bg, minimum: 4.5 })),
  ...COMMENT_BACKGROUNDS.flatMap((bg) =>
    COLOURED.map((fg): ContrastPair => ({ fg, bg, minimum: 3 })),
  ),
  ...COMMENT_BACKGROUNDS.flatMap((bg) =>
    SYNTAX.map((fg): ContrastPair => ({ fg, bg, minimum: 3 })),
  ),
  { fg: "background", bg: "caret", minimum: 4.5 },
];

function channel(value: number): number {
  const s = value / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2 relative luminance of a `#rrggbb` colour. */
function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return (
    0.2126 * channel((n >> 16) & 0xff) +
    0.7152 * channel((n >> 8) & 0xff) +
    0.0722 * channel(n & 0xff)
  );
}

/** The WCAG 2 contrast ratio of two `#rrggbb` colours, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export interface MeasuredPair extends ContrastPair {
  readonly ratio: number;
}

export function measureContrast(theme: Theme): MeasuredPair[] {
  return CONTRAST_PAIRS.map((pair) => ({
    ...pair,
    ratio: contrastRatio(theme.colours[pair.fg], theme.colours[pair.bg]),
  }));
}

/** Refuses a theme with a pair under its ratio; the error names the first such pair. */
export function checkContrast(theme: Theme): void {
  const low = measureContrast(theme).find((pair) => pair.ratio < pair.minimum);
  if (low === undefined) return;
  throw new HacopaError(
    "validation",
    `the theme "${theme.name}": ${low.fg} on ${low.bg} has a contrast of ${low.ratio.toFixed(2)}, under ${low.minimum}`,
    { rule: "theme-contrast", fg: low.fg, bg: low.bg },
  );
}
