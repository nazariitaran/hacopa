import { afterEach, expect, test } from "bun:test";
import { act } from "react";
import type { AppStore } from "../../../src/tui/state/app-state.ts";
import { benchPage } from "../../fixtures/markdown/bench-page.ts";
import { median } from "../pty.ts";
import { mountPerTest } from "../render.ts";
import { closeHandles } from "../state/helpers.ts";
import { until } from "../tickets/helpers.tsx";
import { docsProject, mountDocs, pageNamed } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const RUNS = 100;
const SHOW_1_MB_MS = 150;
const SCROLL_MS = 16;
const RESIZE_MS = 100;
const MOVE_10_KB_MS = 30;
const PAGE_DOWN = "\x1b[6~";
const PAGE_UP = "\x1b[5~";
// The report's first heading, which the bench page starts with.
const FIRST_LINE = "poc-projecttui — proof of concept report";

function report(what: string, values: number[]): void {
  const parts = `median ${median(values).toFixed(2)} ms, min ${Math.min(...values).toFixed(2)} ms, max ${Math.max(...values).toFixed(2)} ms`;
  console.log(`${what} over ${RUNS} runs: ${parts}`);
}

/** Resolves once the page is selected and its body is in the state. */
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

test("the 1 MB page shows from the tree, scrolls and resizes within budget", async () => {
  const loaded = await docsProject({
    pages: [
      { name: "A small", body: "A small page." },
      { name: "B big", body: benchPage(1 << 20) },
    ],
  });
  const { app } = loaded;
  const docs = await mountDocs(mount, loaded, { width: 120, height: 40 });
  const { setup } = docs;
  const small = pageNamed(app, "A small");
  const big = pageNamed(app, "B big");
  await until(setup, () => app.getState().project?.bodies.has(small.id) === true);

  const shows: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const read = bodyShown(app, big.id);
    const started = performance.now();
    await act(async () => {
      setup.mockInput.pressArrow("down");
      await read;
    });
    await setup.renderOnce();
    shows.push(performance.now() - started);
    expect(setup.captureCharFrame()).toContain(FIRST_LINE);
    const back = bodyShown(app, small.id);
    await act(async () => {
      setup.mockInput.pressArrow("up");
      await back;
    });
    await setup.renderOnce();
  }

  await docs.arrow("down");
  await until(setup, () => setup.captureCharFrame().includes(FIRST_LINE));
  await docs.tab();
  const timed = async (key: string) => {
    const started = performance.now();
    await act(async () => setup.mockInput.pressKey(key));
    await setup.renderOnce();
    return performance.now() - started;
  };
  const lines: number[] = [];
  const pages: number[] = [];
  for (let run = 0; run < RUNS; run++) lines.push(await timed("ARROW_DOWN"));
  expect(setup.captureCharFrame()).not.toContain(FIRST_LINE);
  for (let run = 0; run < RUNS; run++) pages.push(await timed(run % 2 === 0 ? PAGE_DOWN : PAGE_UP));

  // Every width a different one, so no resize finds the page laid out at its width already.
  const resizes: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const started = performance.now();
    await act(async () => setup.resize(100 + (run % 40), 40));
    await setup.renderOnce();
    resizes.push(performance.now() - started);
  }
  expect(setup.captureCharFrame()).toContain("││B big");

  report("show the 1 MB page from the tree", shows);
  report("scroll the 1 MB page by a line", lines);
  report("scroll the 1 MB page by a page", pages);
  report("resize on the 1 MB page", resizes);
  expect(median(shows)).toBeLessThan(SHOW_1_MB_MS);
  expect(median(lines)).toBeLessThan(SCROLL_MS);
  expect(median(pages)).toBeLessThan(SCROLL_MS);
  expect(median(resizes)).toBeLessThan(RESIZE_MS);
}, 120_000);

test("moving the tree's cursor to another 10 KB page draws it within budget", async () => {
  const body = benchPage(10 * 1024);
  const loaded = await docsProject({
    pages: Array.from({ length: RUNS + 1 }, (_, n) => ({
      name: `Page ${String(n).padStart(3, "0")}`,
      body,
    })),
  });
  const { app } = loaded;
  const { setup } = await mountDocs(mount, loaded, { width: 120, height: 40 });
  const first = pageNamed(app, "Page 000");
  await until(setup, () => app.getState().project?.bodies.has(first.id) === true);
  const moves: number[] = [];
  for (let run = 1; run <= RUNS; run++) {
    const next = pageNamed(app, `Page ${String(run).padStart(3, "0")}`);
    const read = bodyShown(app, next.id);
    const started = performance.now();
    await act(async () => {
      setup.mockInput.pressArrow("down");
      await read;
    });
    await setup.renderOnce();
    moves.push(performance.now() - started);
    const frame = setup.captureCharFrame();
    expect(frame).toContain(`││${next.name} `);
    expect(frame).toContain(FIRST_LINE);
  }
  report("tree cursor to another 10 KB page", moves);
  expect(median(moves)).toBeLessThan(MOVE_10_KB_MS);
}, 120_000);
