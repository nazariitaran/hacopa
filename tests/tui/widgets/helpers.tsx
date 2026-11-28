import { expect } from "bun:test";
import { type CapturedFrame, type Renderable, rgbToHex, ScrollBarRenderable } from "@opentui/core";
import type { ReactNode } from "react";
import type { Theme } from "../../../src/core/themes/tokens.ts";
import { footerHints } from "../../../src/tui/commands/footer.tsx";
import type { AppKeymap } from "../../../src/tui/commands/keymap.ts";
import type { Look } from "../../../src/tui/theme.tsx";
import { WithCommands } from "../commands/harness.tsx";
import { DARK_LOOK, type Mounted, step, withLook } from "../render.ts";

/** The node with a look and the app's commands, the widgets' keys among them. */
export function inKit(node: ReactNode, look: Look = DARK_LOOK): ReactNode {
  return withLook(<WithCommands>{node}</WithCommands>, look);
}

/** The frame's lines with the space at their ends trimmed. */
export function lines(frame: string): string[] {
  return frame.split("\n").map((line) => line.trimEnd());
}

/** The line that holds `text`, or fails. */
export function lineWith(frame: string, text: string): string {
  const line = lines(frame).find((each) => each.includes(text));
  if (line === undefined) throw new Error(`no line holds ${JSON.stringify(text)}:\n${frame}`);
  return line;
}

/** The row of the frame that holds `text`, from 0. */
export function rowOf(frame: string, text: string): number {
  return lines(frame).findIndex((line) => line.includes(text));
}

/** The display column where `text` first starts on its line at or after the column `from`. */
export function columnOf(line: string, text: string, from = 0): number {
  for (let at = line.indexOf(text); at >= 0; at = line.indexOf(text, at + 1)) {
    const column = Bun.stringWidth(line.slice(0, at));
    if (column >= from) return column;
  }
  throw new Error(`${JSON.stringify(line)} does not hold ${JSON.stringify(text)}`);
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The character drawn at a display column of a frame line, or "" inside a wide one. */
export function charAt(line: string, column: number): string {
  let at = 0;
  for (const { segment } of graphemes.segment(line)) {
    if (at === column) return segment;
    at += Bun.stringWidth(segment);
    if (at > column) return "";
  }
  return "";
}

/** The background of each cell of a frame line, and the colour of each one holding a glyph. */
export function cellColours(
  frame: CapturedFrame,
  row: number,
): { char: string; fg: string; bg: string }[] {
  const line = frame.lines[row];
  if (line === undefined) return [];
  return line.spans.flatMap((span) =>
    [...span.text].map((char) => ({ char, fg: rgbToHex(span.fg), bg: rgbToHex(span.bg) })),
  );
}

/** Every background, and the colour of every cell that holds text, that is not a token of the theme. */
export function strayColours(frame: CapturedFrame, theme: Theme): string[] {
  const colours = new Set(Object.values(theme.colours));
  const stray = new Set<string>();
  for (let row = 0; row < frame.lines.length; row++) {
    for (const { char, fg, bg } of cellColours(frame, row)) {
      if (!colours.has(bg)) stray.add(`bg ${bg}`);
      if (char.trim() !== "" && !colours.has(fg)) stray.add(`fg ${fg} on ${JSON.stringify(char)}`);
    }
  }
  return [...stray];
}

/** The label of the focused button: the text from its first cell to its closing bracket. */
export function focusedButton(setup: Mounted): string {
  const focused = setup.renderer.currentFocusedRenderable;
  if (focused === null) return "nothing";
  const line = lines(setup.captureCharFrame())[focused.y] ?? "";
  const from = [...line].slice(focused.x).join("");
  return from.slice(0, from.indexOf("]") + 1);
}

/**
 * Moves a confirm dialog's focus from its cancel button, where it opens, to the confirm button
 * before it, and returns that button.
 */
export async function focusConfirm(setup: Mounted, cancelLabel = "Cancel"): Promise<string> {
  const cancel = `[ ${cancelLabel} ]`;
  expect(focusedButton(setup)).toBe(cancel);
  await step(setup, () => setup.mockInput.pressArrow("left"));
  const confirm = focusedButton(setup);
  expect(confirm).not.toBe(cancel);
  return confirm;
}

/** The footer's hints, top layer first, each as its key and title. */
export function hintsOf(keymap: AppKeymap): string[] {
  return footerHints(keymap).map(({ key, title }) => `${key} ${title}`);
}

/**
 * The one scrollbar on screen: the cells of its thumb as drawn, and what its share of the track
 * would be.
 */
export function thumbOf(setup: Mounted): { drawn: number; share: number } {
  const found: ScrollBarRenderable[] = [];
  const walk = (node: Renderable) => {
    if (node instanceof ScrollBarRenderable && node.visible) found.push(node);
    for (const child of node.getChildren() as Renderable[]) walk(child);
  };
  walk(setup.renderer.root);
  const [bar, ...rest] = found;
  if (bar === undefined || rest.length > 0) throw new Error(`${found.length} scrollbars show`);
  const drawn = lines(setup.captureCharFrame())
    .slice(bar.y, bar.y + bar.height)
    .filter((line) => /[█▀▄]/.test(charAt(line, bar.x))).length;
  return { drawn, share: (bar.height * bar.viewportSize) / bar.scrollSize };
}
