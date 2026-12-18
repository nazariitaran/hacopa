import { afterAll, describe, expect, test } from "bun:test";
import type { TestRendererSetup } from "@opentui/core/testing";
import { testRender } from "@opentui/react/test-utils";
import { act, useSyncExternalStore } from "react";
import { parsePage, segmentsOf } from "../../../../src/core/markdown/segments.ts";
import { DARK } from "../../../../src/core/themes/dark.ts";
import { rendererColours } from "../../../../src/tui/theme.tsx";
import { KitPageLineRenderable } from "../../../../src/tui/widgets/markdown/page-line.ts";
import { Reader, type ReaderProps } from "../../../../src/tui/widgets/markdown/reader.tsx";
import {
  type BlockView,
  type BlockViews,
  type Laid,
  runsWidth,
  segmentAt,
  stacked,
} from "../../../../src/tui/widgets/markdown/runs.ts";
import { HOSTILE } from "../../../fixtures/markdown/hostile.ts";
import { DARK_LOOK, type Mounted, mountPerTest, step, wheelBurst } from "../../render.ts";
import { cellColours, inKit, lines, lineWith, rowOf } from "../helpers.tsx";
import { hostileReader, LAYOUT_HAZARDS, pageLines, shownRows } from "./reader-helpers.tsx";

const mount = mountPerTest();

const PAGE_UP = "\x1b[5~";
const PAGE_DOWN = "\x1b[6~";
const SIZE = { width: 40, height: 12, ...rendererColours(DARK_LOOK) };
const WIDTH = SIZE.width;
const HEIGHT = SIZE.height;
/** The border's two rows. */
const VIEWPORT = HEIGHT - 2;

type Props = Partial<ReaderProps> & { readonly body: ReaderProps["body"] };

async function mountReader(props: Props) {
  const setup = await mount(inKit(<Reader title="A page" focused {...props} />), SIZE);
  // The command layers register in an effect; the next frame has them.
  await step(setup);
  const press = (key: string, modifiers?: { shift?: boolean }) =>
    step(setup, () => setup.mockInput.pressKey(key, modifiers));
  return { setup, press };
}

function items(count: number): string {
  return Array.from({ length: count }, (_, n) => `- Line ${n + 1}`).join("\n");
}

describe("drawing", () => {
  test("a web link's text is a terminal hyperlink to its URL; a link to a page or a path is not", async () => {
    const body = "[docs](https://x.y/docs) https://x.y/bare [[Page]] [rel](Install)";
    const { setup } = await mountReader({ body });
    const chunks = pageLines(setup).flatMap((line) => line.content.chunks);
    const links = chunks
      .filter((chunk) => chunk.text.trim() !== "")
      .map((chunk) => [chunk.text.trim(), chunk.link?.url]);
    expect(links).toEqual([
      ["docs", "https://x.y/docs"],
      ["https://x.y/bare", "https://x.y/bare"],
      ["Page", undefined],
      ["rel", undefined],
    ]);
  });

  test("only the lines on screen are drawn, however long the page", async () => {
    const { setup } = await mountReader({ body: items(5000) });
    expect(shownRows(setup.captureCharFrame(), VIEWPORT)[0]).toBe("• Line 1");
    const drawn = pageLines(setup).filter((line) => line.pageLine !== undefined);
    expect(drawn.length).toBeGreaterThanOrEqual(VIEWPORT);
    expect(drawn.length).toBeLessThanOrEqual(HEIGHT);
    expect(Math.max(...drawn.map((line) => line.pageLine ?? 0))).toBeLessThan(HEIGHT);
  });

  test("the page name is in the border title and problems list with their lines in warning", async () => {
    const { setup } = await mountReader({ body: "text\n\n:::\n\n::: tabs" });
    const frame = setup.captureCharFrame();
    expect(lines(frame)[0]).toContain("┌─A page");
    const header = lineWith(frame, "▲ 2 problems");
    expect(header).toContain("▲ 2 problems");
    expect(frame).toContain("line 3:");
    expect(frame).toContain("line 5:");
    const row = rowOf(frame, "▲ 2 problems");
    const warning = cellColours(setup.captureSpans(), row).filter((cell) => cell.char === "▲");
    expect(warning).toEqual([{ char: "▲", fg: DARK.colours.warning, bg: DARK.colours.background }]);

    const one = await mountReader({ body: "text\n\n:::" });
    const oneFrame = one.setup.captureCharFrame();
    expect(lines(oneFrame)[0]).toContain("┌─A page");
    expect(lineWith(oneFrame, "▲ 1 problem")).toContain("line 3:");
    const none = await mountReader({ body: "text" });
    const noneFrame = none.setup.captureCharFrame();
    expect(lines(noneFrame)[0]).toContain("┌─A page");
    expect(noneFrame).not.toContain("▲");
    // Side padding leaves one blank cell inside the left border before the text.
    expect(lines(noneFrame)[1]).toMatch(/^│ text +│$/);
  });

  test("the problems above the page count a Mermaid fence's problems", async () => {
    const { setup } = await mountReader({ body: "text\n```mermaid\nflowchart TD\n  A ?? B\n```" });
    expect(lineWith(setup.captureCharFrame(), "▲ 1 problem")).toContain("line 4:");
  });

  test("collapses problem list when over 3 problems or when the reader box is short (even after a body update)", async () => {
    const many = await mountReader({
      body: "::a\n\n::b\n\n::c\n\n::d\n\n::e",
    });
    const manyFrame = many.setup.captureCharFrame();
    expect(manyFrame).toContain("▲ 5 problems");
    expect(manyFrame).toContain("line 1:");
    expect(manyFrame).toContain("line 3:");
    expect(manyFrame).toContain("line 5:");
    expect(manyFrame).toContain("and 2 more");

    // Start healthy in a short box (< 8 rows), then update to 2 problems without resizing.
    let body = "Healthy body";
    const listeners = new Set<() => void>();
    const store = {
      get: () => body,
      set(next: string) {
        body = next;
        for (const listener of listeners) listener();
      },
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const short = await mount(inKit(<ShortReader store={store} />), { ...SIZE, height: 6 });
    await step(short);
    expect(short.captureCharFrame()).toContain("Healthy body");

    await step(short, () => store.set("::a\n\n::b\n\nStill visible"));
    await step(short);
    const compactFrame = short.captureCharFrame();
    expect(compactFrame).toContain("▲ 2 problems (lines 1, 3)");
    expect(compactFrame).toContain("::a");
  });

  test("caps laid-out line width near 100 cells on wide viewports", async () => {
    const longParagraph = Array.from({ length: 30 }, (_, n) => `word${n + 1}`).join(" ");
    const setup = await mount(inKit(<Reader title="Wide" body={longParagraph} focused />), {
      ...SIZE,
      width: 150,
      height: 12,
    });
    await step(setup);
    const layout = pageLines(setup)[0]?.model.layout();
    expect(layout?.width).toBe(100);
    expect(layout?.lines.length).toBeGreaterThan(1);
    for (const line of layout?.lines ?? []) {
      expect(runsWidth(line.runs)).toBeLessThanOrEqual(100);
    }
    // The 100 cells are centred in the 145 the reader has: border and padding, then the gap.
    const first = setup
      .captureCharFrame()
      .split("\n")
      .find((line) => line.includes("word1 "));
    const gap = (first?.indexOf("word1") ?? 0) - 2;
    expect(gap).toBeGreaterThanOrEqual(22);
    expect(gap).toBeLessThanOrEqual(23);
  });

  test("an empty page says so, and a page not read yet is blank", async () => {
    const empty = await mountReader({ body: null });
    expect(shownRows(empty.setup.captureCharFrame(), VIEWPORT)[0]).toBe("This page is empty");
    const unread = await mountReader({ body: undefined });
    expect(shownRows(unread.setup.captureCharFrame(), VIEWPORT).join("")).toBe("");
  });

  test("escape sequences in the page draw as plain characters", async () => {
    const body = [
      "# A \x1b[31mred\x1b[0m title",
      "",
      "A \x1b]52;c;aGk=\x07copied line",
      "",
      "```",
      "\x1b[2Jcode",
      "```",
      "",
      "| head |",
      "|---|",
      "| \x1b]8;;https://x.y\x07a \x1b[1mcell\x1b[0m |",
      "",
      // An ESC sequence holds a bracket, which would end the link's text, so these are the 8-bit forms.
      "[link \x9b31mtext\x9d0;title\x9c](https://x.y)",
    ].join("\n");
    const { setup } = await mountReader({ body });
    const frame = setup.captureCharFrame();
    // biome-ignore lint/suspicious/noControlCharactersInRegex: it finds control characters.
    expect(frame).not.toMatch(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/);
    expect(frame).not.toContain("52;c");
    expect(shownRows(frame, VIEWPORT)).toEqual([
      "A red title",
      "",
      "A copied line",
      "",
      " code",
      "",
      "head",
      "──────",
      "a cell",
      "",
    ]);
    const all = await mount(inKit(<Reader title="A page" body={body} focused />), {
      ...SIZE,
      height: 20,
    });
    expect(all.captureCharFrame()).toContain("│ link text ");
  });
});

describe("scrolling", () => {
  test("the row keys scroll by a line and a page, and to the ends", async () => {
    const { setup, press } = await mountReader({ body: items(100) });
    expect(shownRows(await press("ARROW_DOWN"), VIEWPORT)[0]).toBe("• Line 2");
    expect(shownRows(await press(PAGE_DOWN), VIEWPORT)[0]).toBe(`• Line ${2 + VIEWPORT}`);
    expect(shownRows(await press("ARROW_UP"), VIEWPORT)[0]).toBe(`• Line ${1 + VIEWPORT}`);
    expect(shownRows(await press("END"), VIEWPORT).at(-1)).toBe("• Line 100");
    expect(shownRows(await press(PAGE_UP), VIEWPORT)[0]).toBe(`• Line ${101 - 2 * VIEWPORT}`);
    expect(shownRows(await press("HOME"), VIEWPORT)[0]).toBe("• Line 1");
    expect(shownRows(await press("ARROW_UP"), VIEWPORT)[0]).toBe("• Line 1");
    expect(setup.captureCharFrame()).toContain("• Line 1");
  });

  test("the wheel scrolls the page under the pointer", async () => {
    const { setup } = await mountReader({ body: items(100) });
    const down = await step(setup, () => setup.mockMouse.scroll(5, 5, "down"));
    const first = shownRows(down, VIEWPORT)[0];
    expect(first).not.toBe("• Line 1");
    const up = await step(setup, () => setup.mockMouse.scroll(5, 5, "up"));
    expect(shownRows(up, VIEWPORT)[0]).toBe("• Line 1");
  });

  test("wheel events that arrive in one write each scroll a line", async () => {
    const { setup } = await mountReader({ body: items(100) });
    expect(shownRows(await wheelBurst(setup, 5, 5, "down", 10), VIEWPORT)[0]).toBe("• Line 11");
  });

  test("a resize lays the page out at the new width, from the same line", async () => {
    const body = Array.from(
      { length: 30 },
      (_, n) => `Paragraph ${n + 1} has some words to wrap.`,
    ).join("\n\n");
    const { setup, press } = await mountReader({ body });
    await press("ARROW_DOWN");
    await press("ARROW_DOWN");
    const before = shownRows(setup.captureCharFrame(), VIEWPORT);
    await step(setup, () => setup.resize(30, HEIGHT));
    const narrow = lines(setup.captureCharFrame());
    expect(narrow.every((line) => Bun.stringWidth(line) <= 30)).toBe(true);
    await step(setup, () => setup.resize(WIDTH, HEIGHT));
    expect(shownRows(setup.captureCharFrame(), VIEWPORT)).toEqual(before);
  });
});

/**
 * A view of the test's own: `::: callout <title>` is a title line that is a stop, then its body
 * while open; `enter` opens and closes it, and a click names the column it landed on.
 */
function calloutView(clicks: number[]): BlockView {
  return {
    layout(node, context) {
      const open = context.state.get(`${node.id}:open`, false);
      const title: Laid = {
        lines: [{ runs: [{ text: `${open ? "-" : "+"} ${node.title}`, style: { fg: "accent" } }] }],
        stops: [
          {
            key: node.id,
            line: 0,
            height: node.title.startsWith("Tall") ? 3 : 1,
            from: 0,
            to: 2 + Bun.stringWidth(node.title),
            actions: {
              act: () => context.state.set(`${node.id}:open`, !open),
              click: (at) => {
                clicks.push(at?.column ?? -1);
              },
            },
          },
        ],
      };
      if (node.title.startsWith("Tall")) {
        title.lines.push({ runs: [{ text: "  more", style: { fg: "text" } }] });
        title.lines.push({ runs: [{ text: "  and more", style: { fg: "text" } }] });
      }
      const body =
        open && node.kind === "container" ? context.nodes(node.children, context.width) : undefined;
      return body === undefined ? title : stacked([title, body]);
    },
  };
}

function views(clicks: number[] = []): BlockViews {
  return { callout: calloutView(clicks) };
}

/** The row's background at the first cell of `text`. */
function backgroundAt(setup: Mounted, text: string): string | undefined {
  const frame = setup.captureCharFrame();
  const row = rowOf(frame, text);
  const column = [...(lines(frame)[row] ?? "")].indexOf(text[0] ?? "");
  return cellColours(setup.captureSpans(), row)[column]?.bg;
}

const STOPS = [
  "::: callout First",
  "inside the first",
  ":::",
  "",
  "::: callout Second",
  "inside the second",
  ":::",
  "",
  ...Array.from({ length: 12 }, (_, n) => `- filler ${n + 1}`),
  "",
  "::: callout Third",
  "inside the third",
  ":::",
].join("\n");

describe("focus stops", () => {
  test("tab and shift+tab walk the stops on screen, and pass the key on after the last", async () => {
    const { setup, press } = await mountReader({ body: STOPS, views: views() });
    expect(backgroundAt(setup, "+ First")).toBe(DARK.colours.background);
    await press("TAB");
    expect(backgroundAt(setup, "+ First")).toBe(DARK.colours.selection);
    await press("TAB");
    expect(backgroundAt(setup, "+ First")).toBe(DARK.colours.background);
    expect(backgroundAt(setup, "+ Second")).toBe(DARK.colours.selection);
    // The third is below the screen: tab passes on, and no stop has focus.
    await press("TAB");
    expect(backgroundAt(setup, "+ Second")).toBe(DARK.colours.background);
    expect(setup.captureCharFrame()).not.toContain("Third");
    await press("TAB", { shift: true });
    expect(backgroundAt(setup, "+ Second")).toBe(DARK.colours.selection);
    await press("TAB", { shift: true });
    expect(backgroundAt(setup, "+ First")).toBe(DARK.colours.selection);
    await press("TAB", { shift: true });
    expect(backgroundAt(setup, "+ First")).toBe(DARK.colours.background);
  });

  test("enter acts on the stop: the block's state lays the page out again", async () => {
    const { setup, press } = await mountReader({ body: STOPS, views: views() });
    await press("TAB");
    await press("TAB");
    const opened = shownRows(await press("RETURN"), VIEWPORT);
    expect(opened.slice(0, 5)).toEqual(["+ First", "", "- Second", "inside the second", ""]);
    expect(backgroundAt(setup, "- Second")).toBe(DARK.colours.selection);
    expect(shownRows(await press("RETURN"), VIEWPORT)[2]).toBe("+ Second");
  });

  test("the stops on screen move with the scroll; a stop moved to scrolls into view", async () => {
    const body = [
      ...Array.from({ length: VIEWPORT - 2 }, (_, n) => `- ${n}`),
      "",
      "::: callout Tall one",
      ":::",
    ].join("\n");
    const { setup, press } = await mountReader({ body, views: views() });
    const before = shownRows(setup.captureCharFrame(), VIEWPORT);
    expect(before.at(-1)).toBe("+ Tall one");
    await press("TAB");
    const rows = shownRows(setup.captureCharFrame(), VIEWPORT);
    expect(rows.slice(-3)).toEqual(["+ Tall one", "  more", "  and more"]);

    const scrolled = await mountReader({ body: STOPS, views: views() });
    await scrolled.press("END");
    await scrolled.press("TAB");
    expect(backgroundAt(scrolled.setup, "+ Third")).toBe(DARK.colours.selection);
  });

  test("a click on a stop gives it focus and the click, with the column in the stop", async () => {
    const clicks: number[] = [];
    const { setup } = await mountReader({ body: STOPS, views: views(clicks) });
    const frame = setup.captureCharFrame();
    const row = rowOf(frame, "+ Second");
    // Left border (col 0) + 1 cell side padding (col 1) -> text starts at col 2, so col 5 is index 3.
    await step(setup, () => setup.mockMouse.click(5, row));
    await step(setup);
    expect(clicks).toEqual([3]);
    expect(backgroundAt(setup, "+ Second")).toBe(DARK.colours.selection);
  });

  test("a click outside the page's rows reaches no stop, though one lies past the edge", async () => {
    const clicks: number[] = [];
    const { setup, press } = await mountReader({ body: STOPS, views: views(clicks) });
    // The first stop is the line just above the screen, under the top border.
    await press("ARROW_DOWN");
    expect(shownRows(setup.captureCharFrame(), VIEWPORT)[0]).toBe("");
    await step(setup, () => setup.mockMouse.click(2, 0));
    await step(setup, () => setup.mockMouse.click(1, 1));
    const below = [...Array.from({ length: VIEWPORT - 1 }, (_, n) => `- ${n}`), "", STOPS].join(
      "\n",
    );
    const edge = await mount(
      inKit(<Reader title="A page" body={below} views={views(clicks)} focused />),
      SIZE,
    );
    expect(shownRows(edge.captureCharFrame(), VIEWPORT).at(-1)).toBe("");
    await step(edge, () => edge.mockMouse.click(2, HEIGHT - 1));
    await step(edge, () => edge.mockMouse.click(WIDTH - 2, 2));
    expect(clicks).toEqual([]);
    await step(setup);
    expect(setup.captureCharFrame()).not.toContain("- First");
  });

  test("without focus the focused stop is drawn on surface", async () => {
    const store = focusStore();
    const setup = await mount(inKit(<Switching store={store} />), SIZE);
    await step(setup);
    await step(setup, () => setup.mockInput.pressKey("TAB"));
    expect(backgroundAt(setup, "+ First")).toBe(DARK.colours.selection);
    await step(setup, () => store.set(false));
    expect(backgroundAt(setup, "+ First")).toBe(DARK.colours.surface);
  });

  test("focus that comes in with an entry before the body is read takes the first stop once it is", async () => {
    const { setup, show } = await mountEntering({ focused: false, body: undefined });
    await step(setup, () => show({ focused: true }));
    await step(setup, () => show({ body: STOPS }));
    await step(setup);
    expect(backgroundAt(setup, "+ First")).toBe(DARK.colours.selection);
  });

  test("focus that comes in with an entry and no stop on screen leaves no stop focused", async () => {
    const body = ["::: callout First", ":::", "", items(20)].join("\n");
    const { setup, show } = await mountEntering({ focused: true, body });
    await step(setup);
    expect(backgroundAt(setup, "+ First")).toBe(DARK.colours.selection);
    await step(setup, () => setup.mockInput.pressKey("END"));
    expect(setup.captureCharFrame()).not.toContain("First");
    await step(setup, () => show({ focused: false }));
    await step(setup, () => show({ focused: true }));
    await step(setup, () => setup.mockInput.pressKey("HOME"));
    expect(backgroundAt(setup, "+ First")).toBe(DARK.colours.background);
  });

  test("enter does nothing on a focused stop scrolled off the screen", async () => {
    const { setup, press } = await mountReader({ body: STOPS, views: views() });
    await press("TAB");
    await press("END");
    expect(setup.captureCharFrame()).not.toContain("First");
    await press("RETURN");
    await press("HOME");
    expect(shownRows(setup.captureCharFrame(), VIEWPORT)[0]).toBe("+ First");
  });
});

describe("selections", () => {
  test("each drawn line carries its runs with their segment's key and column", async () => {
    const body = "# Title\n\nSome **bold** words in a paragraph that wraps onto a second line.";
    const { setup } = await mountReader({ body });
    const frame = setup.captureCharFrame();
    const row = rowOf(frame, "words");
    const column = [...(lines(frame)[row] ?? "")].join("").indexOf("words");
    await step(setup, () => setup.mockMouse.drag(column, row, column + 4, row));
    const selection = setup.renderer.getSelection();
    expect(selection?.getSelectedText()).toBe("words");
    const [selected] = selection?.selectedRenderables ?? [];
    if (!(selected instanceof KitPageLineRenderable)) throw new Error("no page line selected");
    const range = selected.getSelection();
    if (range === null) throw new Error("no range");
    const at = segmentAt(selected.runs, range.start);
    const segments = new Map(segmentsOf(parsePage(body)).map((each) => [each.key, each.text]));
    expect(at?.segment).toBe("0:1:0");
    const text = segments.get(at?.segment ?? "") ?? "";
    expect(text.slice(at?.column ?? 0, (at?.column ?? 0) + 5)).toBe("words");
  });
});

interface Shown {
  readonly focused: boolean;
  readonly body: string | undefined;
}

interface ShownStore {
  get(): Shown;
  subscribe(listener: () => void): () => void;
}

function Entering({ store }: { store: ShownStore }) {
  const now = useSyncExternalStore(store.subscribe, store.get);
  return <Reader title="A page" body={now.body} views={views()} focused={now.focused} entry={1} />;
}

/** A reader given `entry` 1, whose focus and body a test changes from outside React. */
async function mountEntering(initial: Shown) {
  let shown = initial;
  const listeners = new Set<() => void>();
  const show = (next: Partial<Shown>) => {
    shown = { ...shown, ...next };
    for (const listener of listeners) listener();
  };
  const store: ShownStore = {
    get: () => shown,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const setup = await mount(inKit(<Entering store={store} />), SIZE);
  await step(setup);
  return { setup, show };
}

/** Whether a reader has focus, outside React, so a test can take it away. */
function focusStore() {
  let focused = true;
  const listeners = new Set<() => void>();
  return {
    get: () => focused,
    set(value: boolean) {
      focused = value;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function ShortReader({
  store,
}: {
  store: { get(): string; subscribe(listener: () => void): () => void };
}) {
  const text = useSyncExternalStore(store.subscribe, store.get);
  return <Reader title="Short" body={text} focused />;
}

function Switching({ store }: { store: ReturnType<typeof focusStore> }) {
  const focused = useSyncExternalStore(store.subscribe, store.get);
  return <Reader title="A page" body={STOPS} views={views()} focused={focused} />;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: it finds control characters.
const CONTROL = /[\x00-\x09\x0b-\x1f\x7f-\x9f]/;

describe("hostile pages", () => {
  // One renderer for them all: each case mounts a new reader in it, as a newly shown page does.
  const hostile = hostileReader();
  let shared: TestRendererSetup | undefined;
  afterAll(async () => {
    const setup = shared;
    if (setup === undefined) return;
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await act(async () => {
      await setup.dispose();
    });
  });

  for (const title of LAYOUT_HAZARDS) {
    const source = HOSTILE.find(([name]) => name === title)?.[1];
    test(`${title}: every line is within the width and no control byte is drawn`, async () => {
      if (source === undefined) throw new Error(`no hostile page "${title}"`);
      shared ??= await testRender(hostile.node, {
        width: 80,
        height: 24,
        exitOnCtrlC: false,
        autoFocus: false,
      });
      const setup = shared;
      await act(async () => hostile.show(title, source));
      await act(async () => {
        await setup.renderOnce();
      });
      const layout = pageLines(setup)[0]?.model.layout();
      expect(layout?.width).toBe(80 - 5);
      const texts = (layout?.lines ?? []).map((line) => line.runs.map((run) => run.text).join(""));
      const tooWide = (layout?.lines ?? []).filter(
        (line, index) => runsWidth(line.runs) > 75 && texts[index] !== "",
      );
      expect(tooWide).toEqual([]);
      expect(texts.filter((text) => CONTROL.test(text))).toEqual([]);
      expect(setup.captureCharFrame()).not.toMatch(CONTROL);
    }, 10_000);
  }
});
