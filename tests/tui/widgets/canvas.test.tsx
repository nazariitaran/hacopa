import { afterAll, describe, expect, test } from "bun:test";
import {
  type CapturedLine,
  OptimizedBuffer,
  ResourceContext,
  rgbToHex,
  TextAttributes,
} from "@opentui/core";
import { MouseButtons } from "@opentui/core/testing";
import { useCallback, useState } from "react";
import { CELL_BOLD, type CellPicture } from "../../../src/core/drawing/picture.ts";
import { ICONS } from "../../../src/core/icons.ts";
import { cellGeometry } from "../../../src/core/plan/geometry.ts";
import { LANE_KINDS } from "../../../src/core/plan/lanes.ts";
import { layoutPlan } from "../../../src/core/plan/layout.ts";
import { planPicture } from "../../../src/core/plan/picture.ts";
import { routeEdges } from "../../../src/core/plan/routing.ts";
import { DARK } from "../../../src/core/themes/dark.ts";
import { LIGHT } from "../../../src/core/themes/light.ts";
import type { ColourToken } from "../../../src/core/themes/tokens.ts";
import { Canvas, type CanvasMouseHandler, copyPicture } from "../../../src/tui/widgets/canvas.tsx";
import { planTicket } from "../../fixtures/plans.ts";
import { mountPerTest, step, withLook } from "../render.ts";
import { lineWith } from "./helpers.tsx";

/** A picture of `text` from the top-left cell in `fg` on `bg`, on the background elsewhere. */
function labelled(
  width: number,
  height: number,
  text: string,
  fg: ColourToken = "accent",
  bg: ColourToken = "surface",
): CellPicture {
  const size = width * height;
  const chars = new Array<string>(size).fill(" ");
  const fgs = new Array<ColourToken>(size).fill("text");
  const bgs = new Array<ColourToken>(size).fill("background");
  [...text].slice(0, width).forEach((char, x) => {
    chars[x] = char;
    fgs[x] = fg;
    bgs[x] = bg;
  });
  return { width, height, chars, fg: fgs, bg: bgs, attributes: new Uint8Array(size) };
}

/** Each cell of a captured line as its character and colours. */
function cells(line: CapturedLine | undefined) {
  return (line?.spans ?? []).flatMap((span) =>
    [...span.text].map((char) => ({
      char,
      fg: rgbToHex(span.fg),
      bg: rgbToHex(span.bg),
      bold: (span.attributes & TextAttributes.BOLD) !== 0,
    })),
  );
}

describe("copying a picture into a buffer", () => {
  const context = new ResourceContext({ objectCapacity: 16, renderCellsMax: 100_000 });
  afterAll(() => context.destroy());

  function copied(picture: CellPicture, colours = DARK.colours, width = picture.width) {
    const buffer = OptimizedBuffer.create(width, picture.height, "unicode", { owner: context });
    copyPicture(buffer, picture, colours);
    const lines = buffer.getSpanLines();
    const bytes = buffer.getRealCharBytes(true);
    buffer.destroy();
    return { lines, bytes };
  }

  test("each cell takes its character and its tokens' colours in the theme", () => {
    for (const theme of [DARK, LIGHT]) {
      const { lines } = copied(labelled(6, 2, "ab"), theme.colours);
      expect(cells(lines[0]).slice(0, 3)).toEqual([
        { char: "a", fg: theme.colours.accent, bg: theme.colours.surface, bold: false },
        { char: "b", fg: theme.colours.accent, bg: theme.colours.surface, bold: false },
        { char: " ", fg: theme.colours.text, bg: theme.colours.background, bold: false },
      ]);
      expect(cells(lines[1]).every((cell) => cell.bg === theme.colours.background)).toBe(true);
    }
  });

  test("a bold cell is drawn bold", () => {
    const picture = labelled(4, 1, "B");
    const attributes = new Uint8Array(4);
    attributes[0] = CELL_BOLD;
    const { lines } = copied({ ...picture, attributes });
    expect(cells(lines[0]).map((cell) => cell.bold)).toEqual([true, false, false, false]);
  });

  test("a wide grapheme takes its two cells, and one cut by a narrower buffer is a blank", () => {
    const picture = labelled(4, 1, "");
    const chars = ["漢", "", "👩‍💻", ""];
    const { lines } = copied({ ...picture, chars });
    expect(lines[0]?.spans.map((span) => span.text).join("")).toBe("漢👩‍💻");
    const cut = copied({ ...picture, chars }, DARK.colours, 3);
    expect(cut.lines[0]?.spans.map((span) => span.text).join("")).toBe("漢 ");
  });

  test("a cell at the end of a row is drawn though the next row starts with a covered cell", () => {
    const picture = labelled(2, 2, "");
    const { lines } = copied({ ...picture, chars: ["a", "b", "", "c"] });
    expect(lines[0]?.spans.map((span) => span.text).join("")).toBe("ab");
  });

  test("a buffer larger than the picture is the background past it", () => {
    const { lines } = copied(labelled(2, 1, "ab"), DARK.colours, 5);
    expect(cells(lines[0]).map((cell) => cell.bg)).toEqual([
      DARK.colours.surface,
      DARK.colours.surface,
      DARK.colours.background,
      DARK.colours.background,
      DARK.colours.background,
    ]);
  });

  test("a plan whose title holds escape sequences puts no ESC byte in the buffer", () => {
    const graph = layoutPlan({
      tickets: [
        planTicket(1, { title: "\u001b[2J\u001b]0;owned\u0007clean", assignee: "\u001b[1mana" }),
        planTicket(2, { title: "next\u009b31m", dependsOn: [1] }),
      ],
      outside: new Map(),
      lanes: LANE_KINDS.assignee,
    });
    for (const density of ["normal", "compact", "mini"] as const) {
      const geometry = cellGeometry(graph, density);
      const picture = planPicture({
        graph,
        geometry,
        routes: routeEdges(graph, geometry),
        trace: null,
        selected: 1,
        icons: ICONS.unicode,
        width: geometry.width,
        height: geometry.height,
      });
      const { bytes } = copied(picture);
      expect(bytes.includes(0x1b)).toBe(false);
      expect(bytes.includes(0x9b)).toBe(false);
      expect(bytes.includes(0x07)).toBe(false);
    }
  });
});

const mount = mountPerTest();

let resize: (width: number) => void = () => {};
let relabel: (label: string) => void = () => {};

function Host({
  sizes,
  onDown,
  onUp,
  grow = false,
}: {
  sizes: string[];
  onDown?: CanvasMouseHandler;
  onUp?: CanvasMouseHandler;
  grow?: boolean;
}) {
  const [width, setWidth] = useState(12);
  const [label, setLabel] = useState("first");
  resize = setWidth;
  relabel = setLabel;
  const painter = useCallback(
    (w: number, h: number) => {
      sizes.push(`${w}x${h}`);
      return labelled(w, h, `${label} ${w}x${h}`);
    },
    [label, sizes],
  );
  return (
    <box paddingLeft={3} paddingTop={1} flexDirection="row" width={40}>
      {grow ? (
        <Canvas painter={painter} flexGrow={1} height={2} />
      ) : (
        <Canvas
          painter={painter}
          width={width}
          height={2}
          {...(onDown ? { onMouseDown: onDown } : {})}
          {...(onUp ? { onMouseUp: onUp } : {})}
        />
      )}
    </box>
  );
}

describe("the canvas", () => {
  test("draws its picture in the theme's colours on the first frame", async () => {
    const sizes: string[] = [];
    const setup = await mount(withLook(<Host sizes={sizes} />));
    const frame = setup.captureCharFrame();
    expect(lineWith(frame, "first")).toStartWith("   first 12x2");
    // The painter is asked for the laid-out size only, never the buffer's placeholder.
    expect(sizes).toEqual(["12x2"]);
    const spans = setup.captureSpans();
    expect(cells(spans.lines[1])[3]).toMatchObject({
      char: "f",
      fg: DARK.colours.accent,
      bg: DARK.colours.surface,
    });
    const canvas = [1, 2].flatMap((row) => cells(spans.lines[row]).slice(3, 15));
    expect(canvas).toHaveLength(24);
    const theme = new Set(Object.values(DARK.colours));
    expect(canvas.filter((cell) => !theme.has(cell.bg) || !theme.has(cell.fg))).toEqual([]);
  });

  test("paints again at a new size, and with a new painter in the frame that shows it", async () => {
    const sizes: string[] = [];
    const setup = await mount(withLook(<Host sizes={sizes} />));
    expect(lineWith(await step(setup, () => resize(20)), "first")).toStartWith("   first 20x2");
    expect(sizes.at(-1)).toBe("20x2");
    expect(lineWith(await step(setup, () => relabel("second")), "second")).toStartWith(
      "   second 20x2",
    );
  });

  test("laid out with no room, it draws nothing and paints again once it has room", async () => {
    const sizes: string[] = [];
    const setup = await mount(withLook(<Host sizes={sizes} />));
    expect(await step(setup, () => resize(0))).not.toContain("first");
    expect(lineWith(await step(setup, () => resize(15)), "first")).toStartWith("   first 15x2");
  });

  test("grows to the room its layout gives it", async () => {
    const sizes: string[] = [];
    const setup = await mount(withLook(<Host sizes={sizes} grow />));
    expect(lineWith(setup.captureCharFrame(), "first")).toStartWith("   first 37x2");
  });

  test("gives a press and a release as the cell of the canvas each landed on, with the button", async () => {
    const events: string[] = [];
    const record =
      (kind: string): CanvasMouseHandler =>
      (x, y, event) =>
        events.push(`${kind} ${x},${y} button ${event.button}`);
    const setup = await mount(
      withLook(<Host sizes={[]} onDown={record("down")} onUp={record("up")} />),
    );
    await step(setup, () => setup.mockMouse.click(8, 2));
    await step(setup, () => setup.mockMouse.pressDown(4, 1, MouseButtons.RIGHT));
    await step(setup, () => setup.mockMouse.release(6, 2, MouseButtons.RIGHT));
    expect(events).toEqual([
      `down 5,1 button ${MouseButtons.LEFT}`,
      `up 5,1 button ${MouseButtons.LEFT}`,
      `down 1,0 button ${MouseButtons.RIGHT}`,
      `up 3,1 button ${MouseButtons.RIGHT}`,
    ]);
  });
});
