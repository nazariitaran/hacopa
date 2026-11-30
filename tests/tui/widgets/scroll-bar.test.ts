import { expect, test } from "bun:test";
import { type CliRenderer, type RenderContext, ScrollBarRenderable } from "@opentui/core";
import { createTestRenderer } from "@opentui/core/testing";
import { sizeScrollBar } from "../../../src/tui/widgets/scroll-bar.ts";

// OpenTUI 0.9.9 types `CliRenderer.selectionBg` as `RGBA | undefined` but `RenderContext` as an
// optional `RGBA`, which `exactOptionalPropertyTypes` rejects; the renderer is a valid context.
function contextOf(renderer: CliRenderer): RenderContext {
  return renderer as RenderContext;
}

test("sizing a scrolled bar again keeps its position and reports no scroll", async () => {
  const { renderer } = await createTestRenderer({ width: 3, height: 24 });
  const scrolls: number[] = [];
  const bar = new ScrollBarRenderable(contextOf(renderer), {
    orientation: "vertical",
    width: 1,
    height: 24,
    onChange: (position) => scrolls.push(position),
  });
  renderer.root.add(bar);
  sizeScrollBar(bar, 159, 24);
  bar.scrollPosition = 50;
  scrolls.length = 0;
  sizeScrollBar(bar, 159, 24);
  sizeScrollBar(bar, 200, 24);
  sizeScrollBar(bar, 200, 20);
  expect([bar.scrollPosition, scrolls]).toEqual([50, []]);
  expect(bar.slider.viewPortSize).toBe(20);
  sizeScrollBar(bar, 10, 20);
  expect(bar.visible).toBe(false);
  renderer.destroy();
});
