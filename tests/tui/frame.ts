import type { TestRendererSetup } from "@opentui/core/testing";
import { ICONS } from "../../src/core/icons.ts";
import { HACOPA } from "../../src/core/themes/hacopa.ts";
import type { Theme } from "../../src/core/themes/tokens.ts";
import { step } from "./render.ts";
import { cellColours, lines } from "./widgets/helpers.tsx";

/** The cursor mark a list's row carries, in the icon set the tests draw with. */
export const CURSOR = ICONS.unicode.cursor;

/** The first row of the frame at or below row `from` whose line holds the cursor mark, or -1. */
export function cursorRow(frame: string, from = 0): number {
  return lines(frame).findIndex((line, row) => row >= from && line.includes(CURSOR));
}

/** The first line at or below row `from` that holds the cursor mark, or fails. */
export function cursorLine(frame: string, from = 0): string {
  const line = lines(frame)[cursorRow(frame, from)];
  if (line === undefined) throw new Error(`no line holds the cursor:\n${frame}`);
  return line;
}

/** The line with its cursor mark drawn as a space, so a pattern need not know the glyph. */
export function unmark(line: string): string {
  return line.replace(CURSOR, " ");
}

/** The text the cursor rests on: its line after the mark, trimmed. */
export function atCursor(frame: string): string {
  const line = cursorLine(frame);
  return line.slice(line.indexOf(CURSOR) + CURSOR.length).trim();
}

/** Draws frames until the check holds: a service call ends after the key that starts it. */
export async function until(setup: TestRendererSetup, check: () => boolean): Promise<string> {
  for (let tries = 0; tries < 200; tries++) {
    await step(setup, () => Bun.sleep(2));
    // A change that lands while a frame is drawn reaches React as that frame's act() ends, so the
    // frame that shows what the check saw is the next one.
    if (check()) return step(setup);
  }
  throw new Error("the check never held");
}

/** Whether a cell that starts `label` is drawn in the focus colour, as a form's focused label is. */
export function labelFocused(
  setup: TestRendererSetup,
  label: string,
  theme: Theme = HACOPA,
): boolean {
  const frame = setup.captureSpans();
  const all = lines(setup.captureCharFrame());
  for (const [row, line] of all.entries()) {
    for (let at = line.indexOf(label); at >= 0; at = line.indexOf(label, at + 1)) {
      const column = Bun.stringWidth(line.slice(0, at));
      if (cellColours(frame, row)[column]?.fg === theme.colours.focus) return true;
    }
  }
  return false;
}

/**
 * Presses `tab` (or `shift+tab`) until the form field labelled `label` has focus, which its label's
 * colour shows, so a test need not count the fields before it.
 */
export async function tabToField(
  setup: TestRendererSetup,
  label: string,
  options: { shift?: boolean; theme?: Theme } = {},
): Promise<string> {
  const { shift = false, theme = HACOPA } = options;
  for (let tries = 0; tries < 20; tries++) {
    if (labelFocused(setup, label, theme)) return setup.captureCharFrame();
    await step(setup, () => setup.mockInput.pressTab({ shift }));
  }
  throw new Error(
    `no field labelled ${JSON.stringify(label)} took focus:\n${setup.captureCharFrame()}`,
  );
}
