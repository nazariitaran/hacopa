import { describe, expect, test } from "bun:test";
import { ManualClock } from "@opentui/core/testing";
import type { PageThreadAnchor } from "../../../../src/core/entities/comment.ts";
import { DARK } from "../../../../src/core/themes/dark.ts";
import { HACOPA } from "../../../../src/core/themes/hacopa.ts";
import { APP_COMMANDS } from "../../../../src/tui/commands/app-commands.ts";
import { useCommandLayer } from "../../../../src/tui/commands/layers.tsx";
import { Reader, type ReaderProps } from "../../../../src/tui/widgets/markdown/reader.tsx";
import { MOVE_ONTO_WORD_NOTICE } from "../../../../src/tui/widgets/markdown/reader-model.ts";
import { mountApp } from "../../commands/harness.tsx";
import { mountPerTest, step } from "../../render.ts";
import { cellOf, coloursOf } from "../helpers.tsx";
import { mountReader as mountWith, READER_SIZE, shownRows, threadOn } from "./reader-helpers.tsx";

const mount = mountPerTest();

const SIZE = READER_SIZE;
const VIEWPORT = SIZE.height - 2;

type Props = Partial<ReaderProps> & { readonly body: ReaderProps["body"] };

const mountReader = (props: Props, extra?: { width?: number; height?: number }) =>
  mountWith(mount, props, extra);

function ReaderWithStack() {
  useCommandLayer("stack");
  return <Reader title="A page" body="Alpha beta" focused onComment={() => {}} />;
}

describe("select mode", () => {
  test("v puts the caret on the first text on screen; c comments on the word under it and leaves", async () => {
    const body = Array.from({ length: 16 }, (_, n) => `Paragraph ${n + 1} word.`).join("\n\n");
    const commented: (readonly PageThreadAnchor[])[] = [];
    const { setup, press } = await mountReader({
      body,
      onComment: (anchors) => commented.push(anchors),
    });

    // Scroll down so Paragraph 1 is off-screen.
    await press("ARROW_DOWN");
    await press("ARROW_DOWN");
    const firstVisible = shownRows(setup.captureCharFrame(), VIEWPORT)[0] ?? "";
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

  test("a change to the screen's height keeps the selection, its diagram cut again", async () => {
    const boxes = Array.from({ length: 15 }, (_, i) => `  n${i} --> n${i + 1}`).join("\n");
    const body = `Alpha beta gamma.\n\n\`\`\`mermaid\nflowchart TD\n${boxes}\n\`\`\``;
    const { setup, press } = await mountReader(
      { body, onComment: () => {} },
      { width: 40, height: 30 },
    );
    await press("v");
    await press("ARROW_RIGHT", { shift: true });
    await press("ARROW_RIGHT", { shift: true });
    const selected = () => ["A", "l", "p"].map((char) => coloursOf(setup, char, "Alpha")[0]?.bg);
    const before = selected();
    expect(before).toEqual([DARK.colours.selection, DARK.colours.selection, DARK.colours.caret]);
    const rowsOf = (frame: string) => frame.split("\n").filter((line) => line.startsWith("│ │"));
    const shortRows = rowsOf(setup.captureCharFrame()).length;
    const taller = await step(setup, () => setup.resize(40, 35));
    expect(rowsOf(taller).length).toBeGreaterThan(shortRows);
    expect(selected()).toEqual(before);
  });

  test("shift and the arrows extend the selection; the caret draws over it, and it over a thread's highlight", async () => {
    const body = "Alpha beta gamma.\n\nSecond line.";
    const threads = [threadOn(1, body, "Alpha beta gamma.")];
    const commented: (readonly PageThreadAnchor[])[] = [];
    const { setup, press } = await mountReader({
      body,
      threads,
      activeThreadId: 1,
      onComment: (anchors) => commented.push(anchors),
    });

    await press("v");
    // Caret on 'A' overrides commentActive; 'l' keeps commentActive.
    expect(coloursOf(setup, "A", "Alpha")[0]).toMatchObject({
      fg: DARK.colours.background,
      bg: DARK.colours.caret,
    });
    expect(coloursOf(setup, "l", "Alpha")[0]?.bg).toBe(DARK.colours.commentActive);

    // Shift+Right extends selection across "Alp" -> 'A','l' on selection, 'p' on caret, 'h' on commentActive.
    await press("ARROW_RIGHT", { shift: true });
    await press("ARROW_RIGHT", { shift: true });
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

    // Down into the second paragraph: one anchor in each.
    await press("ARROW_DOWN", { shift: true });
    await press("c");
    expect(commented).toHaveLength(1);
    expect(commented[0]?.map((a) => a.quote)).toEqual(["Alpha beta gamma.", "Sec"]);
  });

  test("the caret moved past the bottom of the screen scrolls the page to keep it in view", async () => {
    const body = Array.from({ length: 15 }, (_, n) => `Line ${n + 1}`).join("\n\n");
    const { setup, press } = await mountReader({
      body,
      onComment: () => {},
    });

    await press("v");
    for (let i = 0; i < VIEWPORT + 2; i++) await press("ARROW_DOWN");
    const rows = shownRows(setup.captureCharFrame(), VIEWPORT);
    expect(rows[0]).not.toBe("Line 1");
    expect(rows.some((r) => r.includes("Line 12"))).toBe(true);
  });

  test("c with the caret on a space gives a notice and stays in select mode", async () => {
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
    // Still in select mode: right onto 't', then c comments on "two".
    await press("ARROW_RIGHT");
    await press("c");
    expect(commented).toHaveLength(1);
    expect(commented[0]?.[0]?.quote).toBe("two");
  });

  test("escape leaves select mode before it reaches the screen below", async () => {
    const clock = new ManualClock();
    const popped: string[] = [];
    const { setup } = await mountApp(mount, {
      renderer: { ...SIZE, backgroundColor: HACOPA.colours.background, clock },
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
    expect(coloursOf(setup, "A", "Alpha")[0]?.bg).toBe(HACOPA.colours.caret);

    // First escape exits select mode and does NOT pop the screen.
    await step(setup, () => setup.mockInput.pressEscape());
    await step(setup, () => clock.advance(20));
    expect(coloursOf(setup, "A", "Alpha")[0]?.bg).toBe(HACOPA.colours.background);
    expect(popped).toEqual([]);

    // Second escape (now outside select mode) reaches the stack layer.
    await step(setup, () => setup.mockInput.pressEscape());
    await step(setup, () => clock.advance(20));
    expect(popped).toEqual(["pop"]);
  });

  test("a read-only reader with no onComment has no select mode", async () => {
    const { setup, press } = await mountReader({ body: "Alpha beta", readOnly: true });
    await press("v");
    expect(coloursOf(setup, "A", "Alpha")[0]?.bg).toBe(DARK.colours.background);
  });

  test("a click leaves select mode", async () => {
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

  test("shift with up and left extends back, over wide characters and wrapped lines", async () => {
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

  test("the caret steps over a hard break and the spaces at a wrap, never onto a cell with nothing drawn", async () => {
    const body = "abc  \ndef\n\none    two";
    const commented: (readonly PageThreadAnchor[])[] = [];
    const { press } = await mountReader(
      { body, onComment: (anchors) => commented.push(anchors) },
      { width: 10, height: 10 },
    );

    await press("v");
    // Right from 'c' goes straight to 'd': the hard break is no cell.
    await press("ARROW_RIGHT");
    await press("ARROW_RIGHT");
    await press("ARROW_RIGHT");
    await press("c");
    expect(commented[0]?.[0]?.quote).toBe("def");

    // Down from 'a' lands on 'd', across the hard break.
    await press("v");
    await press("ARROW_DOWN");
    await press("c");
    expect(commented[1]?.[0]?.quote).toBe("def");

    // "one    two" wraps at 10 columns: from 'e', two steps right land in "two".
    await press("v");
    await press("ARROW_DOWN"); // def
    await press("ARROW_DOWN"); // one
    await press("ARROW_RIGHT"); // n
    await press("ARROW_RIGHT"); // e
    await press("ARROW_RIGHT");
    await press("ARROW_RIGHT");
    await press("c");
    expect(commented[2]?.[0]?.quote).toBe("two");
  });
});

describe("a code block with a tab", () => {
  test("the highlight, a mouse selection and the caret all land on the text after the tab", async () => {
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
});
