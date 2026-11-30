import { describe, expect, test } from "bun:test";
import { DARK } from "../../../../src/core/themes/dark.ts";
import { mountPerTest, step } from "../../render.ts";
import { cellOf, coloursOf, inKit } from "../helpers.tsx";
import {
  mountReader,
  READER_SIZE,
  ThreadedReader,
  threadOn,
  threadStore,
} from "./reader-helpers.tsx";

const mount = mountPerTest();

const { commentHighlight, commentActive, background } = DARK.colours;

/** The background of every cell of `text`. */
function backgrounds(setup: Parameters<typeof coloursOf>[0], text: string): string[] {
  return [...new Set(coloursOf(setup, text).map((cell) => cell.bg))];
}

describe("thread highlights", () => {
  test("an open thread's quote is highlighted, the active one's in its own colour; resolved and detached ones are not", async () => {
    const body = "Alpha beta gamma delta epsilon.";
    const threads = [
      threadOn(1, body, "Alpha"),
      threadOn(2, body, "beta"),
      threadOn(3, body, "gamma", { resolved: true }),
      threadOn(4, body, "delta", { detached: true }),
    ];
    const { setup } = await mountReader(mount, { body, threads, activeThreadId: 2 });
    expect(["Alpha", "beta", "gamma", "delta"].map((word) => backgrounds(setup, word))).toEqual([
      [commentHighlight],
      [commentActive],
      [background],
      [background],
    ]);
  });

  test("a highlight follows its quote across wrapped lines, after a scroll", async () => {
    const filler = Array.from({ length: 12 }, (_, n) => `- filler ${n + 1}`).join("\n");
    const body = `${filler}\n\nBefore one two three four five six seven eight nine after.`;
    const threads = [threadOn(1, body, "four five six seven")];
    const { setup, press } = await mountReader(mount, { body, threads }, { width: 30, height: 10 });
    await press("END");
    for (const word of ["four", "five", "six", "seven"]) {
      expect(backgrounds(setup, word)).toEqual([commentHighlight]);
    }
    expect(backgrounds(setup, "Before")).toEqual([background]);
  });

  test("a highlight covers exactly its wide characters, across a wrap", async () => {
    const body = "日本語のテスト文字列をハイライトします";
    const threads = [threadOn(1, body, "テスト文字")];
    const { setup } = await mountReader(mount, { body, threads }, { width: 16, height: 10 });
    for (const char of ["テ", "ス", "ト", "文", "字"]) {
      expect(coloursOf(setup, char)[0]?.bg).toBe(commentHighlight);
    }
    expect(coloursOf(setup, "日")[0]?.bg).toBe(background);
    expect(coloursOf(setup, "列")[0]?.bg).toBe(background);
  });

  test("a highlight over code keeps the code's colours", async () => {
    const body = "```ts\nconst x = 42;\n```";
    const store = threadStore({
      threads: [threadOn(1, body, "const x = 42")],
      activeThreadId: null,
    });
    const setup = await mount(inKit(<ThreadedReader body={body} store={store} />), READER_SIZE);
    await step(setup);
    const look = () =>
      ["const", "42"].map((text) => [
        ...new Set(coloursOf(setup, text).map(({ fg, bg }) => `${fg} ${bg}`)),
      ]);
    expect(look()).toEqual([
      [`${DARK.colours.syntaxKeyword} ${commentHighlight}`],
      [`${DARK.colours.syntaxNumber} ${commentHighlight}`],
    ]);
    await step(setup, () => store.set({ activeThreadId: 1 }));
    expect(look()).toEqual([
      [`${DARK.colours.syntaxKeyword} ${commentActive}`],
      [`${DARK.colours.syntaxNumber} ${commentActive}`],
    ]);
  });

  test("where two threads overlap the active one shows, and a click there activates it", async () => {
    const body = "Alpha beta gamma delta.";
    const threads = [threadOn(1, body, "Alpha beta gamma"), threadOn(2, body, "beta gamma delta")];
    const activated: number[] = [];
    const { setup } = await mountReader(mount, {
      body,
      threads,
      activeThreadId: 2,
      onActivateThread: (id) => activated.push(id),
    });
    expect(["Alpha", "beta", "delta"].map((word) => backgrounds(setup, word))).toEqual([
      [commentHighlight],
      [commentActive],
      [commentActive],
    ]);
    const at = cellOf(setup, "beta");
    await step(setup, () => setup.mockMouse.click(at.x, at.y));
    expect(activated).toEqual([2]);
  });
});

test("a click on a highlight activates its thread; a drag over it selects text instead", async () => {
  const filler = Array.from({ length: 12 }, (_, n) => `- item ${n + 1}`).join("\n");
  const body = `${filler}\n\nAlpha beta gamma delta epsilon zeta eta theta.`;
  const activated: number[] = [];
  const { setup, press } = await mountReader(
    mount,
    {
      body,
      threads: [threadOn(7, body, "delta epsilon zeta eta")],
      onActivateThread: (id) => activated.push(id),
    },
    { width: 30, height: 10 },
  );
  await press("END");
  const zeta = cellOf(setup, "zeta");
  await step(setup, () => setup.mockMouse.click(zeta.x, zeta.y));
  expect(activated).toEqual([7]);

  await step(setup, () => setup.mockMouse.drag(zeta.x, zeta.y, zeta.x + 3, zeta.y));
  expect(activated).toEqual([7]);
  expect(setup.renderer.getSelection()?.getSelectedText()).toBe("zeta");

  const plain = cellOf(setup, "Alpha");
  await step(setup, () => setup.mockMouse.click(plain.x, plain.y));
  expect(activated).toEqual([7]);
});

describe("revealing a thread", () => {
  async function threaded(body: string, store: ReturnType<typeof threadStore>) {
    const setup = await mount(inKit(<ThreadedReader body={body} store={store} />), READER_SIZE);
    await step(setup);
    return setup;
  }

  test("opens the closed expander that holds it and scrolls it into view", async () => {
    const filler = Array.from({ length: 12 }, (_, n) => `- line ${n + 1}`).join("\n");
    const body = `${filler}\n\n::: details Hidden section\nSecret quoted text inside.\n:::`;
    const store = threadStore({
      threads: [threadOn(11, body, "Secret quoted")],
      revealThreadId: null,
    });
    const setup = await threaded(body, store);
    expect(setup.captureCharFrame()).not.toContain("Secret quoted");

    await step(setup, () => store.set({ revealThreadId: 11 }));
    await step(setup);
    expect(backgrounds(setup, "Secret")).toEqual([commentHighlight]);
  });

  test("switches to the tab that holds it, inside a closed expander too", async () => {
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
    const store = threadStore({
      threads: [threadOn(22, body, "Nested target")],
      revealThreadId: null,
    });
    const setup = await threaded(body, store);
    expect(setup.captureCharFrame()).not.toContain("Nested target");

    await step(setup, () => store.set({ revealThreadId: { id: 22, seq: 1 } }));
    await step(setup);
    expect(backgrounds(setup, "Nested")).toEqual([commentHighlight]);
  });

  test("in the first tab switches back to it from another", async () => {
    const body = [
      "::: tabs",
      "::: tab First",
      "First tab target.",
      ":::",
      "::: tab Second",
      "Second tab body.",
      ":::",
      ":::",
    ].join("\n");
    const store = threadStore({
      threads: [threadOn(5, body, "First tab target")],
      revealThreadId: null,
    });
    const setup = await threaded(body, store);
    const second = cellOf(setup, "Second");
    await step(setup, () => setup.mockMouse.click(second.x, second.y));
    expect(setup.captureCharFrame()).not.toContain("First tab target");

    await step(setup, () => store.set({ revealThreadId: { id: 5, seq: 1 } }));
    await step(setup);
    expect(setup.captureCharFrame()).toContain("First tab target");
    expect(setup.captureCharFrame()).not.toContain("Second tab body.");
  });

  test("again, with a new seq, scrolls back to it", async () => {
    const body = [
      "Top target line.",
      "",
      ...Array.from({ length: 20 }, (_, n) => `- filler ${n + 1}`),
    ].join("\n");
    const store = threadStore({
      threads: [threadOn(3, body, "Top target")],
      revealThreadId: { id: 3, seq: 1 },
    });
    const setup = await threaded(body, store);
    await step(setup, () => setup.mockInput.pressKey("END"));
    expect(setup.captureCharFrame()).not.toContain("Top target");

    await step(setup, () => store.set({ revealThreadId: { id: 3, seq: 2 } }));
    await step(setup);
    expect(setup.captureCharFrame()).toContain("Top target");
  });

  test("before the threads arrive waits for them, then reveals", async () => {
    const body = "Intro.\n\n::: details Hidden\nDelayed secret text.\n:::";
    const store = threadStore({ threads: [], revealThreadId: 99 });
    const setup = await threaded(body, store);
    expect(setup.captureCharFrame()).not.toContain("Delayed secret");

    await step(setup, () => store.set({ threads: [threadOn(99, body, "Delayed secret")] }));
    await step(setup);
    expect(backgrounds(setup, "Delayed")).toEqual([commentHighlight]);
  });
});
