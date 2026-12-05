import { describe, expect, test } from "bun:test";
import type { PageThreadAnchor } from "../../../../src/core/comment.ts";
import { DARK } from "../../../../src/core/themes/dark.ts";
import { Reader } from "../../../../src/tui/widgets/markdown/reader.tsx";
import { footerOf, mountApp } from "../../commands/harness.tsx";
import { mountPerTest, step } from "../../render.ts";
import { cellOf, coloursOf, columnOf, inKit, lineWith, rowOf } from "../helpers.tsx";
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
  test("shows the source as code and back, the caption keeping focus", async () => {
    const { setup, press } = await mountReader(mount, { body: BODY }, SIZE);
    const diagram = setup.captureCharFrame();
    expect(diagram).toContain("│ Alpha │");
    expect(diagram).not.toContain("a[Alpha]");
    await press("TAB");
    expect(backgroundAt(setup, "Flowchart")).toBe(selection);

    const source = await press(" ");
    expect(source).toContain("a[Alpha] --> b[Beta]");
    expect(source).not.toContain("│ Alpha │");
    lineWith(source, "Flowchart");
    expect(backgroundAt(setup, "Flowchart")).toBe(selection);

    expect(await press(" ")).toBe(diagram);
  });

  test("works in a read-only reader", async () => {
    const { press } = await mountReader(mount, { body: BODY, readOnly: true }, SIZE);
    await press("TAB");
    expect(await press(" ")).toContain("a[Alpha] --> b[Beta]");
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
  test("can be selected and commented on, as any code", async () => {
    const commented: (readonly PageThreadAnchor[])[] = [];
    const { setup, press } = await mountReader(
      mount,
      { body: BODY, onComment: (anchors) => commented.push(anchors) },
      SIZE,
    );
    await press("TAB");
    await press(" ");
    const alpha = cellOf(setup, "Alpha");
    await step(setup, () => setup.mockMouse.drag(alpha.x, alpha.y, alpha.x + 4, alpha.y));
    expect(setup.renderer.getSelection()?.getSelectedText()).toBe("Alpha");
    await press("c");
    expect(commented).toEqual([[expect.objectContaining({ quote: "Alpha", segmentKey: "0:1:1" })]]);
  });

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
      await step(setup, () =>
        setup.mockMouse.click(columnOf(line, caption), rowOf(frame, caption)),
      );
    }
    expect(opened).toEqual([0, 1, 0, 1]);
  });

  test("without openDiagram, enter and a click do nothing", async () => {
    const { setup, press } = await mountReader(mount, { body: TWO }, TALL);
    await press("TAB");
    const before = setup.captureCharFrame();
    expect(await press("RETURN")).toBe(before);
    const at = cellOf(setup, "Flowchart");
    await step(setup, () => setup.mockMouse.click(at.x, at.y));
    expect(await step(setup)).toBe(before);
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

  test("offers enter to open the diagram and space to toggle, given openDiagram", async () => {
    const footer = await footerFor({ openDiagram: () => {} });
    expect(footer).toContain("enter Open");
    expect(footer).toContain("space Toggle");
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
    expect(onCaption).toContain("space Toggle");
    const back = footerOf(await tab(true));
    expect(back).toContain("enter Toggle");
    expect(back).not.toContain("space");
  });

  test("offers only space without it", async () => {
    const footer = await footerFor({});
    expect(footer).toContain("space Toggle");
    expect(footer).not.toContain("enter");
  });
});
