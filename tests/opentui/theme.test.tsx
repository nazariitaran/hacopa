import { expect, test } from "bun:test";
import { type CapturedFrame, rgbToHex } from "@opentui/core";
import { useState } from "react";
import { renderersPerTest, type Setup, step } from "./harness.ts";

const mount = renderersPerTest();

const DARK = { bg: "#101010", surface: "#202020", text: "#e0e0e0" };
const LIGHT = { bg: "#fafafa", surface: "#eeeeee", text: "#111111" };
type Palette = typeof DARK;

let switchPalette: (palette: Palette) => void = () => {};

function Themed() {
  const [palette, setPalette] = useState(DARK);
  switchPalette = setPalette;
  return (
    <box width={10} height={2} backgroundColor={palette.surface}>
      <text fg={palette.text} content="hi" />
    </box>
  );
}

function cell(frame: CapturedFrame, x: number, y: number) {
  let column = 0;
  for (const span of frame.lines[y]?.spans ?? []) {
    if (x < column + span.width) return { fg: rgbToHex(span.fg), bg: rgbToHex(span.bg) };
    column += span.width;
  }
  throw new Error(`no cell at ${x},${y}`);
}

function colours(setup: Setup) {
  const frame = setup.captureSpans();
  return { text: cell(frame, 0, 0), surface: cell(frame, 5, 1), page: cell(frame, 15, 3) };
}

test("the renderer's backgroundColor paints the cells no box covers", async () => {
  const setup = await mount(<Themed />, { width: 20, height: 4, backgroundColor: DARK.bg });
  const before = colours(setup);
  expect(before.page.bg).toBe(DARK.bg);
  expect(before.surface.bg).toBe(DARK.surface);
  expect(before.text.fg).toBe(DARK.text);
});

test("a palette switch repaints the boxes and text but not the renderer's background", async () => {
  const setup = await mount(<Themed />, { width: 20, height: 4, backgroundColor: DARK.bg });
  await step(setup, () => switchPalette(LIGHT));
  const after = colours(setup);
  expect(after.surface.bg).toBe(LIGHT.surface);
  expect(after.text.fg).toBe(LIGHT.text);
  expect(after.page.bg).toBe(DARK.bg);
});

test("setBackgroundColor repaints the renderer's background on the next frame", async () => {
  const setup = await mount(<Themed />, { width: 20, height: 4, backgroundColor: DARK.bg });
  await step(setup, () => {
    switchPalette(LIGHT);
    setup.renderer.setBackgroundColor(LIGHT.bg);
  });
  expect(colours(setup).page.bg).toBe(LIGHT.bg);
});
