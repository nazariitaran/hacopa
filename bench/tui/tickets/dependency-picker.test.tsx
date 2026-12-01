import { afterAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { createLogger } from "../../../src/log/logger.ts";
import { openProject } from "../../../src/service/projects.ts";
import { setUserSetting } from "../../../src/service/user-settings.ts";
import { createAppStore } from "../../../src/tui/state/app-state.ts";
import { blockedTickets, dependencyGraph } from "../../../src/tui/state/dependency-picker.ts";
import { buildTicketFixture } from "../../../tests/fixtures/tickets.ts";
import { mountPerTest, step } from "../../../tests/tui/render.ts";
import type { LoadedApp } from "../../../tests/tui/state/helpers.ts";
import { mountTickets, until } from "../../../tests/tui/tickets/helpers.tsx";
import { lineWith } from "../../../tests/tui/widgets/helpers.tsx";
import { freshHome } from "../../../tests/workspace.ts";
import { expectWithinBudgets, timedFrame } from "../../budget.ts";

const mount = mountPerTest();

const RUNS = 100;
const FILTER_KEY_MS = 30;
/** The tabs from the title to the Depends on field. */
const TABS_TO_DEPENDS_ON = 6;

const handles: { close(): Promise<void> }[] = [];
afterAll(async () => {
  for (const handle of handles.splice(0)) await handle.close();
});

async function fixtureWithDependencies(): Promise<LoadedApp> {
  const home = freshHome();
  const fixture = await buildTicketFixture({ home, name: "demo", dependencies: 2000 });
  setUserSetting(fixture.env, "icons", "unicode");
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
    strokes.push(
      await timedFrame(setup, () => {
        if (run % 2 === 0) setup.mockInput.pressKey("2");
        else setup.mockInput.pressBackspace();
      }),
    );
  }
  const frame = await step(setup, () => setup.mockInput.pressKey("2"));
  expect(lineWith(frame, "› ")).toMatch(/› [▣□] #12 /);

  expectWithinBudgets([
    { what: "picker filter keystroke", times: strokes, budgetMs: FILTER_KEY_MS },
  ]);
});
