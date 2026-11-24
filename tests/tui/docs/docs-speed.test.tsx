import { afterEach, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { sameSelection } from "../../../src/core/doc-tree.ts";
import { createLogger } from "../../../src/log/logger.ts";
import { openProject } from "../../../src/service/projects.ts";
import { APP_SCREENS, type ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { createAppStore } from "../../../src/tui/state/app-state.ts";
import { buildPageFixture } from "../../fixtures/pages.ts";
import { freshHome } from "../../workspace.ts";
import { mountApp } from "../commands/harness.tsx";
import { median } from "../pty.ts";
import { mountPerTest, step } from "../render.ts";

const mount = mountPerTest();

const RUNS = 100;
const FIRST_FRAME_MS = 50;
const CURSOR_MOVE_MS = 16;

/** A Tickets page that draws nothing, to leave the Docs page and come back. */
const SCREENS: ScreenSet = {
  ...APP_SCREENS,
  tickets: { ...APP_SCREENS.tickets, Component: () => null },
};

function report(what: string, values: number[]): void {
  const parts = `median ${median(values).toFixed(2)} ms, min ${Math.min(...values).toFixed(2)} ms, max ${Math.max(...values).toFixed(2)} ms`;
  console.log(`${what} over ${RUNS} runs: ${parts}`);
}

const closing: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
});

test("on the 1,000 pages in 100 folders the Docs page draws and moves the tree's cursor within budget", async () => {
  const home = freshHome();
  const fixture = await buildPageFixture({ home, body: (_, name) => `# ${name}\n\nSome text.` });
  const handle = await openProject(
    { id: fixture.id, name: fixture.name, folders: [] },
    fixture.env,
  );
  closing.push(() => handle.close());
  const log = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "tui" });
  const app = createAppStore({ log, env: fixture.env });
  expect(await app.actions.load(handle)).toBe(true);
  expect(app.getState().project?.pages).toHaveLength(1000);
  expect(app.getState().project?.folders).toHaveLength(100);
  app.actions.showPage("tickets");
  const { setup } = await mountApp(mount, {
    app,
    screens: SCREENS,
    renderer: { width: 120, height: 40 },
  });

  const firstFrames: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const started = performance.now();
    await act(async () => app.actions.showPage("docs"));
    await setup.renderOnce();
    firstFrames.push(performance.now() - started);
    expect(setup.captureCharFrame()).toContain("┌─Pages");
    await step(setup, () => app.actions.showPage("tickets"));
  }

  await step(setup, () => app.actions.showPage("docs"));
  // The command layers register in an effect; the next frame has them.
  await step(setup);
  const moves: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const before = app.getState().docsPage.selected;
    // The move is done once the selection has moved and a page's body has been read.
    const shown = () => {
      const { docsPage, project } = app.getState();
      const now = docsPage.selected;
      if (now === null || sameSelection(now, before)) return false;
      return now.kind === "folder" || project?.bodies.has(now.id) === true;
    };
    const moved = new Promise<void>((resolve) => {
      const stop = app.subscribe(() => {
        if (!shown()) return;
        stop();
        resolve();
      });
    });
    const started = performance.now();
    await act(async () => {
      setup.mockInput.pressArrow("down");
      await moved;
    });
    await setup.renderOnce();
    moves.push(performance.now() - started);
    const selected = app.getState().docsPage.selected;
    if (selected?.kind === "page") {
      expect(setup.captureCharFrame()).toContain(`││Page ${selected.id} `);
      expect(setup.captureCharFrame()).toContain("Some text.");
    }
  }
  expect(app.getState().docsPage.selected).not.toEqual({ kind: "page", id: 1 });

  report("first frame", firstFrames);
  report("tree cursor move", moves);
  expect(median(firstFrames)).toBeLessThan(FIRST_FRAME_MS);
  expect(median(moves)).toBeLessThan(CURSOR_MOVE_MS);
});
