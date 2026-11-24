import { afterEach, expect, test } from "bun:test";
import { act } from "react";
import { createPage } from "../../../src/service/pages.ts";
import type { AppStore } from "../../../src/tui/state/app-state.ts";
import { median } from "../pty.ts";
import { mountPerTest } from "../render.ts";
import { closeHandles, loadedApp } from "../state/helpers.ts";
import { until } from "../tickets/helpers.tsx";
import { mountDocs, pageNamed } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const FIRST_FRAME_RUNS = 20;
const MOVE_RUNS = 100;
const FIRST_FRAME_MS = 100;
const STOP_MOVE_MS = 16;

function report(what: string, values: number[], runs: number): void {
  const parts = `median ${median(values).toFixed(2)} ms, min ${Math.min(...values).toFixed(2)} ms, max ${Math.max(...values).toFixed(2)} ms`;
  console.log(`${what} over ${runs} runs: ${parts}`);
}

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
    const started = performance.now();
    await act(async () => {
      setup.mockInput.pressArrow("down");
      await read;
    });
    await setup.renderOnce();
    firstFrames.push(performance.now() - started);
    expect(setup.captureCharFrame()).toContain("Ticket ");

    const back = bodyShown(app, empty.id);
    await act(async () => {
      setup.mockInput.pressArrow("up");
      await back;
    });
    await setup.renderOnce();
  }

  await docs.arrow("down");
  await until(setup, () => setup.captureCharFrame().includes("Ticket "));
  await docs.tab();

  const moves: number[] = [];
  for (let run = 0; run < MOVE_RUNS; run++) {
    const started = performance.now();
    await act(async () => {
      setup.mockInput.pressTab({ shift: run % 2 === 1 });
    });
    await setup.renderOnce();
    moves.push(performance.now() - started);
  }

  report("4,000-ticket table first frame", firstFrames, FIRST_FRAME_RUNS);
  report("4,000-ticket table stop move", moves, MOVE_RUNS);
  expect(median(firstFrames)).toBeLessThan(FIRST_FRAME_MS);
  expect(median(moves)).toBeLessThan(STOP_MOVE_MS);
}, 120_000);
