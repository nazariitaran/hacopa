import { afterEach, expect, test } from "bun:test";
import { act } from "react";
import { listMilestones } from "../../../src/service/milestones.ts";
import { createPlan } from "../../../src/service/plans.ts";
import { APP_SCREENS, type ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { median } from "../pty.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, loadedApp } from "../state/helpers.ts";
import { mountTickets } from "../tickets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const RUNS = 100;
const TICKETS = 4000;
const MILESTONES = 10;
const PLANS = 50;
const FIRST_FRAME_MS = 100;
const CURSOR_MOVE_MS = 16;

// A Tickets page that draws nothing, to switch away from the Plans page and back.
const SCREENS: ScreenSet = {
  ...APP_SCREENS,
  tickets: { ...APP_SCREENS.tickets, Component: () => null },
};

function report(what: string, values: number[]): void {
  const parts = `median ${median(values).toFixed(2)} ms, min ${Math.min(...values).toFixed(2)} ms, max ${Math.max(...values).toFixed(2)} ms`;
  console.log(`${what} over ${RUNS} runs: ${parts}`);
}

/** Times a change and the frame it draws. */
async function timed(setup: Parameters<typeof step>[0], change: () => void): Promise<number> {
  const started = performance.now();
  await act(async () => change());
  await setup.renderOnce();
  return performance.now() - started;
}

test("with 50 plans over 4,000 tickets, the Plans page draws and moves its cursor within budget", async () => {
  const loaded = await loadedApp(
    TICKETS,
    async (handle) => {
      const milestones = (await listMilestones(handle)).map((milestone) => milestone.name);
      for (let n = 0; n < PLANS; n++) {
        await createPlan(handle, {
          name: `Plan ${n + 1}`,
          lanes: n % 2 === 0 ? "none" : "assignee",
          include: {
            milestones: milestones.slice(n % MILESTONES, (n % MILESTONES) + 2),
            tickets: [n + 1, n + 101],
          },
          exclude: { tickets: [n + 201] },
        });
      }
    },
    { milestones: MILESTONES },
  );
  const { app } = loaded;
  expect(app.getState().project?.plans).toHaveLength(PLANS);
  const { setup } = await mountTickets(mount, loaded, { width: 120, height: 40, screens: SCREENS });

  const firstFrames: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    firstFrames.push(await timed(setup, () => app.actions.showPage("plans")));
    expect(setup.captureCharFrame()).toContain(" Progress ");
    await step(setup, () => app.actions.showPage("tickets"));
  }

  await step(setup, () => app.actions.showPage("plans"));
  await step(setup);
  const moves: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const direction = run % 2 === 0 ? "down" : "up";
    moves.push(await timed(setup, () => setup.mockInput.pressArrow(direction)));
    expect(app.getState().plansPage.index).toBe(run % 2 === 0 ? 1 : 0);
  }

  report("Plans page first frame", firstFrames);
  report("Plans page cursor move", moves);
  expect(median(firstFrames)).toBeLessThan(FIRST_FRAME_MS);
  expect(median(moves)).toBeLessThan(CURSOR_MOVE_MS);
});
