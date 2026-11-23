import { afterAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { createLogger } from "../../../src/log/logger.ts";
import { openProject } from "../../../src/service/projects.ts";
import { createAppStore } from "../../../src/tui/state/app-state.ts";
import { blockedTickets, dependencyGraph } from "../../../src/tui/state/dependency-picker.ts";
import { buildTicketFixture } from "../../fixtures/tickets.ts";
import { freshHome } from "../../workspace.ts";
import { median } from "../pty.ts";
import { mountPerTest, step } from "../render.ts";
import type { LoadedApp } from "../state/helpers.ts";
import { lineWith } from "../widgets/helpers.tsx";
import { mountTickets, until } from "./helpers.tsx";

const mount = mountPerTest();

const RUNS = 100;
const FILTER_KEY_MS = 30;
/** The tabs from the title to the Depends on field. */
const TABS_TO_DEPENDS_ON = 5;

const handles: { close(): Promise<void> }[] = [];
afterAll(async () => {
  for (const handle of handles.splice(0)) await handle.close();
});

async function fixtureWithDependencies(): Promise<LoadedApp> {
  const home = freshHome();
  const fixture = await buildTicketFixture({ home, name: "demo", dependencies: 2000 });
  const handle = await openProject(
    { id: fixture.id, name: fixture.name, folders: [] },
    fixture.env,
  );
  handles.push(handle);
  const log = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "tui" });
  const app = createAppStore({ log, env: fixture.env });
  if (!(await app.actions.load(handle))) throw new Error("the fixture project did not load");
  return { app, handle, fixture, log, logText: () => "" };
}

test("on the 4,000-ticket fixture with 2,000 dependencies a filter keystroke in the picker is within budget", async () => {
  const loaded = await fixtureWithDependencies();
  const { app } = loaded;
  const tickets = app.getState().project?.tickets ?? [];
  expect(tickets).toHaveLength(4000);
  // The ticket the most others depend on, so the picker has the most unavailable rows to draw.
  const graph = dependencyGraph(tickets);
  const editing = [1, 2, 3, 4, 5]
    .map((id) => ({ id, blocked: blockedTickets(graph, id).size }))
    .sort((a, b) => b.blocked - a.blocked)[0] ?? { id: 1, blocked: 0 };
  expect(editing.blocked).toBeGreaterThan(0);

  const mounted = await mountTickets(mount, loaded, { view: "table", width: 120, height: 40 });
  const { setup } = mounted;
  await step(setup, () => app.actions.selectTicket(editing.id));
  await mounted.press("e");
  for (let i = 0; i < TABS_TO_DEPENDS_ON; i++) {
    await step(setup, () => setup.mockInput.pressTab());
  }
  await mounted.enter();
  await until(
    setup,
    () =>
      app.getState().screens.at(-1)?.kind === "dialog" &&
      setup.renderer.currentFocusedEditor !== null,
  );
  await step(setup, () => setup.mockInput.pressKey("1"));

  // Every run filters on a query that is not empty: "12" and "1" in turn.
  const strokes: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const started = performance.now();
    await act(async () => {
      if (run % 2 === 0) setup.mockInput.pressKey("2");
      else setup.mockInput.pressBackspace();
    });
    await setup.renderOnce();
    strokes.push(performance.now() - started);
  }
  const frame = await step(setup, () => setup.mockInput.pressKey("2"));
  expect(lineWith(frame, "› ")).toMatch(/› [▣□] #12 /);

  console.log(
    `filter keystroke over ${RUNS} runs: median ${median(strokes).toFixed(2)} ms, min ${Math.min(...strokes).toFixed(2)} ms, max ${Math.max(...strokes).toFixed(2)} ms`,
  );
  expect(median(strokes)).toBeLessThan(FILTER_KEY_MS);
});
