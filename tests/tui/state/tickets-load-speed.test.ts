import { afterAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { createLogger } from "../../../src/log/logger.ts";
import { openProject } from "../../../src/service/projects.ts";
import { createAppStore } from "../../../src/tui/state/app-state.ts";
import { buildTicketFixture } from "../../fixtures/tickets.ts";
import { freshHome } from "../../workspace.ts";
import { median } from "../pty.ts";

const RUNS = 100;
const LOAD_MS = 50;

const handles: { close(): Promise<void> }[] = [];
afterAll(async () => {
  for (const handle of handles.splice(0)) await handle.close();
});

test("loading the 4,000-ticket fixture into the state, from the service, is within budget", async () => {
  const home = freshHome();
  const fixture = await buildTicketFixture({ home, dependencies: 2000 });
  const handle = await openProject(
    { id: fixture.id, name: fixture.name, folders: [] },
    fixture.env,
  );
  handles.push(handle);
  const log = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "tui" });

  const loads: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const app = createAppStore({ log, env: fixture.env });
    const started = performance.now();
    const loaded = await app.actions.load(handle);
    loads.push(performance.now() - started);
    expect(loaded).toBe(true);
    expect(app.getState().project?.tickets).toHaveLength(4000);
  }

  console.log(
    `load over ${RUNS} runs: median ${median(loads).toFixed(2)} ms, min ${Math.min(...loads).toFixed(2)} ms, max ${Math.max(...loads).toFixed(2)} ms`,
  );
  expect(median(loads)).toBeLessThan(LOAD_MS);
});
