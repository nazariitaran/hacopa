import { afterEach, expect, test } from "bun:test";
import { diagramOf } from "../../../src/core/diagram/diagram.ts";
import { shownDiagram } from "../../../src/tui/diagrams/diagram-commands.ts";
import { APP_SCREENS, type ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { SAMPLE_NAMES, SAMPLES } from "../../../tests/fixtures/diagrams/samples.ts";
import { docsProject, mountDocs, pageNamed } from "../../../tests/tui/docs/helpers.tsx";
import { mountPerTest, step } from "../../../tests/tui/render.ts";
import { closeHandles } from "../../../tests/tui/state/helpers.ts";
import { expectWithinBudgets, timedFrame, walk } from "../../budget.ts";

const mount = mountPerTest();
afterEach(closeHandles);

const RUNS = 100;
const MOVE_MS = 6;
const PAN_MS = 6;

// A Docs page that draws nothing, so the diagram's screen is all a frame draws beside the shell.
const SCREENS: ScreenSet = { ...APP_SCREENS, docs: { ...APP_SCREENS.docs, Component: () => null } };

/** The sample whose scene takes the most cells. */
function largestSample(): string {
  const area = (source: string) => {
    const scene = diagramOf(source).scene;
    return scene === null ? 0 : scene.width * scene.height;
  };
  return SAMPLE_NAMES.map((name) => SAMPLES[name]).reduce((a, b) => (area(b) > area(a) ? b : a));
}

test("on the largest sample at 200 by 50, a focus move and a pan draw within budget", async () => {
  const source = largestSample();
  const loaded = await docsProject({
    pages: [{ name: "Diagram", body: ["```mermaid", source, "```"].join("\n") }],
    startOnDocs: true,
  });
  const { app } = loaded;
  const { setup, pressEscape } = await mountDocs(mount, loaded, {
    width: 200,
    height: 50,
    screens: SCREENS,
  });
  await step(setup, () => app.actions.pushDiagram(pageNamed(app, "Diagram").id, 0));
  await step(setup);
  const shown = () => {
    const found = shownDiagram(app);
    if (found === undefined) throw new Error("the diagram's screen is not on top");
    return found;
  };
  const scene = shown().scene;
  const focusable =
    scene.navigation === "messages"
      ? scene.edges.filter((edge) => edge.selectable).length
      : scene.boxes.filter((box) => box.selectable).length;

  // Focus the first, then walk down and back up, each move landing on another box or message.
  await step(setup, () => setup.mockInput.pressArrow("down"));
  const moves: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const before = shown().view.focus;
    const { direction } = walk(run, Math.min(focusable - 1, 8));
    moves.push(await timedFrame(setup, () => setup.mockInput.pressArrow(direction)));
    expect(shown().view.focus).not.toEqual(before);
  }

  await pressEscape();
  expect(shown().view.focus).toBeNull();
  const pans: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const before = shown().view.top;
    const direction = run % 2 === 0 ? "down" : "up";
    pans.push(
      await timedFrame(setup, () => setup.mockInput.pressArrow(direction, { shift: true })),
    );
    expect(shown().view.top).not.toBe(before);
  }

  expectWithinBudgets([
    { what: "Diagram view focus move", times: moves, budgetMs: MOVE_MS },
    { what: "Diagram view pan", times: pans, budgetMs: PAN_MS },
  ]);
}, 60_000);
