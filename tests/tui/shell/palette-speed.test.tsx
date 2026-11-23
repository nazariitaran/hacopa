import { expect, test } from "bun:test";
import { act } from "react";
import { APP_COMMANDS } from "../../../src/tui/commands/app-commands.ts";
import type { CommandSpec } from "../../../src/tui/commands/registry.ts";
import { mountApp } from "../commands/harness.tsx";
import { median } from "../pty.ts";
import { mountPerTest, step } from "../render.ts";
import { boxRows } from "./command-lists.tsx";

const mount = mountPerTest();

const RUNS = 100;
const KEY_TO_FRAME_MS = 16;
const WORDS = [
  "open",
  "close",
  "ticket",
  "status",
  "board",
  "move",
  "tag",
  "theme",
  "page",
  "edit",
];

const MANY: readonly CommandSpec[] = [
  ...APP_COMMANDS,
  ...Array.from({ length: 500 - APP_COMMANDS.length }, (_, index) => ({
    id: `sample.command-${index}`,
    title: `${WORDS[index % WORDS.length]} ${WORDS[(index * 7) % WORDS.length]} ${index}`,
    layer: "global" as const,
    keys: [],
    run: () => {},
  })),
];

test("a filter keystroke over 500 commands draws its frame within budget", async () => {
  expect(MANY).toHaveLength(500);
  const { setup, app } = await mountApp(mount, {
    commands: MANY,
    renderer: { width: 100, height: 40 },
  });
  await step(setup, () => app.actions.showPage("tickets"));
  await step(setup, () => setup.mockInput.pressKey("k", { ctrl: true }));
  await step(setup);
  expect(boxRows(setup.captureCharFrame(), "Commands")[0]).toBe("Type a command");

  const strokes: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const started = performance.now();
    await act(async () => {
      if (run % 2 === 0) setup.mockInput.pressKey("t");
      else setup.mockInput.pressBackspace();
    });
    await setup.renderOnce();
    strokes.push(performance.now() - started);
  }
  expect(boxRows(setup.captureCharFrame(), "Commands")[0]).toBe("Type a command");

  const report = `median ${median(strokes).toFixed(2)} ms, min ${Math.min(...strokes).toFixed(2)} ms, max ${Math.max(...strokes).toFixed(2)} ms`;
  console.log(`filter keystroke over ${RUNS} runs: ${report}`);
  expect(median(strokes)).toBeLessThan(KEY_TO_FRAME_MS);
});
