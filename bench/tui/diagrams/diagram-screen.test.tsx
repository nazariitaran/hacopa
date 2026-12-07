import { afterEach, expect, test } from "bun:test";
import { diagramOf } from "../../../src/core/diagram/diagram.ts";
import { neighbourBox, type Scene } from "../../../src/core/diagram/scene.ts";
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

/** The longest walk down and back up, at most 8 each way, on which every arrow moves the focus. */
function walkSpan(scene: Scene): number {
  if (scene.navigation === "messages") {
    return Math.min(scene.edges.filter((edge) => edge.selectable).length - 1, 8);
  }
  for (let span = 8; span > 1; span--) {
    let focus = neighbourBox(scene, null, "down");
    let moves = true;
    for (let run = 0; run < 2 * span && moves; run++) {
      const next = neighbourBox(scene, focus, walk(run, span).direction);
      moves = next !== null && next !== focus;
      focus = next;
    }
    if (moves) return span;
  }
  return 1;
}

test("on the largest sample at full detail at 200 by 50, a focus move and a pan draw within budget", async () => {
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
  // At full detail, the largest scene, which would otherwise open at a level that fits the canvas.
  await step(setup, () => {
    const { screen, view } = shown();
    app.actions.setDiagramView(screen.id, { ...view, level: "full" });
  });
  const span = walkSpan(shown().scene);

  // Focus the first, then walk down and back up, each move landing on another box or message.
  await step(setup, () => setup.mockInput.pressArrow("down"));
  const moves: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const before = shown().view.focus;
    const { direction } = walk(run, span);
    moves.push(await timedFrame(setup, () => setup.mockInput.pressArrow(direction)));
    expect(shown().view.focus).not.toEqual(before);
  }

  await pressEscape();
  expect(shown().view.focus).toBeNull();
  const pans: number[] = [];
  // The focus walk may have left the view at the bottom.
  const [first, second] =
    shown().view.top > 0 ? (["up", "down"] as const) : (["down", "up"] as const);
  for (let run = 0; run < RUNS; run++) {
    const before = shown().view.top;
    const direction = run % 2 === 0 ? first : second;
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
