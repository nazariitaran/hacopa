import { afterEach, expect, test } from "bun:test";
import { act } from "react";
import { APP_SCREENS, type ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { median } from "../pty.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, loadedApp } from "../state/helpers.ts";
import { mountTickets } from "../tickets/helpers.tsx";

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

test("with 4,000 tickets in 50 milestones, the Milestones page and a milestone's screen draw and move their cursors within budget", async () => {
  const loaded = await loadedApp(TICKETS, undefined, { milestones: MILESTONES });
  const { app } = loaded;
  expect(app.getState().project?.milestones).toHaveLength(MILESTONES);
  const { setup } = await mountTickets(mount, loaded, { width: 120, height: 40, screens: SCREENS });

  const firstFrames: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    firstFrames.push(await timed(setup, () => app.actions.showPage("milestones")));
    expect(setup.captureCharFrame()).toContain(" Milestone 1 ");
    await step(setup, () => app.actions.showPage("tickets"));
  }

  await step(setup, () => app.actions.showPage("milestones"));
  await step(setup);
  const moves: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const direction = run % 2 === 0 ? "down" : "up";
    moves.push(await timed(setup, () => setup.mockInput.pressArrow(direction)));
    expect(app.getState().milestonesPage.index).toBe(run % 2 === 0 ? 1 : 0);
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
    screenFrames.push(await timed(setup, () => app.actions.pushMilestone(second)));
    expect(setup.captureCharFrame()).toContain("┌─Tickets─");
    await step(setup, () => app.actions.popScreen());
  }

  await step(setup, () => app.actions.pushMilestone(second));
  await step(setup);
  const ticketMoves: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const direction = run % 2 === 0 ? "down" : "up";
    ticketMoves.push(await timed(setup, () => setup.mockInput.pressArrow(direction)));
    expect(app.getState().milestonesPage.ticketIndex).toBe(run % 2 === 0 ? 1 : 0);
  }

  report("Milestones page first frame", firstFrames);
  report("Milestones page cursor move", moves);
  report("milestone screen first frame", screenFrames);
  report("milestone screen cursor move", ticketMoves);
  expect(median(firstFrames)).toBeLessThan(FIRST_FRAME_MS);
  expect(median(moves)).toBeLessThan(CURSOR_MOVE_MS);
  expect(median(screenFrames)).toBeLessThan(FIRST_FRAME_MS);
  expect(median(ticketMoves)).toBeLessThan(CURSOR_MOVE_MS);
});
