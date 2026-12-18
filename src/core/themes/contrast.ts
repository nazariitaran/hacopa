import { HacopaError } from "../errors.ts";
import { STATUS_CATEGORIES } from "../status.ts";
import {
  COLOUR_TOKENS,
  type ColourToken,
  PLAN_CARD_TOKENS,
  STATUS_TOKENS,
  type Theme,
} from "./tokens.ts";

export interface ContrastPair {
  readonly fg: ColourToken;
  readonly bg: ColourToken;
  readonly minimum: number;
}

/** The backgrounds a widget draws on: the cursor row is `selection` with focus, `surface` without. */
const BACKGROUNDS: readonly ColourToken[] = ["background", "surface", "selection"];

/** The reader highlight backgrounds, which carry both prose and syntax-highlighted code. */
const HIGHLIGHT_BACKGROUNDS: readonly ColourToken[] = [
  "commentHighlight",
  "commentActive",
  "searchMatch",
];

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
  "planReady",
  "planBlocked",
];

/** The colours of highlighted code, which is drawn on `surface` and reader highlights. */
const SYNTAX: readonly ColourToken[] = COLOUR_TOKENS.filter((token) => token.startsWith("syntax"));

const STATUSES: readonly ColourToken[] = STATUS_CATEGORIES.map(
  (category) => STATUS_TOKENS[category],
);

/** The plan's lanes are bands of `background` and `surface`, which its edges cross. */
const PLAN_LANES: readonly ColourToken[] = ["background", "surface"];
const PLAN_EDGES: readonly ColourToken[] = ["planFaded", "planNeeds", "planUnblocks"];
const TRACE_SIDES: readonly ColourToken[] = ["planNeeds", "planUnblocks"];

/**
 * A card draws its title in `text`, its second line in `mutedText`, its mark in its category's
 * colour and its bar in that colour or a trace side's. The selected card can be of any category.
 * A faded or outside card draws in `planFaded`, and an outside card can be on the needs side.
 */
const PLAN_CARD_PAIRS: readonly ContrastPair[] = [
  ...STATUS_CATEGORIES.flatMap((category): ContrastPair[] => {
    const bg = PLAN_CARD_TOKENS[category];
    return [
      { fg: "text", bg, minimum: 4.5 },
      ...["mutedText" as const, STATUS_TOKENS[category], ...TRACE_SIDES].map(
        (fg): ContrastPair => ({ fg, bg, minimum: 3 }),
      ),
    ];
  }),
  { fg: "text", bg: "planCardSelected", minimum: 4.5 },
  ...["mutedText" as const, "focus" as const, ...STATUSES, ...TRACE_SIDES].map(
    (fg): ContrastPair => ({ fg, bg: "planCardSelected", minimum: 3 }),
  ),
  { fg: "planFaded", bg: "planCardFaded", minimum: 3 },
  { fg: "planFaded", bg: "planCardOutside", minimum: 3 },
  { fg: "planNeeds", bg: "planCardOutside", minimum: 3 },
  ...PLAN_LANES.flatMap((bg) => PLAN_EDGES.map((fg): ContrastPair => ({ fg, bg, minimum: 3 }))),
];

/**
 * What a diagram fades while something else is focused: lines and labels on `background`, boxes
 * filled with `surface`. Its tones draw in coloured tokens, and a focused box on `selection`.
 */
const DIAGRAM_PAIRS: readonly ContrastPair[] = (["background", "surface"] as const).map(
  (bg): ContrastPair => ({ fg: "diagramFaded", bg, minimum: 3 }),
);

/**
 * Non-text UI indicators that carry meaning on their own (WCAG 1.4.11, 3:1): the field edge where
 * a text field has no other boundary, the keyboard caret on every background it crosses, the active
 * search match on `surface` (its contrast on `background` is checked at 4.5:1 below), and the Docs
 * tree's folder and page icons on the rows they sit in. Focus indicators (`focus` on `background`,
 * `surface` and `selection`) are checked in `COLOURED`; decorative `border` stays subtle.
 */
const NON_TEXT_PAIRS: readonly ContrastPair[] = [
  { fg: "fieldBorder", bg: "background", minimum: 3 },
  { fg: "fieldBorder", bg: "surface", minimum: 3 },
  ...BACKGROUNDS.map((bg): ContrastPair => ({ fg: "caret", bg, minimum: 3 })),
  ...HIGHLIGHT_BACKGROUNDS.map((bg): ContrastPair => ({ fg: "caret", bg, minimum: 3 })),
  { fg: "searchActive", bg: "surface", minimum: 3 },
  ...BACKGROUNDS.flatMap((bg) =>
    (["iconFolder", "iconPage"] as const).map((fg): ContrastPair => ({ fg, bg, minimum: 3 })),
  ),
];

/** The pairs the contrast check measures, with the WCAG ratio each needs. */
export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  ...BACKGROUNDS.map((bg): ContrastPair => ({ fg: "text", bg, minimum: 4.5 })),
  ...BACKGROUNDS.flatMap((bg) => COLOURED.map((fg): ContrastPair => ({ fg, bg, minimum: 3 }))),
  ...SYNTAX.map((fg): ContrastPair => ({ fg, bg: "surface", minimum: 3 })),
  ...HIGHLIGHT_BACKGROUNDS.map((bg): ContrastPair => ({ fg: "text", bg, minimum: 4.5 })),
  ...HIGHLIGHT_BACKGROUNDS.flatMap((bg) =>
    COLOURED.map((fg): ContrastPair => ({ fg, bg, minimum: 3 })),
  ),
  ...HIGHLIGHT_BACKGROUNDS.flatMap((bg) =>
    SYNTAX.map((fg): ContrastPair => ({ fg, bg, minimum: 3 })),
  ),
  { fg: "background", bg: "caret", minimum: 4.5 },
  { fg: "background", bg: "searchActive", minimum: 4.5 },
  { fg: "text", bg: "codeLabel", minimum: 4.5 },
  ...NON_TEXT_PAIRS,
  ...PLAN_CARD_PAIRS,
  ...DIAGRAM_PAIRS,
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
