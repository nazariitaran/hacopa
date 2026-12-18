import { describe, expect, test } from "bun:test";
import { MouseButtons } from "@opentui/core/testing";
import { DARK } from "../../../../src/core/themes/dark.ts";
import { Reader } from "../../../../src/tui/widgets/markdown/reader.tsx";
import { footerOf, mountApp } from "../../commands/harness.tsx";
import { mountPerTest, step } from "../../render.ts";
import { cellOf, coloursOf, columnOf, inKit, lines, lineWith, rowOf } from "../helpers.tsx";
import {
  mountReader,
  READER_SIZE,
  ThreadedReader,
  threadOn,
  threadStore,
} from "./reader-helpers.tsx";

const mount = mountPerTest();

const { selection, commentHighlight } = DARK.colours;

const fence = (source: string) => `\`\`\`mermaid\n${source}\n\`\`\``;
const SMALL = "flowchart TD\n  a[Alpha] --> b[Beta]";
const BODY = `Intro.\n\n${fence(SMALL)}\n\nAfter.`;
const SIZE = { width: 40, height: 20 };

/** The background of the first cell of `text`. */
const backgroundAt = (setup: Parameters<typeof coloursOf>[0], text: string) =>
  coloursOf(setup, text)[0]?.bg;

describe("space on a diagram's caption", () => {
  test("does not toggle to source", async () => {
    const { setup, press } = await mountReader(
      mount,
      { body: BODY, data: { openDiagram: () => {} } },
      SIZE,
    );
    await press("TAB");
    const focused = setup.captureCharFrame();
    expect(backgroundAt(setup, "Flowchart")).toBe(selection);
    expect(await press(" ")).toBe(focused);
    expect(setup.captureCharFrame()).not.toContain("a[Alpha]");
  });
});

describe("a fence whose language names an object's member", () => {
  test("draws as code, and a thread in it is revealed and highlighted", async () => {
    const body = `Intro.\n\n\`\`\`constructor\nsome quoted words\n\`\`\``;
    const store = threadStore({ threads: [threadOn(9, body, "quoted")], revealThreadId: null });
    const setup = await mount(inKit(<ThreadedReader body={body} store={store} />), {
      ...READER_SIZE,
      ...SIZE,
    });
    await step(setup);
    expect(setup.captureCharFrame()).toContain("some quoted words");
    await step(setup, () => store.set({ revealThreadId: 9 }));
    await step(setup);
    expect([...new Set(coloursOf(setup, "quoted").map((cell) => cell.bg))]).toEqual([
      commentHighlight,
    ]);
  });
});

describe("the source of a diagram", () => {
  test("shows, its quote highlighted, when a thread anchored in it is revealed", async () => {
    const store = threadStore({ threads: [threadOn(5, BODY, "Alpha")], revealThreadId: null });
    const setup = await mount(inKit(<ThreadedReader body={BODY} store={store} />), {
      ...READER_SIZE,
      ...SIZE,
    });
    await step(setup);
    expect(setup.captureCharFrame()).not.toContain("a[Alpha]");

    await step(setup, () => store.set({ revealThreadId: 5 }));
    await step(setup);
    expect(setup.captureCharFrame()).toContain("a[Alpha] --> b[Beta]");
    expect([...new Set(coloursOf(setup, "Alpha").map((cell) => cell.bg))]).toEqual([
      commentHighlight,
    ]);
  });
});

describe("opening a diagram full screen", () => {
  const TWO = [
    fence(SMALL),
    "",
    "::: tabs",
    "::: tab Words",
    "Only words here.",
    ":::",
    "::: tab Picture",
    fence("stateDiagram-v2\n  [*] --> Waiting"),
    ":::",
    ":::",
  ].join("\n");
  const TALL = { width: 50, height: 40 };

  test("enter and a click on the caption call openDiagram with the fence's index", async () => {
    const opened: number[] = [];
    const data = { openDiagram: (index: number) => opened.push(index) };
    const { setup, press } = await mountReader(mount, { body: TWO, data }, TALL);
    await press("TAB");
    await press("RETURN");
    expect(opened).toEqual([0]);

    await press("TAB");
    await press("ARROW_RIGHT");
    await press("TAB");
    expect(backgroundAt(setup, "State diagram")).toBe(selection);
    await press("RETURN");
    expect(opened).toEqual([0, 1]);

    for (const caption of ["Flowchart", "State diagram"]) {
      const frame = setup.captureCharFrame();
      const line = lineWith(frame, caption);
      expect(line).toContain(`${caption} ↗`);
      await step(setup, () =>
        setup.mockMouse.click(columnOf(line, caption), rowOf(frame, caption)),
      );
    }
    // Clicking the expand icon itself opens the diagram too.
    const icon = cellOf(setup, "↗");
    await step(setup, () => setup.mockMouse.click(icon.x, icon.y));
    expect(opened).toEqual([0, 1, 0, 1, 0]);
  });

  test("a click anywhere on the drawing calls openDiagram, and on the margin beside it does not", async () => {
    const opened: number[] = [];
    const data = { openDiagram: (index: number) => opened.push(index) };
    const { setup } = await mountReader(mount, { body: BODY, data }, SIZE);
    const alpha = cellOf(setup, "Alpha");
    await step(setup, () => setup.mockMouse.click(alpha.x, alpha.y));
    expect(opened).toEqual([0]);
    // A blank cell of the drawing, under the box's corner beside the edge, opens it too.
    await step(setup, () => setup.mockMouse.click(alpha.x - 2, alpha.y + 2));
    expect(opened).toEqual([0, 0]);
    // So do the frame round the drawing and the room inside it.
    const frameTop = lines(setup.captureCharFrame()).findIndex((line) => line.startsWith("│ ┌"));
    await step(setup, () => setup.mockMouse.click(2, frameTop));
    await step(setup, () => setup.mockMouse.click(3, frameTop + 1));
    expect(opened).toEqual([0, 0, 0, 0]);
    const after = cellOf(setup, "After.");
    await step(setup, () => setup.mockMouse.click(after.x, after.y));
    await step(setup, () => setup.mockMouse.click(SIZE.width - 3, alpha.y));
    expect(opened).toEqual([0, 0, 0, 0]);
  });

  test("a drag that starts on the drawing selects text and does not open it", async () => {
    const opened: number[] = [];
    const data = { openDiagram: (index: number) => opened.push(index) };
    const { setup } = await mountReader(mount, { body: BODY, data }, SIZE);
    const alpha = cellOf(setup, "Alpha");
    await step(setup, () => setup.mockMouse.drag(alpha.x, alpha.y, alpha.x + 4, alpha.y));
    expect(setup.renderer.getSelection()?.getSelectedText()).toBe("Alpha");
    expect(opened).toEqual([]);
    await step(setup, () => setup.mockMouse.pressDown(alpha.x, alpha.y));
    await step(setup, () => setup.mockMouse.release(alpha.x + 1, alpha.y));
    expect(opened).toEqual([]);
  });

  test("a right or middle click on the drawing does not open it", async () => {
    const opened: number[] = [];
    const data = { openDiagram: (index: number) => opened.push(index) };
    const { setup } = await mountReader(mount, { body: BODY, data }, SIZE);
    const alpha = cellOf(setup, "Alpha");
    await step(setup, () => setup.mockMouse.click(alpha.x, alpha.y, MouseButtons.RIGHT));
    await step(setup, () => setup.mockMouse.click(alpha.x, alpha.y, MouseButtons.MIDDLE));
    expect(opened).toEqual([]);
  });

  test("a press and release with a scroll between them does not open the diagram", async () => {
    const opened: number[] = [];
    const data = { openDiagram: (index: number) => opened.push(index) };
    const tall = "flowchart TD\n  a[Alpha] --> b[Beta]\n  b --> c[Gamma]\n  c --> d[Delta]";
    const after = Array.from({ length: 30 }, (_, at) => `Line ${at}.`).join("\n\n");
    const body = `Intro.\n\n${fence(tall)}\n\n${after}`;
    // Tall enough a screen that the drawing is not cut above Beta.
    const { setup } = await mountReader(mount, { body, data }, { width: 40, height: 30 });
    const at = cellOf(setup, "Beta");
    await step(setup, () => setup.mockMouse.pressDown(at.x, at.y));
    const before = setup.captureCharFrame();
    const scrolled = await step(setup, () => setup.mockMouse.scroll(at.x, at.y, "down"));
    expect(scrolled).not.toBe(before);
    // The page moved a part of the drawing under the pointer.
    expect(lines(scrolled)[at.y]?.slice(at.x - 2, at.x + 3)).toBe("└──┬─");
    await step(setup, () => setup.mockMouse.release(at.x, at.y));
    expect(opened).toEqual([]);
  });

  test("tab stops at the caption only, and a click on the drawing moves no focus", async () => {
    const data = { openDiagram: () => {} };
    const { setup, press } = await mountReader(mount, { body: BODY, data }, SIZE);
    await press("TAB");
    expect(backgroundAt(setup, "Flowchart")).toBe(selection);
    expect(backgroundAt(setup, "Alpha")).not.toBe(selection);
    await press("TAB");
    expect(backgroundAt(setup, "Flowchart")).not.toBe(selection);
    expect(backgroundAt(setup, "Alpha")).not.toBe(selection);
    const alpha = cellOf(setup, "Alpha");
    await step(setup, () => setup.mockMouse.click(alpha.x, alpha.y));
    expect(backgroundAt(setup, "Flowchart")).not.toBe(selection);
  });

  test("without openDiagram, no expand icon shows and enter and a click do nothing", async () => {
    const { setup, press } = await mountReader(mount, { body: TWO }, TALL);
    await press("TAB");
    const before = setup.captureCharFrame();
    expect(before).not.toContain("↗");
    expect(await press("RETURN")).toBe(before);
    for (const text of ["Flowchart", "Alpha"]) {
      const at = cellOf(setup, text);
      await step(setup, () => setup.mockMouse.click(at.x, at.y));
      expect(await step(setup)).toBe(before);
    }
  });
});

describe("the footer on a diagram's caption", () => {
  async function footerFor(data: { openDiagram?: (index: number) => void }) {
    const { setup } = await mountApp(mount, {
      renderer: { width: 80, height: 24 },
      children: (
        <box height={20} flexShrink={0}>
          <Reader title="A page" body={BODY} data={data} focused />
        </box>
      ),
    });
    await step(setup);
    return footerOf(await step(setup, () => setup.mockInput.pressTab()));
  }

  test("offers enter to open the diagram and no space toggle, given openDiagram", async () => {
    const footer = await footerFor({ openDiagram: () => {} });
    expect(footer).toContain("enter Open");
    expect(footer).not.toContain("space");
  });

  test("changes as focus moves between an expander's stop and a caption", async () => {
    // A stop before and after both, so moving between them changes nothing else the keys offer.
    const details = (title: string) => `::: details ${title}\nInside.\n:::`;
    const body = [details("First"), details("Second"), fence(SMALL), details("Last")].join("\n\n");
    const { setup } = await mountApp(mount, {
      renderer: { width: 80, height: 30 },
      children: (
        <box height={26} flexShrink={0}>
          <Reader title="A page" body={body} data={{ openDiagram: () => {} }} focused />
        </box>
      ),
    });
    await step(setup);
    const tab = (shift = false) => step(setup, () => setup.mockInput.pressTab({ shift }));
    await tab();
    const onDetails = footerOf(await tab());
    expect(onDetails).toContain("enter Toggle");
    expect(onDetails).not.toContain("space");
    const onCaption = footerOf(await tab());
    expect(onCaption).toContain("enter Open");
    expect(onCaption).not.toContain("space");
    const back = footerOf(await tab(true));
    expect(back).toContain("enter Toggle");
    expect(back).not.toContain("space");
  });

  test("offers neither enter nor space without openDiagram", async () => {
    const footer = await footerFor({});
    expect(footer).not.toContain("space");
    expect(footer).not.toContain("enter");
  });
});

describe("a tall diagram in the reader", () => {
  const boxes = Array.from({ length: 15 }, (_, i) => `  n${i} --> n${i + 1}`).join("\n");
  const body = fence(`flowchart TD\n${boxes}`);

  /** The rows between the diagram's frame's top and bottom lines, inside the reader's border. */
  const framedRows = (frame: string) => {
    const lines = frame.split("\n");
    const top = lines.findIndex((line) => line.startsWith("│ ┌"));
    const bottom = lines.findIndex((line, index) => index > top && line.startsWith("│ └"));
    return top < 0 || bottom < 0 ? -1 : bottom - top - 1;
  };

  test("is cut to a share of the screen's rows, again as the screen's height changes", async () => {
    const { setup } = await mountReader(mount, { body }, { width: 60, height: 40 });
    expect(framedRows(setup.captureCharFrame())).toBe(16);
    expect(setup.captureCharFrame()).toContain("⇓");
    const taller = await step(setup, () => setup.resize(60, 50));
    expect(framedRows(taller)).toBe(20);
  });
});
