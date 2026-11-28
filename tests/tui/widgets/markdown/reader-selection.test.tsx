import { describe, expect, test } from "bun:test";
import { CliRenderEvents, type Renderable } from "@opentui/core";
import { ManualClock } from "@opentui/core/testing";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useSyncExternalStore } from "react";
import type { PageThread, PageThreadAnchor } from "../../../../src/core/comment.ts";
import { createAnchor } from "../../../../src/core/markdown/anchors.ts";
import { parsePage, segmentsOf } from "../../../../src/core/markdown/segments.ts";
import { syntaxSpans } from "../../../../src/core/syntax.ts";
import { DARK } from "../../../../src/core/themes/dark.ts";
import { APP_COMMANDS } from "../../../../src/tui/commands/app-commands.ts";
import { useCommandLayer } from "../../../../src/tui/commands/layers.tsx";
import { rendererColours } from "../../../../src/tui/theme.tsx";
import { createHighlighter } from "../../../../src/tui/widgets/markdown/highlighter.ts";
import { HighlighterProvider } from "../../../../src/tui/widgets/markdown/highlighter-context.tsx";
import { KitPageLineRenderable } from "../../../../src/tui/widgets/markdown/page-line.ts";
import { Reader, type ReaderProps } from "../../../../src/tui/widgets/markdown/reader.tsx";
import {
  MOVE_ONTO_WORD_NOTICE,
  type RevealThreadRequest,
} from "../../../../src/tui/widgets/markdown/reader-model.ts";
import { benchPage } from "../../../fixtures/markdown/bench-page.ts";
import { mountApp } from "../../commands/harness.tsx";
import { median } from "../../pty.ts";
import { DARK_LOOK, type Mounted, mountPerTest, step } from "../../render.ts";
import { cellColours, inKit, lines, rowOf } from "../helpers.tsx";

const mount = mountPerTest();

const SIZE = { width: 40, height: 12, ...rendererColours(DARK_LOOK) };
const VIEWPORT = SIZE.height - 2;

function shownRows(frame: string): string[] {
  return lines(frame)
    .slice(1, 1 + VIEWPORT)
    .map((line) => line.slice(2, -3).trimEnd());
}

/** Builds a PageThread anchored to the first occurrence of `quote` in `body`. */
function threadOn(
  id: number,
  body: string,
  quote: string,
  options: { resolved?: boolean; detached?: boolean } = {},
): PageThread {
  const segments = segmentsOf(parsePage(body));
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg === undefined) continue;
    const at = seg.text.indexOf(quote);
    if (at < 0) continue;
    const anchor = createAnchor(segments, i, at, at + quote.length);
    if (anchor === undefined) continue;
    return {
      id,
      pageId: 1,
      resolved: options.resolved ?? false,
      anchors: [{ ...anchor, detached: options.detached ?? false }],
      comments: [],
      created: "2026-01-01T00:00:00.000Z",
      updated: "2026-01-01T00:00:00.000Z",
    };
  }
  throw new Error(`quote not found: ${quote}`);
}

/** Finds the cell `(x, y)` of the first character of `needle` on the row containing `rowMatch`. */
function cellOf(setup: Mounted, needle: string, rowMatch = needle): { x: number; y: number } {
  const frame = setup.captureCharFrame();
  const y = rowOf(frame, rowMatch);
  const row = lines(frame)[y] ?? "";
  const idx = row.indexOf(needle);
  if (idx < 0) throw new Error(`"${needle}" not found in row: ${row}`);
  const x = Bun.stringWidth(row.slice(0, idx));
  return { x, y };
}

/** Returns the cell colours for every code point of `needle` on the row containing `rowMatch`. */
function coloursOf(setup: Mounted, needle: string, rowMatch = needle) {
  const frame = setup.captureCharFrame();
  const y = rowOf(frame, rowMatch);
  const row = lines(frame)[y] ?? "";
  const idx = row.indexOf(needle);
  if (idx < 0) throw new Error(`"${needle}" not found in row: ${row}`);
  const start = [...row.slice(0, idx)].length;
  const count = [...needle].length;
  return cellColours(setup.captureSpans(), y).slice(start, start + count);
}

function firstPageLine(setup: Mounted): KitPageLineRenderable {
  let found: KitPageLineRenderable | undefined;
  const visit = (node: Renderable) => {
    if (found !== undefined) return;
    if (node instanceof KitPageLineRenderable) {
      found = node;
      return;
    }
    for (const child of node.getChildren()) visit(child as Renderable);
  };
  visit(setup.renderer.root);
  if (found === undefined) throw new Error("no KitPageLineRenderable found");
  return found;
}

type Props = Partial<ReaderProps> & { readonly body: ReaderProps["body"] };

async function mountReader(
  props: Props,
  extra?: { clock?: ManualClock; width?: number; height?: number },
) {
  const setup = await mount(inKit(<Reader title="A page" focused {...props} />), {
    ...SIZE,
    ...(extra?.width === undefined ? {} : { width: extra.width }),
    ...(extra?.height === undefined ? {} : { height: extra.height }),
    ...(extra?.clock === undefined ? {} : { clock: extra.clock }),
  });
  await step(setup);
  const press = (key: string, modifiers?: { shift?: boolean; ctrl?: boolean }) =>
    step(setup, () => setup.mockInput.pressKey(key, modifiers));
  return { setup, press };
}

interface ControlledProps {
  readonly threads?: readonly PageThread[];
  readonly activeThreadId?: number | null;
  readonly revealThreadId?: RevealThreadRequest | null;
}

function makePropStore(initial: ControlledProps) {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(next: Partial<ControlledProps>) {
      state = { ...state, ...next };
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function ControlledReader(props: {
  body: string;
  store: ReturnType<typeof makePropStore>;
  onActivateThread?: (id: number) => void;
  onComment?: (anchors: readonly PageThreadAnchor[]) => void;
  onNotice?: (message: string) => void;
}) {
  const { threads, activeThreadId, revealThreadId } = useSyncExternalStore(
    props.store.subscribe,
    props.store.get,
  );
  return (
    <Reader
      title="A page"
      body={props.body}
      focused
      threads={threads}
      activeThreadId={activeThreadId}
      revealThreadId={revealThreadId}
      onActivateThread={props.onActivateThread}
      onComment={props.onComment}
      onNotice={props.onNotice}
    />
  );
}

describe("thread highlights", () => {
  test("renders normal and active open-thread highlights, ignoring resolved and detached anchors", async () => {
    const body = "Alpha beta gamma delta epsilon.";
    const threads = [
      threadOn(1, body, "Alpha"),
      threadOn(2, body, "beta"),
      threadOn(3, body, "gamma", { resolved: true }),
      threadOn(4, body, "delta", { detached: true }),
    ];
    const { setup } = await mountReader({ body, threads, activeThreadId: 2 });

    for (const cell of coloursOf(setup, "Alpha")) {
      expect(cell.bg).toBe(DARK.colours.commentHighlight);
    }
    for (const cell of coloursOf(setup, "beta")) {
      expect(cell.bg).toBe(DARK.colours.commentActive);
    }
    for (const cell of coloursOf(setup, "gamma")) {
      expect(cell.bg).toBe(DARK.colours.background);
    }
    for (const cell of coloursOf(setup, "delta")) {
      expect(cell.bg).toBe(DARK.colours.background);
    }
  });

  test("highlights wrap across lines and stay aligned after scrolling", async () => {
    const filler = Array.from({ length: 12 }, (_, n) => `- filler ${n + 1}`).join("\n");
    const para = "Before one two three four five six seven eight nine after.";
    const body = `${filler}\n\n${para}`;
    const threads = [threadOn(1, body, "four five six seven")];
    const { setup, press } = await mountReader({ body, threads }, { width: 30, height: 10 });

    await press("END");
    const frame = setup.captureCharFrame();
    expect(frame).toContain("four");
    expect(frame).toContain("seven");
    for (const word of ["four", "five", "six", "seven"]) {
      for (const cell of coloursOf(setup, word)) {
        expect(cell.bg).toBe(DARK.colours.commentHighlight);
      }
    }
    for (const cell of coloursOf(setup, "Before")) {
      expect(cell.bg).toBe(DARK.colours.background);
    }
  });

  test("highlights CJK wide characters accurately, including across line wraps", async () => {
    const body = "日本語のテスト文字列をハイライトします";
    const threads = [threadOn(1, body, "テスト文字")];
    const { setup } = await mountReader({ body, threads }, { width: 16, height: 10 });

    for (const ch of ["テ", "ス", "ト", "文", "字"]) {
      const cells = coloursOf(setup, ch);
      expect(cells[0]?.bg).toBe(DARK.colours.commentHighlight);
    }
    expect(coloursOf(setup, "日")[0]?.bg).toBe(DARK.colours.background);
    expect(coloursOf(setup, "列")[0]?.bg).toBe(DARK.colours.background);
  });

  test("preserves code syntax highlighting fg tokens under commentHighlight and commentActive", async () => {
    const body = "```ts\nconst x = 42;\n```";
    const spans = syntaxSpans([
      [0, 5, "keyword"],
      [10, 12, "number"],
    ]);
    const highlighter = createHighlighter({
      client: () => ({
        highlightOnce: async () => ({
          highlights: spans.map((s) => [
            s.start,
            s.end,
            s.token === "syntaxKeyword" ? "keyword" : "number",
          ]),
        }),
        destroy: async () => {},
      }),
    });
    const threads = [threadOn(1, body, "const x = 42")];
    const store = makePropStore({ threads, activeThreadId: null });
    const setup = await mount(
      inKit(
        <HighlighterProvider highlighter={highlighter}>
          <ControlledReader body={body} store={store} />
        </HighlighterProvider>,
      ),
      SIZE,
    );
    await step(setup);
    await Bun.sleep(10);
    await step(setup);

    // Normal comment highlight preserves syntaxKeyword and syntaxNumber fg.
    for (const cell of coloursOf(setup, "const")) {
      expect(cell.fg).toBe(DARK.colours.syntaxKeyword);
      expect(cell.bg).toBe(DARK.colours.commentHighlight);
    }
    for (const cell of coloursOf(setup, "42")) {
      expect(cell.fg).toBe(DARK.colours.syntaxNumber);
      expect(cell.bg).toBe(DARK.colours.commentHighlight);
    }

    // Active thread switches bg to commentActive while keeping fg intact.
    await step(setup, () => store.set({ activeThreadId: 1 }));
    for (const cell of coloursOf(setup, "const")) {
      expect(cell.fg).toBe(DARK.colours.syntaxKeyword);
      expect(cell.bg).toBe(DARK.colours.commentActive);
    }
    for (const cell of coloursOf(setup, "42")) {
      expect(cell.fg).toBe(DARK.colours.syntaxNumber);
      expect(cell.bg).toBe(DARK.colours.commentActive);
    }
  });
});

describe("the mouse selection check", () => {
  test("runs on each frame only while the reader is active", async () => {
    let on = true;
    const listeners = new Set<() => void>();
    const active: ReactiveMatcher = {
      get: () => on,
      subscribe(listener) {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    };
    const turn = (next: boolean) => {
      on = next;
      for (const listener of listeners) listener();
    };
    const { setup } = await mountReader({ body: "Alpha beta gamma", onComment: () => {}, active });
    const frames = () => setup.renderer.listenerCount(CliRenderEvents.FRAME);
    const listening = frames();

    await step(setup, () => turn(false));
    expect(frames()).toBe(listening - 1);
    await step(setup, () => turn(true));
    expect(frames()).toBe(listening);
  });
});

describe("click to activate & reveal hidden threads", () => {
  test("clicking a highlight activates its thread (normal, wrapped, scrolled); dragging does not", async () => {
    const filler = Array.from({ length: 12 }, (_, n) => `- item ${n + 1}`).join("\n");
    const body = `${filler}\n\nAlpha beta gamma delta epsilon zeta eta theta.`;
    const threads = [threadOn(7, body, "delta epsilon zeta eta")];
    const activated: number[] = [];
    const { setup, press } = await mountReader(
      { body, threads, onActivateThread: (id) => activated.push(id) },
      { width: 30, height: 10 },
    );

    await press("END");
    const pos = cellOf(setup, "zeta");
    await step(setup, () => setup.mockMouse.click(pos.x, pos.y));
    expect(activated).toEqual([7]);

    // Dragging across the highlight selects text instead of activating the thread.
    await step(setup, () => setup.mockMouse.drag(pos.x, pos.y, pos.x + 3, pos.y));
    expect(activated).toEqual([7]);
    expect(setup.renderer.getSelection()?.getSelectedText()).toBe("zeta");

    // Clicking non-highlighted text does not activate.
    const plain = cellOf(setup, "Alpha");
    await step(setup, () => setup.mockMouse.click(plain.x, plain.y));
    expect(activated).toEqual([7]);
  });

  test("revealing a thread opens a closed expander and scrolls it into view", async () => {
    const filler = Array.from({ length: 12 }, (_, n) => `- line ${n + 1}`).join("\n");
    const body = `${filler}\n\n::: details Hidden section\nSecret quoted text inside.\n:::`;
    const threads = [threadOn(11, body, "Secret quoted")];
    const store = makePropStore({ threads, revealThreadId: null });
    const setup = await mount(inKit(<ControlledReader body={body} store={store} />), SIZE);
    await step(setup);
    expect(setup.captureCharFrame()).not.toContain("Secret quoted");

    await step(setup, () => store.set({ revealThreadId: 11 }));
    await step(setup);
    expect(setup.captureCharFrame()).toContain("Secret quoted");
    for (const cell of coloursOf(setup, "Secret")) {
      expect(cell.bg).toBe(DARK.colours.commentHighlight);
    }
  });

  test("revealing a thread switches an inactive tab (including nested inside a closed expander)", async () => {
    const body = [
      "::: details Outer",
      "::: tabs",
      "::: tab First",
      "First tab body.",
      ":::",
      "::: tab Second",
      "Nested target quote here.",
      ":::",
      ":::",
      ":::",
    ].join("\n");
    const threads = [threadOn(22, body, "Nested target")];
    const store = makePropStore({ threads, revealThreadId: null });
    const setup = await mount(inKit(<ControlledReader body={body} store={store} />), SIZE);
    await step(setup);
    expect(setup.captureCharFrame()).not.toContain("Nested target");

    await step(setup, () => store.set({ revealThreadId: { id: 22, seq: 1 } }));
    await step(setup);
    expect(setup.captureCharFrame()).toContain("Nested target");
    for (const cell of coloursOf(setup, "Nested")) {
      expect(cell.bg).toBe(DARK.colours.commentHighlight);
    }
  });

  test("re-revealing the same thread with a new seq scrolls back to it", async () => {
    const body = [
      "Top target line.",
      "",
      ...Array.from({ length: 20 }, (_, n) => `- filler ${n + 1}`),
    ].join("\n");
    const threads = [threadOn(3, body, "Top target")];
    const store = makePropStore({ threads, revealThreadId: { id: 3, seq: 1 } });
    const setup = await mount(inKit(<ControlledReader body={body} store={store} />), SIZE);
    await step(setup);
    await step(setup, () => setup.mockInput.pressKey("END"));
    expect(setup.captureCharFrame()).not.toContain("Top target");

    await step(setup, () => store.set({ revealThreadId: { id: 3, seq: 2 } }));
    await step(setup);
    expect(setup.captureCharFrame()).toContain("Top target");
  });
});

describe("mouse selection -> c to comment", () => {
  test("single-paragraph mouse drag + c creates anchor and keeps copy-on-select", async () => {
    const body = "Some **bold** words in a paragraph.";
    const commented: (readonly PageThreadAnchor[])[] = [];
    const { setup, press } = await mountReader({
      body,
      onComment: (anchors) => commented.push(anchors),
    });

    const pos = cellOf(setup, "words");
    await step(setup, () => setup.mockMouse.drag(pos.x, pos.y, pos.x + 4, pos.y));
    expect(setup.renderer.getSelection()?.getSelectedText()).toBe("words");

    await press("c");
    expect(commented).toHaveLength(1);
    expect(commented[0]).toHaveLength(1);
    expect(commented[0]?.[0]?.quote).toBe("words");
    expect(commented[0]?.[0]?.segmentKey).toBe("0:0:0");
  });

  test("multi-paragraph mouse drag + c creates one anchor per selected segment", async () => {
    const body = "First paragraph text.\n\nSecond paragraph text.";
    const commented: (readonly PageThreadAnchor[])[] = [];
    const { setup, press } = await mountReader({
      body,
      onComment: (anchors) => commented.push(anchors),
    });

    const start = cellOf(setup, "paragraph", "First paragraph");
    const end = cellOf(setup, "Second", "Second paragraph");
    await step(setup, () => setup.mockMouse.drag(start.x, start.y, end.x + 5, end.y));
    await press("c");

    expect(commented).toHaveLength(1);
    expect(commented[0]?.map((a) => ({ key: a.segmentKey, quote: a.quote }))).toEqual([
      { key: "0:0:0", quote: "paragraph text." },
      { key: "0:1:0", quote: "Second" },
    ]);
  });

  test("selecting text outside the page (header) or pressing c with no selection cannot comment", async () => {
    const body = "Page body text.";
    const commented: (readonly PageThreadAnchor[])[] = [];
    const { setup, press } = await mountReader({
      body,
      onComment: (anchors) => commented.push(anchors),
    });

    // No selection: c does nothing.
    await press("c");
    expect(commented).toEqual([]);

    // Drag across the header title "A page": cannot comment.
    const header = cellOf(setup, "A page");
    await step(setup, () => setup.mockMouse.drag(header.x, header.y, header.x + 5, header.y));
    await press("c");
    expect(commented).toEqual([]);
  });
});

function ReaderWithStack() {
  useCommandLayer("stack");
  return <Reader title="A page" body="Alpha beta" focused onComment={() => {}} />;
}

describe("keyboard select mode", () => {
  test("v enters at first visible text (skipping off-screen lines) and highlights caret", async () => {
    const body = Array.from({ length: 16 }, (_, n) => `Paragraph ${n + 1} word.`).join("\n\n");
    const commented: (readonly PageThreadAnchor[])[] = [];
    const { setup, press } = await mountReader({
      body,
      onComment: (anchors) => commented.push(anchors),
    });

    // Scroll down so Paragraph 1 is off-screen.
    await press("ARROW_DOWN");
    await press("ARROW_DOWN");
    const firstVisible = shownRows(setup.captureCharFrame())[0] ?? "";
    expect(firstVisible).toStartWith("Paragraph 2");

    await press("v");
    const firstChar = coloursOf(setup, "P", "Paragraph 2")[0];
    expect(firstChar?.fg).toBe(DARK.colours.background);
    expect(firstChar?.bg).toBe(DARK.colours.caret);

    // c on bare caret comments on the word under the caret ("Paragraph") and exits select mode.
    await press("c");
    expect(commented).toHaveLength(1);
    expect(commented[0]?.[0]?.quote).toBe("Paragraph");
    expect(commented[0]?.[0]?.segmentKey).toBe("0:1:0");
    // Caret highlight is gone after exiting select mode.
    expect(coloursOf(setup, "P", "Paragraph 2")[0]?.bg).toBe(DARK.colours.background);
  });

  test("arrows move and scroll viewport; shift+arrows extend selection; caret > selection > commentActive > commentHighlight", async () => {
    const body = "Alpha beta gamma.\n\nSecond line.";
    const threads = [threadOn(1, body, "Alpha beta gamma.")];
    const commented: (readonly PageThreadAnchor[])[] = [];
    const { setup, press } = await mountReader({
      body,
      threads,
      activeThreadId: 1,
      onComment: (anchors) => commented.push(anchors),
    });

    const initialLayout = firstPageLine(setup).model.layout();
    await press("v");
    // Entering select mode and moving the caret must not trigger a page re-layout.
    expect(firstPageLine(setup).model.layout()).toBe(initialLayout);
    // Caret on 'A' overrides commentActive; 'l' keeps commentActive.
    expect(coloursOf(setup, "A", "Alpha")[0]).toMatchObject({
      fg: DARK.colours.background,
      bg: DARK.colours.caret,
    });
    expect(coloursOf(setup, "l", "Alpha")[0]?.bg).toBe(DARK.colours.commentActive);

    // Shift+Right extends selection across "Alp" -> 'A','l' on selection, 'p' on caret, 'h' on commentActive.
    await press("ARROW_RIGHT", { shift: true });
    await press("ARROW_RIGHT", { shift: true });
    expect(firstPageLine(setup).model.layout()).toBe(initialLayout);
    expect(coloursOf(setup, "A", "Alpha")[0]).toMatchObject({
      fg: DARK.colours.text,
      bg: DARK.colours.selection,
    });
    expect(coloursOf(setup, "l", "Alpha")[0]).toMatchObject({
      fg: DARK.colours.text,
      bg: DARK.colours.selection,
    });
    expect(coloursOf(setup, "p", "Alpha")[0]).toMatchObject({
      fg: DARK.colours.background,
      bg: DARK.colours.caret,
    });
    expect(coloursOf(setup, "h", "Alpha")[0]?.bg).toBe(DARK.colours.commentActive);

    // Extend down to second paragraph and comment -> two anchors!
    await press("ARROW_DOWN", { shift: true });
    await press("c");
    expect(commented).toHaveLength(1);
    expect(commented[0]?.map((a) => a.quote)).toEqual(["Alpha beta gamma.", "Sec"]);
  });

  test("moving caret down past the bottom of the viewport scrolls to keep caret in view", async () => {
    const body = Array.from({ length: 15 }, (_, n) => `Line ${n + 1}`).join("\n\n");
    const { setup, press } = await mountReader({
      body,
      onComment: () => {},
    });

    await press("v");
    for (let i = 0; i < VIEWPORT + 2; i++) await press("ARROW_DOWN");
    const rows = shownRows(setup.captureCharFrame());
    expect(rows[0]).not.toBe("Line 1");
    expect(rows.some((r) => r.includes("Line 12"))).toBe(true);
  });

  test("c on whitespace emits notice and stays in select mode", async () => {
    const body = "One two";
    const commented: (readonly PageThreadAnchor[])[] = [];
    const notices: string[] = [];
    const { press } = await mountReader({
      body,
      onComment: (anchors) => commented.push(anchors),
      onNotice: (message) => notices.push(message),
    });

    await press("v");
    // Move right 3 times: 'O' -> 'n' -> 'e' -> ' '
    await press("ARROW_RIGHT");
    await press("ARROW_RIGHT");
    await press("ARROW_RIGHT");
    await press("c");

    expect(commented).toEqual([]);
    expect(notices).toEqual([MOVE_ONTO_WORD_NOTICE]);
    // Still in select mode: moving right onto 't' and pressing c comments on "two"!
    await press("ARROW_RIGHT");
    await press("c");
    expect(commented).toHaveLength(1);
    expect(commented[0]?.[0]?.quote).toBe("two");
  });

  test("escape exits keyboard select mode and intercepts before screen pop", async () => {
    const clock = new ManualClock();
    const popped: string[] = [];
    const { setup } = await mountApp(mount, {
      renderer: { ...SIZE, clock },
      commands: [
        ...APP_COMMANDS.filter((c) => c.id !== "screen.back"),
        {
          id: "test.pop",
          title: "Pop",
          layer: "stack",
          keys: ["escape"],
          run: () => void popped.push("pop"),
        },
      ],
      children: <ReaderWithStack />,
    });
    await step(setup);

    await step(setup, () => setup.mockInput.pressKey("v"));
    expect(coloursOf(setup, "A", "Alpha")[0]?.bg).toBe(DARK.colours.caret);

    // First escape exits select mode and does NOT pop the screen.
    await step(setup, () => setup.mockInput.pressEscape());
    await step(setup, () => clock.advance(20));
    expect(coloursOf(setup, "A", "Alpha")[0]?.bg).toBe(DARK.colours.background);
    expect(popped).toEqual([]);

    // Second escape (now outside select mode) reaches the stack layer.
    await step(setup, () => setup.mockInput.pressEscape());
    await step(setup, () => clock.advance(20));
    expect(popped).toEqual(["pop"]);
  });

  test("read-only reader without onComment does not enter select mode on v", async () => {
    const { setup, press } = await mountReader({ body: "Alpha beta", readOnly: true });
    await press("v");
    expect(coloursOf(setup, "A", "Alpha")[0]?.bg).toBe(DARK.colours.background);
  });

  test("mouse click exits keyboard select mode", async () => {
    const { setup, press } = await mountReader({
      body: "Alpha beta",
      onComment: () => {},
    });
    await press("v");
    expect(coloursOf(setup, "A", "Alpha")[0]?.bg).toBe(DARK.colours.caret);
    const pos = cellOf(setup, "beta");
    await step(setup, () => setup.mockMouse.click(pos.x, pos.y));
    expect(coloursOf(setup, "A", "Alpha")[0]?.bg).toBe(DARK.colours.background);
  });

  test("keyboard select mode supports shift+up/shift+left, CJK wide characters, and wrapped lines", async () => {
    const body = "日本語テスト\n\nOne two three four five six.";
    const commented: (readonly PageThreadAnchor[])[] = [];
    const { press } = await mountReader(
      { body, onComment: (anchors) => commented.push(anchors) },
      { width: 18, height: 10 },
    );

    await press("v");
    // Move right onto '本' then extend right onto '語' and comment.
    await press("ARROW_RIGHT");
    await press("ARROW_RIGHT", { shift: true });
    await press("c");
    expect(commented[0]?.[0]?.quote).toBe("本語");

    // Re-enter select mode, move down into wrapped paragraph, extend with shift+left & shift+up.
    await press("v");
    await press("ARROW_DOWN"); // "One two three"
    await press("ARROW_DOWN"); // "four five six."
    await press("ARROW_RIGHT");
    await press("ARROW_RIGHT");
    await press("ARROW_LEFT", { shift: true });
    await press("ARROW_UP", { shift: true });
    await press("c");
    expect(commented[1]?.[0]?.quote).toBe("ne two three fou");
  });

  test("hardbreak (\\n) and multi-space wrap step cleanly without landing on invisible chars", async () => {
    const body = "abc  \ndef\n\none    two";
    const commented: (readonly PageThreadAnchor[])[] = [];
    const { press } = await mountReader(
      { body, onComment: (anchors) => commented.push(anchors) },
      { width: 10, height: 10 },
    );

    await press("v");
    // Step right across 'a','b','c' -> skips '\n' straight to 'd'!
    await press("ARROW_RIGHT");
    await press("ARROW_RIGHT");
    await press("ARROW_RIGHT");
    await press("c");
    expect(commented[0]?.[0]?.quote).toBe("def");

    // Vertical move from 'a' down to 'd' across hardbreak, and back up to 'a'.
    await press("v");
    await press("ARROW_DOWN");
    await press("c");
    expect(commented[1]?.[0]?.quote).toBe("def");

    // Multi-space wrap: "one    two" wraps at width 10; stepping right from 'e' skips collapsed spaces to 't'.
    await press("v");
    await press("ARROW_DOWN"); // def
    await press("ARROW_DOWN"); // one
    await press("ARROW_RIGHT"); // n
    await press("ARROW_RIGHT"); // e
    await press("ARROW_RIGHT"); // skips collapsed spaces -> 't' of "two" (or space if on same line)
    await press("ARROW_RIGHT"); // into "two"
    await press("c");
    expect(commented[2]?.[0]?.quote).toBe("two");
  });
});

describe("edge cases & speed", () => {
  test("delayed threads arrival retries a pending revealThreadId", async () => {
    const body = "Intro.\n\n::: details Hidden\nDelayed secret text.\n:::";
    const threads = [threadOn(99, body, "Delayed secret")];
    const store = makePropStore({ threads: [], revealThreadId: 99 });
    const setup = await mount(inKit(<ControlledReader body={body} store={store} />), SIZE);
    await step(setup);
    expect(setup.captureCharFrame()).not.toContain("Delayed secret");

    // Threads arrive later: pending reveal opens the expander and shows the quote.
    await step(setup, () => store.set({ threads }));
    await step(setup);
    expect(setup.captureCharFrame()).toContain("Delayed secret");
    for (const cell of coloursOf(setup, "Delayed")) {
      expect(cell.bg).toBe(DARK.colours.commentHighlight);
    }
  });

  test("overlapping threads show active over normal and click activates the active thread", async () => {
    const body = "Alpha beta gamma delta.";
    const threads = [threadOn(1, body, "Alpha beta gamma"), threadOn(2, body, "beta gamma delta")];
    const activated: number[] = [];
    const { setup } = await mountReader({
      body,
      threads,
      activeThreadId: 2,
      onActivateThread: (id) => activated.push(id),
    });

    expect(coloursOf(setup, "Alpha")[0]?.bg).toBe(DARK.colours.commentHighlight);
    expect(coloursOf(setup, "beta")[0]?.bg).toBe(DARK.colours.commentActive);
    expect(coloursOf(setup, "delta")[0]?.bg).toBe(DARK.colours.commentActive);

    const pos = cellOf(setup, "beta");
    await step(setup, () => setup.mockMouse.click(pos.x, pos.y));
    expect(activated).toEqual([2]);
  });

  test("code blocks with tabs handle highlights, mouse selection, and keyboard caret accurately", async () => {
    const body = "```ts\nconst a = 1;\n\tlet b = 2;\n```";
    const threads = [threadOn(5, body, "let b")];
    const commented: (readonly PageThreadAnchor[])[] = [];
    const { setup, press } = await mountReader({
      body,
      threads,
      onComment: (anchors) => commented.push(anchors),
    });

    // Highlight lands on "let b" after the 4-space expanded tab.
    for (const cell of coloursOf(setup, "let")) {
      expect(cell.bg).toBe(DARK.colours.commentHighlight);
    }
    expect(coloursOf(setup, "const")[0]?.bg).toBe(DARK.colours.surface);

    // Mouse selection on "let b" produces exact anchor quote "let b".
    const pos = cellOf(setup, "let");
    await step(setup, () => setup.mockMouse.drag(pos.x, pos.y, pos.x + 4, pos.y));
    await press("c");
    expect(commented[0]?.[0]?.quote).toBe("let b");

    // Keyboard caret: move to column 4 ('t' of "const") and press down -> lands on 'l' of "\tlet b = 2;".
    await press("v");
    await press("ARROW_RIGHT"); // o (1)
    await press("ARROW_RIGHT"); // n (2)
    await press("ARROW_RIGHT"); // s (3)
    await press("ARROW_RIGHT"); // t (4)
    await press("ARROW_DOWN"); // col 4 on "\tlet b = 2;" -> 'l'
    await press("c");
    expect(commented[1]?.[0]?.quote).toBe("let");
  });

  test("mouse drag across a closed expander excludes hidden segments from anchors", async () => {
    const body = [
      "Before expander.",
      "",
      "::: details Collapsed",
      "Hidden inside expander.",
      ":::",
      "",
      "After expander.",
    ].join("\n");
    const commented: (readonly PageThreadAnchor[])[] = [];
    const { setup, press } = await mountReader({
      body,
      onComment: (anchors) => commented.push(anchors),
    });

    const start = cellOf(setup, "Before");
    const end = cellOf(setup, "After");
    await step(setup, () => setup.mockMouse.drag(start.x, start.y, end.x + 4, end.y));
    await press("c");

    expect(commented).toHaveLength(1);
    const quotes = commented[0]?.map((a) => a.quote) ?? [];
    expect(quotes).toEqual(["Before expander.", "After"]);
    expect(quotes.join(" ")).not.toContain("Hidden");
  });

  test("1 MB reader stays within scroll and caret budgets with onComment and threads", async () => {
    const body = benchPage(1 << 20);
    const threads = [threadOn(1, body, "proof of concept")];
    const startMount = performance.now();
    const { setup, press } = await mountReader(
      { body, threads, activeThreadId: 1, onComment: () => {} },
      { width: 120, height: 40 },
    );
    const showMs = performance.now() - startMount;

    const scrolls: number[] = [];
    for (let i = 0; i < 30; i++) {
      const t0 = performance.now();
      await press("ARROW_DOWN");
      scrolls.push(performance.now() - t0);
    }

    await press("v");
    const carets: number[] = [];
    for (let i = 0; i < 30; i++) {
      const t0 = performance.now();
      await press(i % 2 === 0 ? "ARROW_RIGHT" : "ARROW_DOWN");
      carets.push(performance.now() - t0);
    }

    expect(showMs).toBeLessThan(1000);
    expect(median(scrolls)).toBeLessThan(16);
    expect(median(carets)).toBeLessThan(16);
    expect(setup.captureCharFrame().length).toBeGreaterThan(0);
  }, 30_000);
});
