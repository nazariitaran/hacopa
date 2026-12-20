import { describe, expect, test } from "bun:test";
import { useSyncExternalStore } from "react";
import type { PageThreadAnchor } from "../../../../src/core/entities/comment.ts";
import { DARK } from "../../../../src/core/themes/dark.ts";
import { APP_COMMANDS } from "../../../../src/tui/commands/app-commands.ts";
import { Reader } from "../../../../src/tui/widgets/markdown/reader.tsx";
import { footerOf, mountApp } from "../../commands/harness.tsx";
import { type Mounted, mountPerTest, step } from "../../render.ts";
import { cellOf, coloursOf, inKit, lines } from "../helpers.tsx";
import {
  mountReader,
  pageLines,
  READER_SIZE,
  shownRows,
  ThreadedReader,
  threadOn,
  threadStore,
} from "./reader-helpers.tsx";

const mount = mountPerTest();

/** The cells of code the 40-column reader shows, and the rows of its 12. */
const INNER = 33;
const VIEWPORT = READER_SIZE.height - 2;

/** 120 cells that name their columns: `<000>.....<010>.....`, so a frame tells how far it is. */
const RULER = Array.from(
  { length: 12 },
  (_, n) => `<${String(n * 10).padStart(3, "0")}>.....`,
).join("");
const MOST = RULER.length - INNER;
const fence = (...code: string[]) => ["```", ...code, "```"].join("\n");

const rows = (setup: Mounted) => shownRows(setup.captureCharFrame(), VIEWPORT);
const bar = (setup: Mounted) => rows(setup).find((row) => row.includes("━")) ?? "no bar";

/** How far the ruler is scrolled, read off its first whole mark. */
function offsetOf(setup: Mounted): number {
  for (const row of lines(setup.captureCharFrame())) {
    const found = /<(\d{3})>/.exec(row);
    if (found !== null) return Number(found[1]) - (found.index - 3);
  }
  throw new Error(`no ruler shows:\n${setup.captureCharFrame()}`);
}

const drag = (
  setup: Mounted,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<string> => step(setup, () => setup.mockMouse.drag(from.x, from.y, to.x, to.y));

const selected = (setup: Mounted) => setup.renderer.getSelection()?.getSelectedText() ?? "";

describe("the keys on a wide code block", () => {
  const BODY = `Intro.\n\n${fence(RULER, "short")}\n\nAfter.`;

  test("tab stops at it; the arrows scroll it, with shift faster, and stay in it at the ends", async () => {
    const { setup, press } = await mountReader(mount, { body: BODY });
    expect(bar(setup).trim()).toBe(`${"━".repeat(9)}${"─".repeat(24)}`);
    await press("ARROW_RIGHT");
    expect(offsetOf(setup)).toBe(0);
    await press("TAB");
    expect(coloursOf(setup, "━")[0]).toMatchObject({
      fg: DARK.colours.focus,
      bg: DARK.colours.selection,
    });
    // Focus shows on the bar alone.
    expect(coloursOf(setup, "<000>")[0]?.bg).toBe(DARK.colours.surface);
    await press("ARROW_LEFT");
    expect(offsetOf(setup)).toBe(0);
    await press("ARROW_RIGHT");
    expect(offsetOf(setup)).toBe(4);
    expect(bar(setup).trim()).toStartWith("─");
    await press("ARROW_RIGHT", { shift: true });
    expect(offsetOf(setup)).toBe(20);
    // A shorter line goes with the block.
    expect(setup.captureCharFrame()).not.toContain("short");
    await press("ARROW_LEFT", { shift: true });
    await press("ARROW_LEFT");
    expect(offsetOf(setup)).toBe(0);
    for (let i = 0; i < 8; i++) await press("ARROW_RIGHT", { shift: true });
    expect(offsetOf(setup)).toBe(MOST);
    expect(bar(setup).trim()).toEndWith("━");
    expect(setup.captureCharFrame()).toContain("<110>.....");
  });

  test("the footer says Scroll on it and Switch tab on a row of tabs", async () => {
    const body = `${fence(RULER)}\n\n::: tabs\n::: tab One\nfirst\n:::\n::: tab Two\nsecond\n:::\n:::`;
    const reached: string[] = [];
    const { setup } = await mountApp(mount, {
      renderer: { width: 100, height: 24 },
      children: (
        <box width={60} flexGrow={1}>
          <Reader title="A page" body={body} focused />
        </box>
      ),
      commands: [
        ...APP_COMMANDS,
        {
          id: "test.left",
          title: "Left",
          layer: "global",
          keys: ["left"],
          run: () => void reached.push("left"),
        },
      ],
    });
    await step(setup);
    const footer = async () => footerOf(await step(setup));
    expect(await footer()).not.toContain("Scroll");
    await step(setup, () => setup.mockInput.pressTab());
    expect(await footer()).toContain("Scroll");
    expect(await footer()).not.toContain("Switch tab");
    await step(setup, () => setup.mockInput.pressArrow("left"));
    expect(reached).toEqual([]);
    await step(setup, () => setup.mockInput.pressTab());
    expect(await footer()).toContain("Switch tab");
    expect(await footer()).not.toContain("Scroll");
  });

  test("a block taller than the screen scrolls with its bar below it, and keeps its place", async () => {
    const tall = fence(RULER, ...Array.from({ length: 30 }, (_, n) => `${n + 1} ${RULER}`));
    const { setup, press } = await mountReader(mount, { body: tall });
    for (let i = 0; i < 5; i++) await press("ARROW_DOWN");
    expect(rows(setup)[0]).toStartWith(" 5 <000>");
    await press("TAB");
    expect(rows(setup)[0]).toStartWith(" 5 <000>");
    expect(bar(setup)).toBe("no bar");
    await press("ARROW_RIGHT", { shift: true });
    expect(rows(setup)[0]).toStartWith(" >.....<020>");
    // From its end, a press on the bar does not go back to its top either.
    await press("END");
    const last = rows(setup)[VIEWPORT - 2] ?? "";
    const thumb = cellOf(setup, "━");
    await step(setup, () => setup.mockMouse.click(thumb.x, thumb.y));
    expect(rows(setup)[VIEWPORT - 2]).toBe(last);
  });
});

describe("the mouse on a wide code block", () => {
  const BODY = [fence(RULER), "", ...Array.from({ length: 20 }, (_, n) => `- item ${n + 1}`)].join(
    "\n",
  );

  const wheel = (
    setup: Mounted,
    at: { x: number; y: number },
    direction: "up" | "down" | "left" | "right",
    shift = false,
  ) =>
    step(setup, () =>
      setup.mockMouse.scroll(at.x, at.y, direction, shift ? { modifiers: { shift } } : {}),
    );

  test("the wheel sideways, or with shift, scrolls the one under it, without focus", async () => {
    const { setup } = await mountReader(mount, { body: BODY });
    const code = cellOf(setup, "<000>");
    await wheel(setup, code, "right");
    expect(offsetOf(setup)).toBe(4);
    await wheel(setup, code, "down", true);
    expect(offsetOf(setup)).toBe(8);
    await wheel(setup, code, "left");
    await wheel(setup, code, "up", true);
    expect(offsetOf(setup)).toBe(0);
    // At its start it still takes the wheel: the page does not scroll.
    await wheel(setup, code, "up", true);
    expect(rows(setup)[0]).toStartWith(" <000>");
    expect(coloursOf(setup, "━")[0]?.bg).toBe(DARK.colours.surface);
    // Without shift the page scrolls from there.
    await wheel(setup, code, "down");
    expect(rows(setup)[0]).toContain("━");
  });

  test("elsewhere shift and the wheel scroll the page, and a sideways wheel does nothing", async () => {
    const { setup } = await mountReader(mount, { body: BODY });
    const item = cellOf(setup, "item 3");
    const before = setup.captureCharFrame();
    expect(await wheel(setup, item, "right")).toBe(before);
    expect(await wheel(setup, item, "left")).toBe(before);
    await wheel(setup, item, "down", true);
    expect(rows(setup)[0]).toContain("━");
    await wheel(setup, item, "up", true);
    expect(setup.captureCharFrame()).toBe(before);
  });

  test("a press on the track scrolls a page towards it; one on the thumb only takes focus", async () => {
    const { setup } = await mountReader(mount, { body: BODY });
    const { x, y } = cellOf(setup, "━");
    await step(setup, () => setup.mockMouse.click(x + 2, y));
    expect(offsetOf(setup)).toBe(0);
    expect(coloursOf(setup, "━")[0]?.bg).toBe(DARK.colours.selection);
    await step(setup, () => setup.mockMouse.click(x + INNER - 1, y));
    expect(offsetOf(setup)).toBe(INNER - 2);
    await step(setup, () => setup.mockMouse.click(x, y));
    expect(offsetOf(setup)).toBe(0);
  });

  test("a press on the code takes no focus, and text dragged over in a scrolled block is its own", async () => {
    const commented: (readonly PageThreadAnchor[])[] = [];
    const { setup, press } = await mountReader(mount, {
      body: BODY,
      onComment: (anchors) => commented.push(anchors),
    });
    const code = cellOf(setup, "<000>");
    for (let i = 0; i < 5; i++) await wheel(setup, code, "right");
    const mark = cellOf(setup, "<030>");
    await drag(setup, mark, { x: mark.x + 4, y: mark.y });
    expect(selected(setup)).toBe("<030>");
    expect(coloursOf(setup, "━")[0]?.bg).toBe(DARK.colours.surface);
    await press("c");
    expect(commented[0]).toEqual([
      expect.objectContaining({ segmentKey: "0:0:0", quote: "<030>", start: 30 }),
    ]);
  });
});

describe("a mouse selection over a code block's bar", () => {
  const BODY = `${fence(RULER, "last line")}\n\nParagraph one.\n\nParagraph two.\n\n${Array.from(
    { length: 20 },
    (_, n) => `- item ${n + 1}`,
  ).join("\n")}`;

  const noBar = (text: string) => expect(text).not.toMatch(/[─━]/);

  test("copies the code and the paragraph after it, not the bar", async () => {
    const { setup } = await mountReader(mount, { body: BODY });
    const end = cellOf(setup, "one.");
    await drag(setup, cellOf(setup, "last"), { x: end.x + 3, y: end.y });
    expect(selected(setup)).toContain("last line");
    expect(selected(setup)).toContain("Paragraph one.");
    noBar(selected(setup));
  });

  test("does not start on the bar", async () => {
    const { setup } = await mountReader(mount, { body: BODY });
    const { x, y } = cellOf(setup, "━");
    await drag(setup, { x, y }, { x: x + 5, y: y + 2 });
    expect(selected(setup)).toBe("");
  });

  /** The text each row shows selected, the selection as the rows hold it. */
  const held = (setup: Mounted) =>
    pageLines(setup)
      .map((line) => line.getSelectedText())
      .filter((text) => text !== "");

  test("kept while the page scrolls the bar onto another row, copies no bar, and clears whole", async () => {
    const { setup } = await mountReader(mount, { body: BODY });
    const two = cellOf(setup, "two.");
    await drag(setup, cellOf(setup, "<000>"), { x: two.x + 3, y: two.y });
    for (const direction of ["down", "down", "up", "up"] as const) {
      await step(setup, () => setup.mockMouse.scroll(5, 5, direction));
      noBar(selected(setup));
      noBar(held(setup).join("\n"));
    }
    // Back where it was made, it holds what it held.
    expect(selected(setup)).toContain("last line");
    await step(setup, () => setup.mockMouse.scroll(5, 5, "down"));
    await step(setup, () => setup.renderer.clearSelection());
    expect(held(setup)).toEqual([]);
    await step(setup, () => setup.mockMouse.scroll(5, 5, "up"));
    expect(held(setup)).toEqual([]);
  });

  test("still being dragged as the page scrolls under it takes in what is under it on release", async () => {
    const { setup } = await mountReader(mount, { body: BODY });
    const code = cellOf(setup, "<000>");
    const two = cellOf(setup, "two.");
    await step(setup, () => setup.mockMouse.pressDown(code.x, code.y));
    await step(setup, () => setup.mockMouse.moveTo(two.x + 3, two.y));
    noBar(selected(setup));
    await step(setup, () => setup.mockMouse.scroll(two.x + 3, two.y, "down"));
    noBar(selected(setup));
    await step(setup, () => setup.mockMouse.release(two.x + 3, two.y));
    noBar(selected(setup));
    // The page moved up a line: the first row is the block's second, and the bar is on the next.
    expect(selected(setup)).toContain("last line");
    expect(selected(setup)).toContain("Paragraph one.");
  });
});

describe("find in a wide code block", () => {
  const type = async (setup: Mounted, text: string) => {
    for (const char of text) await step(setup, () => setup.mockInput.pressKey(char));
  };

  test("a match off its edge is found, scrolled to and highlighted, and the next one back", async () => {
    const body = `Intro.\n\n${fence(`needle ${RULER} needle end`)}`;
    const { setup, press } = await mountReader(mount, { body });
    await press("f", { ctrl: true });
    await type(setup, "needle");
    expect(setup.captureCharFrame()).toContain("1/2");
    expect(rows(setup)[2]).toStartWith(" needle <000>");
    await press("RETURN");
    expect(setup.captureCharFrame()).toContain("2/2");
    expect(rows(setup)[2]).toContain("needle end");
    expect(new Set(coloursOf(setup, "needle").map((cell) => cell.bg))).toEqual(
      new Set([DARK.colours.searchActive]),
    );
    await press("RETURN");
    expect(rows(setup)[2]).toStartWith(" needle <000>");
  });

  test("starts from what the scrolled block shows", async () => {
    const { setup, press } = await mountReader(mount, {
      body: fence(`foo ${".".repeat(60)} foo`),
    });
    const code = cellOf(setup, "foo");
    for (let i = 0; i < 10; i++) {
      await step(setup, () => setup.mockMouse.scroll(code.x, code.y, "right"));
    }
    await press("f", { ctrl: true });
    await type(setup, "foo");
    expect(setup.captureCharFrame()).toContain("2/2");
  });

  test("the find box moves as the caret scrolls the match's block", async () => {
    const body = `${fence(`${".".repeat(30)}needle${".".repeat(80)}`)}\n\n${"- item\n".repeat(20)}`;
    const { setup, press } = await mountReader(
      mount,
      { body, onComment: () => {} },
      { width: 60, height: 14 },
    );
    const box = () => lines(setup.captureCharFrame()).findIndex((line) => line.includes("1/1"));
    await press("f", { ctrl: true });
    await type(setup, "needle");
    expect(box()).toBeGreaterThan(6);
    const item = cellOf(setup, "item");
    await step(setup, () => setup.mockMouse.click(item.x, item.y));
    await press("v");
    for (let i = 0; i < 72; i++) await press("ARROW_RIGHT");
    expect(box()).toBeLessThan(4);
  });

  test("the find box moves off a match as its block scrolls under it", async () => {
    const body = `${fence(`${".".repeat(30)}needle${".".repeat(80)}`)}\n\n${"- item\n".repeat(20)}`;
    const { setup, press } = await mountReader(mount, { body }, { width: 60, height: 14 });
    const box = () => lines(setup.captureCharFrame()).findIndex((line) => line.includes("1/1"));
    await press("f", { ctrl: true });
    await type(setup, "needle");
    const low = box();
    expect(low).toBeGreaterThan(6);
    const code = cellOf(setup, "....");
    for (let i = 0; i < 6; i++) {
      await step(setup, () => setup.mockMouse.scroll(code.x, code.y, "right"));
    }
    expect(box()).toBeLessThan(4);
    // With the keys back the other way.
    const { x, y } = cellOf(setup, "━");
    await step(setup, () => setup.mockMouse.click(x + 1, y));
    for (let i = 0; i < 6; i++) await press("ARROW_LEFT");
    expect(box()).toBe(low);
  });
});

describe("threads in a wide code block", () => {
  test("revealing one scrolls to its quote, and a press on it there activates it", async () => {
    const filler = Array.from({ length: 12 }, (_, n) => `- item ${n + 1}`).join("\n");
    const body = `${filler}\n\n${fence(RULER)}`;
    const store = threadStore({
      threads: [threadOn(1, body, "<010>"), threadOn(2, body, "<080>")],
      revealThreadId: null,
    });
    const activated: number[] = [];
    const setup = await mount(
      inKit(
        <ThreadedReader body={body} store={store} onActivateThread={(id) => activated.push(id)} />,
      ),
      READER_SIZE,
    );
    await step(setup);
    await step(setup, () => store.set({ revealThreadId: 2 }));
    await step(setup);
    expect(new Set(coloursOf(setup, "<080>").map((cell) => cell.bg))).toEqual(
      new Set([DARK.colours.commentHighlight]),
    );
    const mark = cellOf(setup, "<080>");
    await step(setup, () => setup.mockMouse.click(mark.x + 1, mark.y));
    const plain = cellOf(setup, "<070>");
    await step(setup, () => setup.mockMouse.click(plain.x + 1, plain.y));
    expect(activated).toEqual([2]);
  });
});

describe("select mode in a wide code block", () => {
  const caretCell = (setup: Mounted) => {
    for (const [y, line] of setup.captureSpans().lines.entries()) {
      let x = 0;
      for (const span of line.spans) {
        const [r, g, b] = span.bg.toInts();
        const hex = `#${[r, g, b].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
        if (hex === DARK.colours.caret) return { x, y, text: span.text };
        x += Bun.stringWidth(span.text);
      }
    }
    throw new Error("no caret shows");
  };

  test("v starts at the first column that shows, and c comments on the text there", async () => {
    const commented: (readonly PageThreadAnchor[])[] = [];
    const { setup, press } = await mountReader(mount, {
      body: fence(RULER),
      onComment: (anchors) => commented.push(anchors),
    });
    await press("TAB");
    for (let i = 0; i < 5; i++) await press("ARROW_RIGHT");
    expect(offsetOf(setup)).toBe(20);
    await press("v");
    expect(offsetOf(setup)).toBe(20);
    expect(caretCell(setup).text).toBe("<");
    for (let i = 0; i < 4; i++) await press("ARROW_RIGHT", { shift: true });
    await press("c");
    expect(commented[0]).toEqual([
      expect.objectContaining({ segmentKey: "0:0:0", quote: "<020>", start: 20 }),
    ]);
  });

  test("the block follows the caret past its edge, over an empty line, and back to a short one", async () => {
    const { setup, press } = await mountReader(mount, {
      body: fence(RULER, "", "short", RULER),
      onComment: () => {},
    });
    await press("v");
    for (let i = 0; i < INNER - 1; i++) await press("ARROW_RIGHT");
    expect(offsetOf(setup)).toBe(0);
    await press("ARROW_RIGHT");
    expect(offsetOf(setup)).toBe(5);
    const right = caretCell(setup);
    // Down passes the empty line, as in a block that fits, and lands on the short line's end.
    await press("ARROW_DOWN");
    expect(caretCell(setup)).toMatchObject({ y: right.y + 2, text: "t" });
    expect(offsetOf(setup)).toBe(0);
    // The next line takes the caret back to the column it came from.
    await press("ARROW_DOWN");
    expect(caretCell(setup).y).toBe(right.y + 3);
    expect(offsetOf(setup)).toBe(5);
    await press("ARROW_UP");
    await press("ARROW_LEFT");
    expect(caretCell(setup).text).toBe("r");
  });
});

/** A page body a test changes after the reader is drawn, as a refresh would. */
function bodyStore(initial: string) {
  let body = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => body,
    show(next: string) {
      body = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function LiveBody({ page }: { page: ReturnType<typeof bodyStore> }) {
  return <Reader title="A page" body={useSyncExternalStore(page.subscribe, page.get)} focused />;
}

describe("how far a block is scrolled", () => {
  const TASK = `- [ ] task\n\n${fence(RULER)}`;

  test("lasts through a new body, kept within what is left of its lines", async () => {
    const page = bodyStore(TASK);
    const setup = await mount(inKit(<LiveBody page={page} />), READER_SIZE);
    await step(setup);
    const code = cellOf(setup, "<000>");
    for (let i = 0; i < 10; i++) {
      await step(setup, () => setup.mockMouse.scroll(code.x, code.y, "right"));
    }
    expect(offsetOf(setup)).toBe(40);
    await step(setup, () => page.show(TASK.replace("[ ]", "[x]")));
    expect(offsetOf(setup)).toBe(40);
    await step(setup, () => page.show(TASK.replace(RULER, RULER.slice(0, 50))));
    expect(offsetOf(setup)).toBe(50 - INNER);
    await step(setup, () => setup.mockMouse.scroll(code.x, code.y, "left"));
    expect(offsetOf(setup)).toBe(50 - INNER - 4);
  });
});
