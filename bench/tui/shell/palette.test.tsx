import { expect, test } from "bun:test";
import { APP_COMMANDS } from "../../../src/tui/commands/app-commands.ts";
import type { CommandSpec } from "../../../src/tui/commands/registry.ts";
import { commandListOf } from "../../../src/tui/shell/command-lists.ts";
import { mountApp } from "../../../tests/tui/commands/harness.tsx";
import { mountPerTest, step } from "../../../tests/tui/render.ts";
import { boxRows } from "../../../tests/tui/shell/command-lists.tsx";
import { closeHandles, loadedApp } from "../../../tests/tui/state/helpers.ts";
import { expectWithinBudgets, timedFrame } from "../../budget.ts";

const mount = mountPerTest();

const RUNS = 100;
const LISTED = 500;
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
  ...Array.from({ length: LISTED }, (_, index) => ({
    id: `sample.command-${index}`,
    title: `${WORDS[index % WORDS.length]} ${WORDS[(index * 7) % WORDS.length]} ${index}`,
    layer: "global" as const,
    keys: [],
    run: () => {},
  })),
];

test(`a filter keystroke over ${LISTED} listed commands draws its frame within budget`, async () => {
  const { setup, app } = await mountApp(mount, {
    commands: MANY,
    renderer: { width: 100, height: 40 },
  });
  await step(setup, () => app.actions.showPage("tickets"));
  await step(setup, () => setup.mockInput.pressKey("k", { ctrl: true }));
  await step(setup);
  const palette = app.getState().screens.at(-1);
  const listed = palette === undefined ? undefined : commandListOf(app, palette.id);
  expect(listed?.length).toBeGreaterThanOrEqual(LISTED);
  await step(setup, () => setup.mockInput.pressKey("t"));

  // Every run ranks a query that is not empty: "t" and "ti" in turn.
  const strokes: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    strokes.push(
      await timedFrame(setup, () => {
        if (run % 2 === 0) setup.mockInput.pressKey("i");
        else setup.mockInput.pressBackspace();
      }),
    );
    expect(boxRows(setup.captureCharFrame(), "Commands")[0]).toBe(run % 2 === 0 ? "┃ti" : "┃t");
  }

  expectWithinBudgets([
    { what: `filter keystroke over ${LISTED} commands`, times: strokes, budgetMs: KEY_TO_FRAME_MS },
  ]);
});

const TICKETS = 4000;

test(`a filter keystroke over ${TICKETS} tickets draws its frame within budget`, async () => {
  const loaded = await loadedApp(TICKETS);
  try {
    const { setup, app } = await mountApp(mount, {
      app: loaded.app,
      renderer: { width: 100, height: 40 },
    });
    await step(setup, () => app.actions.showPage("tickets"));
    await step(setup, () => setup.mockInput.pressKey("k", { ctrl: true }));
    await step(setup);
    await step(setup, () => setup.mockInput.pressKey("t"));

    const strokes: number[] = [];
    for (let run = 0; run < RUNS; run++) {
      strokes.push(
        await timedFrame(setup, () => {
          if (run % 2 === 0) setup.mockInput.pressKey("i");
          else setup.mockInput.pressBackspace();
        }),
      );
      expect(boxRows(setup.captureCharFrame(), "Commands")[0]).toBe(run % 2 === 0 ? "┃ti" : "┃t");
    }

    expectWithinBudgets([
      {
        what: `filter keystroke over ${TICKETS} tickets`,
        times: strokes,
        budgetMs: KEY_TO_FRAME_MS,
      },
    ]);
  } finally {
    await closeHandles();
  }
});
