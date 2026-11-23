import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { act } from "react";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import { viewTickets } from "../../../src/tui/state/tickets.ts";
import { median } from "../pty.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, loadedApp } from "../state/helpers.ts";
import { cliRankOrder, mountTickets, selectedId } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const RUNS = 100;
const MOVE_MS = 50;

test("with 4,000 tickets in the backlog, a move takes from key to frame within budget", async () => {
  const loaded = await loadedApp(4000, (handle, env) => {
    const db = new Database(projectDatabasePath(handle.id, env));
    try {
      db.run("UPDATE ticket SET status_id = (SELECT id FROM status WHERE is_fixed = 1)");
    } finally {
      db.close();
    }
  });
  const { app } = loaded;
  const backlog = () => viewTickets("backlog", app.getState().project?.tickets ?? []);
  expect(backlog()).toHaveLength(4000);
  const { setup } = await mountTickets(mount, loaded, { view: "backlog", width: 120, height: 40 });
  // The command layers register in an effect; the next frame has them.
  await step(setup);
  const moving = backlog()[0]?.id ?? -1;

  const moves: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const before = app.getState().project;
    const moved = new Promise<void>((resolve) => {
      const stop = app.subscribe(() => {
        if (app.getState().project === before) return;
        stop();
        resolve();
      });
    });
    const started = performance.now();
    await act(async () => {
      setup.mockInput.pressArrow("down", { shift: true });
      await moved;
    });
    await setup.renderOnce();
    moves.push(performance.now() - started);
  }

  expect(selectedId(app)).toBe(moving);
  expect(backlog()[RUNS]?.id).toBe(moving);
  expect(setup.captureCharFrame()).toMatch(new RegExp(`› +${moving} Ticket ${moving} `));
  expect(backlog().map((ticket) => ticket.id)).toEqual(await cliRankOrder(loaded));

  console.log(
    `move over ${RUNS} runs: median ${median(moves).toFixed(2)} ms, min ${Math.min(...moves).toFixed(2)} ms, max ${Math.max(...moves).toFixed(2)} ms`,
  );
  expect(median(moves)).toBeLessThan(MOVE_MS);
});
