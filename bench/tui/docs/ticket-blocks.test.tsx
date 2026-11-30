import { afterEach, expect, test } from "bun:test";
import { createPage } from "../../../src/service/pages.ts";
import type { AppStore } from "../../../src/tui/state/app-state.ts";
import { mountDocs, pageNamed } from "../../../tests/tui/docs/helpers.tsx";
import { mountPerTest } from "../../../tests/tui/render.ts";
import { closeHandles, loadedApp } from "../../../tests/tui/state/helpers.ts";
import { until } from "../../../tests/tui/tickets/helpers.tsx";
import { expectWithinBudgets, timedFrame, walk } from "../../budget.ts";

const mount = mountPerTest();
afterEach(closeHandles);

const FIRST_FRAME_RUNS = 20;
const MOVE_RUNS = 100;
const FIRST_FRAME_MS = 100;
const STOP_MOVE_MS = 16;
const STOPS_WALKED = 24;

function bodyShown(app: AppStore, id: number): Promise<void> {
  const shown = () => {
    const { docsPage, project } = app.getState();
    return (
      docsPage.selected?.kind === "page" &&
      docsPage.selected.id === id &&
      project?.bodies.has(id) === true
    );
  };
  return new Promise((resolve) => {
    if (shown()) return resolve();
    const stop = app.subscribe(() => {
      if (!shown()) return;
      stop();
      resolve();
    });
  });
}

test("on the 4,000-ticket fixture, a page with a full ticket table draws and moves stops within budget", async () => {
  const loaded = await loadedApp(4000, async (handle) => {
    await createPage(handle, { name: "A empty", folder: "", body: "Empty." });
    await createPage(handle, { name: "B all", folder: "", body: "::ticket-table" });
  });
  const { app } = loaded;
  expect(app.getState().project?.tickets).toHaveLength(4000);
  const docs = await mountDocs(mount, loaded, { width: 120, height: 40 });
  const { setup } = docs;
  const empty = pageNamed(app, "A empty");
  const all = pageNamed(app, "B all");
  await until(setup, () => app.getState().project?.bodies.has(empty.id) === true);

  const firstFrames: number[] = [];
  for (let run = 0; run < FIRST_FRAME_RUNS; run++) {
    const read = bodyShown(app, all.id);
    firstFrames.push(
      await timedFrame(setup, async () => {
        setup.mockInput.pressArrow("down");
        await read;
      }),
    );
    expect(setup.captureCharFrame()).toContain("Ticket ");

    const back = bodyShown(app, empty.id);
    await timedFrame(setup, async () => {
      setup.mockInput.pressArrow("up");
      await back;
    });
  }

  await docs.arrow("down");
  await until(setup, () => setup.captureCharFrame().includes("Ticket "));
  await docs.tab();

  // Tab walks only the stops on screen, so the runs go down 24 rows and back up, over and over.
  // Enter on the stop, not timed, opens its ticket: each row the walk should be on opens one ticket
  // of its own, every time, so a key that skips, stays or wraps fails.
  const moves: number[] = [];
  const ticketOfRow = new Map<number, number>();
  for (let run = 0; run < MOVE_RUNS; run++) {
    const { direction, row } = walk(run, STOPS_WALKED);
    const shift = direction === "up";
    moves.push(await timedFrame(setup, () => setup.mockInput.pressTab({ shift })));
    await docs.enter();
    const top = app.getState().screens.at(-1);
    const id = top?.kind === "ticket" ? top.ticketId : undefined;
    if (id === undefined) throw new Error(`run ${run}: the focus left the table`);
    const known = ticketOfRow.get(row);
    if (known === undefined) {
      expect([...ticketOfRow.values()]).not.toContain(id);
      ticketOfRow.set(row, id);
    } else {
      expect(id).toBe(known);
    }
    await docs.pressEscape();
  }
  expect(ticketOfRow.size).toBe(STOPS_WALKED + 1);

  expectWithinBudgets([
    { what: "4,000-ticket table first frame", times: firstFrames, budgetMs: FIRST_FRAME_MS },
    { what: "4,000-ticket table stop move", times: moves, budgetMs: STOP_MOVE_MS },
  ]);
}, 120_000);
