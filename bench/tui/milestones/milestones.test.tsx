import { afterEach, expect, test } from "bun:test";
import { act } from "react";
import { APP_SCREENS, type ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { mountPerTest, step } from "../../../tests/tui/render.ts";
import { closeHandles, loadedApp } from "../../../tests/tui/state/helpers.ts";
import { mountTickets } from "../../../tests/tui/tickets/helpers.tsx";
import { expectWithinBudgets, timedFrame, walk } from "../../budget.ts";

const mount = mountPerTest();
afterEach(closeHandles);

const RUNS = 100;
const TICKETS = 4000;
const MILESTONES = 50;
const FIRST_FRAME_MS = 100;
const CURSOR_MOVE_MS = 16;

// A Tickets page that draws nothing, to switch away from the Milestones page and back.
const SCREENS: ScreenSet = {
  ...APP_SCREENS,
  tickets: { ...APP_SCREENS.tickets, Component: () => null },
};

test("with 4,000 tickets in 50 milestones, the Milestones page and a milestone's screen draw and move their cursors within budget", async () => {
  const loaded = await loadedApp(TICKETS, undefined, { milestones: MILESTONES });
  const { app } = loaded;
  expect(app.getState().project?.milestones).toHaveLength(MILESTONES);
  const { setup } = await mountTickets(mount, loaded, { width: 120, height: 40, screens: SCREENS });

  const firstFrames: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    // A refresh reads the project again, so no cache kept by array is warm.
    await act(async () => {
      await app.actions.refresh();
    });
    firstFrames.push(await timedFrame(setup, () => app.actions.showPage("milestones")));
    expect(setup.captureCharFrame()).toContain(" Milestone 1 ");
    await step(setup, () => app.actions.showPage("tickets"));
  }

  await step(setup, () => app.actions.showPage("milestones"));
  await step(setup);
  const moves: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const { direction, row } = walk(run, MILESTONES - 1);
    moves.push(await timedFrame(setup, () => setup.mockInput.pressArrow(direction)));
    expect(app.getState().milestonesPage.index).toBe(row);
  }

  const second = app.getState().project?.milestones[1]?.id ?? -1;
  const screenFrames: number[] = [];
  let before = app.getState().project?.tickets;
  for (let run = 0; run < RUNS; run++) {
    // A refresh gives a new tickets array, so each run filters the 4,000 tickets afresh.
    await act(async () => {
      await app.actions.refresh();
    });
    const tickets = app.getState().project?.tickets;
    expect(tickets).not.toBe(before);
    before = tickets;
    screenFrames.push(await timedFrame(setup, () => app.actions.pushMilestone(second)));
    expect(setup.captureCharFrame()).toContain("┌─Tickets─");
    await step(setup, () => app.actions.popScreen());
  }

  await step(setup, () => app.actions.pushMilestone(second));
  await step(setup);
  const secondName = app.getState().project?.milestones[1]?.name;
  const inSecond = (app.getState().project?.tickets ?? []).filter(
    (ticket) => ticket.milestone === secondName,
  ).length;
  expect(inSecond).toBeGreaterThan(RUNS / 2);
  const ticketMoves: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const { direction, row } = walk(run, inSecond - 1);
    ticketMoves.push(await timedFrame(setup, () => setup.mockInput.pressArrow(direction)));
    expect(app.getState().milestonesPage.ticketIndex).toBe(row);
  }

  expectWithinBudgets([
    { what: "Milestones page first frame", times: firstFrames, budgetMs: FIRST_FRAME_MS },
    { what: "Milestones page cursor move", times: moves, budgetMs: CURSOR_MOVE_MS },
    { what: "milestone screen first frame", times: screenFrames, budgetMs: FIRST_FRAME_MS },
    { what: "milestone screen cursor move", times: ticketMoves, budgetMs: CURSOR_MOVE_MS },
  ]);
});
