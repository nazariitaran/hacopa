import { afterAll, describe, expect, test } from "bun:test";
import {
  FrameBufferRenderable,
  OptimizedBuffer,
  ResourceContext,
  RGBA,
  rgbToHex,
  type ScrollBoxRenderable,
} from "@opentui/core";
import { TestRecorder } from "@opentui/core/testing";
import { getComponentCatalogue } from "@opentui/react";
import { act, useEffect, useLayoutEffect, useRef, useState } from "react";
import { extendForFile, renderersPerTest, type Setup, step } from "./harness.ts";

const FG = RGBA.fromHex("#ffffff");
const BG = RGBA.fromHex("#000080");

class PlainCanvas extends FrameBufferRenderable {}

class RepaintingCanvas extends FrameBufferRenderable {
  paint: ((buffer: OptimizedBuffer) => void) | undefined;

  protected override onResize(width: number, height: number): void {
    super.onResize(width, height);
    this.paint?.(this.frameBuffer);
  }
}

declare module "@opentui/react" {
  interface OpenTUIComponents {
    "plain-canvas": typeof PlainCanvas;
    "repainting-canvas": typeof RepaintingCanvas;
  }
}

extendForFile({ "plain-canvas": PlainCanvas, "repainting-canvas": RepaintingCanvas });

const mount = renderersPerTest();

function paintLabel(buffer: OptimizedBuffer, label: string) {
  buffer.clear(BG);
  buffer.drawText(label, 0, 0, FG, BG);
}

function rows(setup: Setup, count: number): string[] {
  return setup.captureCharFrame().split("\n").slice(0, count);
}

describe("reaching React", () => {
  test("FrameBufferRenderable is not a built-in element; extend() registers a subclass", () => {
    const catalogue = getComponentCatalogue();
    const builtIn = Object.entries(catalogue).filter(
      ([name, ctor]) =>
        !name.endsWith("-canvas") &&
        (ctor === FrameBufferRenderable || ctor.prototype instanceof FrameBufferRenderable),
    );
    expect(builtIn.map(([name]) => name)).toEqual(["ascii-font"]);
    expect(catalogue["plain-canvas"]).toBe(PlainCanvas);
  });
});

let setWidth: (width: number) => void = () => {};

function Resizable({ repaint }: { repaint: boolean }) {
  const [width, set] = useState(6);
  setWidth = set;
  const plain = useRef<PlainCanvas>(null);
  const repainting = useRef<RepaintingCanvas>(null);
  useLayoutEffect(() => {
    if (plain.current) paintLabel(plain.current.frameBuffer, "drawn");
    if (repainting.current) {
      repainting.current.paint = (buffer) => paintLabel(buffer, "drawn");
      repainting.current.paint(repainting.current.frameBuffer);
    }
  }, []);
  return repaint ? (
    <repainting-canvas ref={repainting} width={width} height={1} />
  ) : (
    <plain-canvas ref={plain} width={width} height={1} />
  );
}

describe("a resize", () => {
  test("clears the buffer", async () => {
    const setup = await mount(<Resizable repaint={false} />);
    expect(rows(setup, 1)[0]).toStartWith("drawn");
    expect(await step(setup, () => setWidth(9))).not.toContain("drawn");
  });

  test("keeps the drawing when the subclass repaints from onResize", async () => {
    const setup = await mount(<Resizable repaint />);
    expect(await step(setup, () => setWidth(9))).toStartWith("drawn");
  });
});

let setLabel: (label: string) => void = () => {};

function Painted({ layoutEffect }: { layoutEffect: boolean }) {
  const [label, set] = useState("old");
  setLabel = set;
  const ref = useRef<PlainCanvas>(null);
  const useChosenEffect = layoutEffect ? useLayoutEffect : useEffect;
  useChosenEffect(() => {
    if (ref.current) paintLabel(ref.current.frameBuffer, label);
  }, [label]);
  return (
    <box flexDirection="column">
      <text content={`label ${label}`} />
      <plain-canvas ref={ref} width={5} height={1} />
    </box>
  );
}

// Outside act(), with the render loop running, as in the app: a frame can land between React's
// commit and its passive effects.
async function firstFrameAfterChange(setup: Setup): Promise<string[]> {
  const recorder = new TestRecorder(setup.renderer);
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  recorder.rec();
  env.IS_REACT_ACT_ENVIRONMENT = false;
  setup.renderer.start();
  try {
    setLabel("new");
    await Bun.sleep(100);
  } finally {
    setup.renderer.stop();
    env.IS_REACT_ACT_ENVIRONMENT = true;
    recorder.stop();
  }
  const first = recorder.recordedFrames[0];
  if (!first) throw new Error("no frame was drawn");
  return first.frame.split("\n").slice(0, 2);
}

describe("painting after a change", () => {
  test("in useLayoutEffect, the first frame already shows the new drawing", async () => {
    const setup = await mount(<Painted layoutEffect />);
    const [label, canvas] = await firstFrameAfterChange(setup);
    expect(label).toStartWith("label new");
    expect(canvas).toStartWith("new");
  });

  test("in useEffect, the first frame can still show the old drawing", async () => {
    const setup = await mount(<Painted layoutEffect={false} />);
    const [label, canvas] = await firstFrameAfterChange(setup);
    console.log(`useEffect first frame: ${label?.trim()} | ${canvas?.trim()}`);
    expect(label).toStartWith("label new");
    expect(canvas?.slice(0, 3)).toBeOneOf(["old", "new"]);
  });
});

function Tall() {
  const ref = useRef<PlainCanvas>(null);
  useLayoutEffect(() => {
    const buffer = ref.current?.frameBuffer;
    if (!buffer) return;
    buffer.clear(BG);
    for (let y = 0; y < 10; y++) buffer.drawText(`row${y}`, 0, y, FG, BG);
  }, []);
  return (
    <box flexDirection="column" height={5}>
      <text content="head" />
      <scrollbox id="scroll" height={3}>
        <plain-canvas ref={ref} width={6} height={10} />
      </scrollbox>
      <text content="foot" />
    </box>
  );
}

describe("inside a scrollbox", () => {
  test("the canvas is clipped to the viewport and scrolls with it", async () => {
    const setup = await mount(<Tall />);
    await step(setup);
    expect(rows(setup, 5).map((row) => row.slice(0, 4))).toEqual([
      "head",
      "row0",
      "row1",
      "row2",
      "foot",
    ]);

    const scroll = setup.renderer.root.findDescendantById("scroll") as ScrollBoxRenderable;
    await act(async () => {
      scroll.scrollTo(4);
    });
    await setup.renderOnce();
    expect(rows(setup, 5).map((row) => row.slice(0, 4))).toEqual([
      "head",
      "row4",
      "row5",
      "row6",
      "foot",
    ]);
  });
});

describe("without a renderer", () => {
  const context = new ResourceContext({ objectCapacity: 16, renderCellsMax: 1_000_000 });
  afterAll(() => context.destroy());

  test("a painter draws into an OptimizedBuffer and getSpanLines() reads text and colours", () => {
    const buffer = OptimizedBuffer.create(8, 2, "unicode", { owner: context });
    paintLabel(buffer, "cells");
    const lines = buffer.getSpanLines();
    const first = lines[0]?.spans[0];
    expect(first?.text).toStartWith("cells");
    expect(first && rgbToHex(first.fg)).toBe("#ffffff");
    expect(first && rgbToHex(first.bg)).toBe("#000080");
    buffer.destroy();
  });

  test("a 200 by 50 setCell loop stays well under a frame", () => {
    const buffer = OptimizedBuffer.create(200, 50, "unicode", { owner: context });
    const times: number[] = [];
    for (let run = 0; run < 30; run++) {
      const start = performance.now();
      for (let y = 0; y < 50; y++) {
        for (let x = 0; x < 200; x++) buffer.setCell(x, y, "#", FG, BG);
      }
      times.push(performance.now() - start);
    }
    buffer.destroy();
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)] ?? 0;
    console.log(
      `setCell 200x50: median ${median.toFixed(3)} ms, min ${times[0]?.toFixed(3)} ms, max ${times.at(-1)?.toFixed(3)} ms`,
    );
    expect(median).toBeLessThan(16);
  });
});
