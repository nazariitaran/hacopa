import { afterEach, expect, test } from "bun:test";
import { act } from "react";
import { APP_SCREENS, type ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { useShownTicket } from "../../../src/tui/tickets/shown.ts";
import { TableView } from "../../../src/tui/tickets/table-view.tsx";
import {
  TicketsPageOf,
  type TicketViewDefinitions,
} from "../../../src/tui/tickets/tickets-page.tsx";
import { median } from "../pty.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, loadedApp } from "../state/helpers.ts";
import { lineWith } from "../widgets/helpers.tsx";
import { mountTickets } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const RUNS = 100;
const MILESTONES = 20;
const FIRST_FRAME_MS = 100;
const CURSOR_MOVE_MS = 16;
const FILTER_KEY_MS = 30;

/** A view that draws nothing, to switch away from the table and back. */
function NoView() {
  useShownTicket(() => null);
  return null;
}

const VIEWS: TicketViewDefinitions = {
  board: { label: "Board", View: NoView },
  table: { label: "Table", View: TableView },
  backlog: { label: "Backlog", View: NoView },
};

const SCREENS: ScreenSet = {
  ...APP_SCREENS,
  tickets: { ...APP_SCREENS.tickets, Component: () => <TicketsPageOf views={VIEWS} /> },
};

function report(what: string, values: number[]): void {
  const parts = `median ${median(values).toFixed(2)} ms, min ${Math.min(...values).toFixed(2)} ms, max ${Math.max(...values).toFixed(2)} ms`;
  console.log(`${what} over ${RUNS} runs: ${parts}`);
}

test("on the 4,000-ticket fixture, every ticket in one of 20 milestones, the table view draws, moves its cursor and filters within budget", async () => {
  const loaded = await loadedApp(4000, undefined, { milestones: MILESTONES });
  const { app } = loaded;
  expect(app.getState().project?.tickets).toHaveLength(4000);
  expect(app.getState().project?.milestones).toHaveLength(MILESTONES);
  const { setup } = await mountTickets(mount, loaded, {
    view: "board",
    width: 120,
    height: 40,
    screens: SCREENS,
  });

  const firstFrames: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const started = performance.now();
    await act(async () => app.actions.showTicketsView("table"));
    await setup.renderOnce();
    firstFrames.push(performance.now() - started);
    expect(setup.captureCharFrame()).toContain("4000 tickets");
    expect(setup.captureCharFrame()).toContain(" Milestone ");
    await step(setup, () => app.actions.showTicketsView("board"));
  }

  await step(setup, () => app.actions.showTicketsView("table"));
  // The command layers register in an effect; the next frame has them.
  await step(setup);
  const moves: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const started = performance.now();
    await act(async () => setup.mockInput.pressArrow("down"));
    await setup.renderOnce();
    moves.push(performance.now() - started);
  }
  const tickets = app.getState().project?.tickets ?? [];
  expect(app.getState().ticketsPage.selected).toBe(tickets[RUNS]?.id ?? -1);

  await step(setup, () => setup.mockInput.pressKey("/"));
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
    expect(app.getState().ticketTable.filter).toBe(run % 2 === 0 ? "12" : "1");
  }
  expect(lineWith(setup.captureCharFrame(), "Filter ┃1 ")).toMatch(/\d+ of 4000 tickets/);

  report("first frame", firstFrames);
  report("cursor move", moves);
  report("filter keystroke", strokes);
  expect(median(firstFrames)).toBeLessThan(FIRST_FRAME_MS);
  expect(median(moves)).toBeLessThan(CURSOR_MOVE_MS);
  expect(median(strokes)).toBeLessThan(FILTER_KEY_MS);
});
