import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import { viewTickets } from "../../../src/tui/state/tickets.ts";
import { mountPerTest, step } from "../../../tests/tui/render.ts";
import { closeHandles, loadedApp } from "../../../tests/tui/state/helpers.ts";
import { cliRankOrder, mountTickets, selectedId } from "../../../tests/tui/tickets/helpers.tsx";
import { expectWithinBudgets, timedFrame } from "../../budget.ts";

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
    moves.push(
      await timedFrame(setup, async () => {
        setup.mockInput.pressArrow("down", { shift: true });
        await moved;
      }),
    );
  }

  expect(selectedId(app)).toBe(moving);
  expect(backlog()[RUNS]?.id).toBe(moving);
  expect(setup.captureCharFrame()).toMatch(new RegExp(`› +${moving} Ticket ${moving} `));
  expect(backlog().map((ticket) => ticket.id)).toEqual(await cliRankOrder(loaded));

  expectWithinBudgets([{ what: "backlog move", times: moves, budgetMs: MOVE_MS }]);
});
