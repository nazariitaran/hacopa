import { afterEach, expect, test } from "bun:test";
import { act } from "react";
import { type Direction, neighbourOf } from "../../../src/core/plan/geometry.ts";
import { createPlan } from "../../../src/service/plans.ts";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import { openDatabaseFile, writeTransaction } from "../../../src/store/sqlite/database.ts";
import { shownPlan } from "../../../src/tui/plans/plan-commands.ts";
import { APP_SCREENS, type ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { densityOf, geometryOf, shownCard } from "../../../src/tui/state/plan-view.ts";
import { generatedPlan } from "../../fixtures/plans.ts";
import { median } from "../pty.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, loadedApp } from "../state/helpers.ts";
import { mountTickets } from "../tickets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const RUNS = 100;
const TICKETS = 4000;
const PLANNED = 1000;
const FIRST_FRAME_MS = 100;
const MOVE_MS = 16;
const DIRECTIONS: readonly Direction[] = ["right", "down", "left", "up"];

// A Tickets page that draws nothing, so the plan's screen is all a frame draws beside the shell.
const SCREENS: ScreenSet = {
  ...APP_SCREENS,
  tickets: { ...APP_SCREENS.tickets, Component: () => null },
};

function report(what: string, values: number[]): void {
  const parts = `median ${median(values).toFixed(2)} ms, min ${Math.min(...values).toFixed(2)} ms, max ${Math.max(...values).toFixed(2)} ms`;
  console.log(`${what} over ${RUNS} runs: ${parts}`);
}

async function timed(setup: Parameters<typeof step>[0], change: () => void): Promise<number> {
  const started = performance.now();
  await act(async () => change());
  await setup.renderOnce();
  return performance.now() - started;
}

test("a 1,000-ticket plan over 4,000 tickets draws its first frame, and moves to a card it traces afresh, within budget", async () => {
  const loaded = await loadedApp(TICKETS, async (handle, env) => {
    // The first 1,000 tickets take the generated plan's 3,000 dependencies.
    const db = await openDatabaseFile(projectDatabasePath(handle.id, env));
    try {
      writeTransaction(db, () => {
        const depend = db.query(
          "INSERT INTO ticket_dependency (ticket_id, depends_on_id) VALUES (?, ?)",
        );
        for (const ticket of generatedPlan()) {
          for (const dep of ticket.dependsOn) depend.run(ticket.id, dep);
        }
      });
    } finally {
      db.close();
    }
    const ids = Array.from({ length: PLANNED }, (_, i) => i + 1);
    await createPlan(handle, { name: "Big", lanes: "assignee", include: { tickets: ids } });
  });
  const { app } = loaded;
  const plan = app.getState().project?.plans[0];
  expect(plan?.tickets).toBe(PLANNED);
  const { setup } = await mountTickets(mount, loaded, { width: 120, height: 40, screens: SCREENS });

  const firstFrames: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    // A refresh reads the tickets again, so each run lays the plan out afresh.
    await act(async () => {
      await app.actions.refresh();
    });
    firstFrames.push(await timed(setup, () => app.actions.pushPlan(plan?.id ?? -1)));
    expect(shownPlan(app)?.graph.layout.nodes.length).toBeGreaterThanOrEqual(PLANNED);
    expect(setup.captureCharFrame()).toContain("Big");
    await step(setup, () => app.actions.popScreen());
  }

  await step(setup, () => app.actions.pushPlan(plan?.id ?? -1));
  await step(setup);
  // Select the first card before timing traced moves across neighbours.
  await step(setup, () => setup.mockInput.pressArrow("right"));
  // Each move lands on a card not traced before, so no trace comes from the cache.
  const traced = new Set<number>();
  const moves: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const shown = shownPlan(app);
    if (shown === undefined) throw new Error("the plan's screen is not on top");
    const from = shownCard(shown.graph, shown.view) ?? -1;
    traced.add(from);
    const geometry = geometryOf(shown.graph, densityOf(shown.graph, shown.view));
    const direction = DIRECTIONS.find((each) => {
      const to = neighbourOf(geometry, from, each);
      return to !== null && !traced.has(to);
    });
    if (direction === undefined) throw new Error(`every card next to ${from} is traced already`);
    moves.push(await timed(setup, () => setup.mockInput.pressArrow(direction)));
    const to = shownPlan(app)?.view.selected ?? -1;
    expect(traced.has(to)).toBe(false);
    traced.add(to);
  }

  report("Plan view first frame", firstFrames);
  report("Plan view move with its trace", moves);
  expect(median(firstFrames)).toBeLessThan(FIRST_FRAME_MS);
  expect(median(moves)).toBeLessThan(MOVE_MS);
}, 120_000);
