import { afterAll, expect, test } from "bun:test";
import type { TestRendererSetup } from "@opentui/core/testing";
import { testRender } from "@opentui/react/test-utils";
import { act } from "react";
import { benchPage } from "../../../tests/fixtures/markdown/bench-page.ts";
import { HOSTILE } from "../../../tests/fixtures/markdown/hostile.ts";
import { mountPerTest } from "../../../tests/tui/render.ts";
import {
  hostileReader,
  LAYOUT_HAZARDS,
  mountReader,
  threadOn,
} from "../../../tests/tui/widgets/markdown/reader-helpers.tsx";
import { expectWithinBudgets, timedFrame } from "../../budget.ts";

const mount = mountPerTest();

const FIRST_FRAME_MS = 1000;
const MOUNT_1_MB_MS = 1000;
const KEY_MS = 16;
const RUNS = 30;

let shared: TestRendererSetup | undefined;
afterAll(async () => {
  const setup = shared;
  if (setup === undefined) return;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await act(async () => {
    await setup.dispose();
  });
});

test("each hostile page that stresses the layout draws its first frame within budget", async () => {
  const hostile = hostileReader();
  shared = await testRender(hostile.node, {
    width: 80,
    height: 24,
    exitOnCtrlC: false,
    autoFocus: false,
  });
  const setup = shared;
  const measured = [];
  for (const title of LAYOUT_HAZARDS) {
    const source = HOSTILE.find(([name]) => name === title)?.[1];
    if (source === undefined) throw new Error(`no hostile page "${title}"`);
    const ms = await timedFrame(setup, () => hostile.show(title, source));
    measured.push({ what: `first frame of "${title}"`, times: [ms], budgetMs: FIRST_FRAME_MS });
  }
  expectWithinBudgets(measured);
}, 60_000);

test("each very long line of code scrolls sideways within budget", async () => {
  // No line repeats after the cells its runs scroll, or the frame would not show that it moved.
  const lines = {
    "1 MB of ASCII": "let a = 1; ".repeat((1 << 20) / 11),
    "1 MB of tabs": "\t".repeat(1 << 20),
    "1 MB of CJK": "日本語テスト漢".repeat((1 << 20) / 21),
    "1 MB of spaces + x": `${" ".repeat(1 << 20)}x`,
    "1 MB of no width": `x${"\u200b".repeat((1 << 20) / 3)}${"let a = 1; ".repeat(40)}`,
    "highlighted code": "const ab = 'c'; ".repeat(6_000),
  };
  const measured = [];
  for (const [title, line] of Object.entries(lines)) {
    const body = `\`\`\`ts\n${line}\nend\n\`\`\`\n\n${benchPage(1 << 18)}`;
    const { setup } = await mountReader(mount, { body }, { width: 120, height: 40 });
    await timedFrame(setup, () => setup.mockInput.pressTab());
    const start = setup.captureCharFrame();
    // The page's problems are listed above it, so the block is not on the first rows.
    const bar = start.split("\n").findIndex((row) => row.includes("━"));
    const keys: number[] = [];
    for (let run = 0; run < RUNS; run++) {
      keys.push(await timedFrame(setup, () => setup.mockInput.pressArrow("right")));
    }
    const byKeys = setup.captureCharFrame();
    expect(byKeys).not.toBe(start);
    const wheel: number[] = [];
    for (let run = 0; run < RUNS; run++) {
      wheel.push(await timedFrame(setup, () => setup.mockMouse.scroll(20, bar, "right")));
    }
    // Of a line of blanks only the bar shows, and its thumb stays where it is for a while.
    if (line.trim().length > 1) expect(setup.captureCharFrame()).not.toBe(byKeys);
    measured.push(
      { what: `scroll sideways by key, ${title}`, times: keys, budgetMs: KEY_MS },
      { what: `scroll sideways by wheel, ${title}`, times: wheel, budgetMs: KEY_MS },
    );
  }
  expectWithinBudgets(measured);
}, 60_000);

test("the 1 MB reader with a thread mounts, scrolls and moves its caret within budget", async () => {
  const body = benchPage(1 << 20);
  const threads = [threadOn(1, body, "proof of concept")];
  const started = performance.now();
  const { setup } = await mountReader(
    mount,
    { body, threads, activeThreadId: 1, onComment: () => {} },
    { width: 120, height: 40 },
  );
  const mounted = performance.now() - started;
  const before = setup.captureCharFrame();

  const scrolls: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    scrolls.push(await timedFrame(setup, () => setup.mockInput.pressKey("ARROW_DOWN")));
  }
  expect(setup.captureCharFrame()).not.toBe(before);

  await timedFrame(setup, () => setup.mockInput.pressKey("v"));
  const carets: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const key = run % 2 === 0 ? "ARROW_RIGHT" : "ARROW_DOWN";
    carets.push(await timedFrame(setup, () => setup.mockInput.pressKey(key)));
  }

  await timedFrame(setup, () => setup.mockInput.pressKey("f", { ctrl: true }));
  const findType: number[] = [];
  for (const ch of "e") {
    findType.push(await timedFrame(setup, () => setup.mockInput.pressKey(ch)));
  }
  await timedFrame(setup, () => setup.mockInput.pressKey("BACKSPACE"));
  for (const ch of "proof") {
    findType.push(await timedFrame(setup, () => setup.mockInput.pressKey(ch)));
  }
  const findStep: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    findStep.push(await timedFrame(setup, () => setup.mockInput.pressKey("RETURN")));
  }

  expectWithinBudgets([
    { what: "mount", times: [mounted], budgetMs: MOUNT_1_MB_MS },
    { what: "scroll by a line", times: scrolls, budgetMs: KEY_MS },
    { what: "caret move", times: carets, budgetMs: KEY_MS },
    { what: "find query keystroke", times: findType, budgetMs: KEY_MS },
    { what: "find next match", times: findStep, budgetMs: KEY_MS },
  ]);
}, 60_000);
