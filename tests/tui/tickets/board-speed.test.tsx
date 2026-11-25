import { afterEach, expect, test } from "bun:test";
import { act, useState } from "react";
import type { TicketRecord } from "../../../src/core/ticket.ts";
import { APP_SCREENS, type ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { boardColumns } from "../../../src/tui/tickets/board-layout.ts";
import { BoardView } from "../../../src/tui/tickets/board-view.tsx";
import { TICKET_VIEW_DEFINITIONS, TicketsPageOf } from "../../../src/tui/tickets/tickets-page.tsx";
import type { TicketViewProps } from "../../../src/tui/tickets/view.ts";
import { median } from "../pty.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, loadedApp } from "../state/helpers.ts";
import { boardCursor, mountTickets, selectedId } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const RUNS = 100;
const MILESTONES = 20;
const FIRST_FRAME_MS = 100;
const CURSOR_MOVE_MS = 16;

let show: (shown: boolean) => void = () => {};
/** A copy of the tickets made for each first frame, so no cache kept by array is warm. */
let fresh: readonly TicketRecord[] | undefined;

/** The board, drawn only once `show(true)` is called, over `fresh` when there is one. */
function ShownBoard(props: TicketViewProps) {
  const [shown, setShown] = useState(false);
  show = setShown;
  return shown ? <BoardView {...props} tickets={fresh ?? props.tickets} /> : null;
}

const SCREENS: ScreenSet = {
  ...APP_SCREENS,
  tickets: {
    ...APP_SCREENS.tickets,
    Component: () => (
      <TicketsPageOf
        views={{ ...TICKET_VIEW_DEFINITIONS, board: { label: "Board", View: ShownBoard } }}
      />
    ),
  },
};

test("on the 4,000-ticket fixture, every ticket in one of 20 milestones, the board draws its first frame and moves its cursor within budget", async () => {
  const loaded = await loadedApp(4000, undefined, { milestones: MILESTONES });
  const { app } = loaded;
  const tickets = app.getState().project?.tickets ?? [];
  const statuses = app.getState().project?.statuses ?? [];
  expect(tickets).toHaveLength(4000);
  expect(tickets.every((ticket) => ticket.milestone !== null)).toBe(true);
  expect(app.getState().project?.milestones).toHaveLength(MILESTONES);
  const { setup } = await mountTickets(mount, loaded, { width: 160, height: 50, screens: SCREENS });

  const firstFrames: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    fresh = [...tickets];
    const started = performance.now();
    await act(async () => show(true));
    await setup.renderOnce();
    firstFrames.push(performance.now() - started);
    expect(setup.captureCharFrame()).toContain("○ TO DO");
    expect(setup.captureCharFrame()).toContain("⚑ Milestone ");
    await step(setup, () => show(false));
  }

  await step(setup, () => show(true));
  // The board's layer registers in an effect; the next frame has it.
  await step(setup);
  const { columns, places } = boardColumns(tickets, statuses);
  const start = places.get(tickets.find((ticket) => ticket.category !== "backlog")?.id ?? -1);
  const column = columns[start?.column ?? -1]?.tickets ?? [];
  expect(column.length).toBeGreaterThan((start?.card ?? 0) + RUNS);

  const moves: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const started = performance.now();
    await act(async () => setup.mockInput.pressArrow("down"));
    await setup.renderOnce();
    moves.push(performance.now() - started);
  }
  const reached = column[(start?.card ?? 0) + RUNS]?.id ?? -1;
  expect(selectedId(app)).toBe(reached);
  expect(boardCursor(setup)).toBe(reached);

  const report = (values: number[]) =>
    `median ${median(values).toFixed(2)} ms, min ${Math.min(...values).toFixed(2)} ms, max ${Math.max(...values).toFixed(2)} ms`;
  console.log(`first frame over ${RUNS} runs: ${report(firstFrames)}`);
  console.log(`cursor move over ${RUNS} runs: ${report(moves)}`);
  expect(median(firstFrames)).toBeLessThan(FIRST_FRAME_MS);
  expect(median(moves)).toBeLessThan(CURSOR_MOVE_MS);
});
