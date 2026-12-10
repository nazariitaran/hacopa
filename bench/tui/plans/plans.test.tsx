import { afterEach, expect, test } from "bun:test";
import { act } from "react";
import { quoteFilterText } from "../../../src/core/plan/filter.ts";
import { listMilestones } from "../../../src/service/milestones.ts";
import { createPlan } from "../../../src/service/plans.ts";
import { APP_SCREENS, type ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { mountPerTest, step } from "../../../tests/tui/render.ts";
import { closeHandles, loadedApp } from "../../../tests/tui/state/helpers.ts";
import { mountTickets } from "../../../tests/tui/tickets/helpers.tsx";
import { expectWithinBudgets, timedFrame, walk } from "../../budget.ts";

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

test("with 50 plans over 4,000 tickets, the Plans page draws and moves its cursor within budget", async () => {
  const loaded = await loadedApp(
    TICKETS,
    async (handle) => {
      const milestones = (await listMilestones(handle)).map((milestone) =>
        quoteFilterText(milestone.name),
      );
      for (let n = 0; n < PLANS; n++) {
        const named = milestones.slice(n % MILESTONES, (n % MILESTONES) + 2).join(", ");
        await createPlan(handle, {
          name: `Plan ${n + 1}`,
          lanes: n % 2 === 0 ? "none" : "assignee",
          filter: `(milestone in (${named}) or id in (${n + 1}, ${n + 101})) and id != ${n + 201}`,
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
    // A refresh reads the project again, so no cache kept by array is warm.
    await act(async () => {
      await app.actions.refresh();
    });
    firstFrames.push(await timedFrame(setup, () => app.actions.showPage("plans")));
    expect(setup.captureCharFrame()).toContain(" Plan 1 ");
    await step(setup, () => app.actions.showPage("tickets"));
  }

  await step(setup, () => app.actions.showPage("plans"));
  await step(setup);
  const moves: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const { direction, row } = walk(run, PLANS - 1);
    moves.push(await timedFrame(setup, () => setup.mockInput.pressArrow(direction)));
    expect(app.getState().plansPage.index).toBe(row);
  }

  expectWithinBudgets([
    { what: "Plans page first frame", times: firstFrames, budgetMs: FIRST_FRAME_MS },
    { what: "Plans page cursor move", times: moves, budgetMs: CURSOR_MOVE_MS },
  ]);
});
