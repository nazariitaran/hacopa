import { afterEach, expect, test } from "bun:test";
import { act } from "react";
import { benchPage } from "../../fixtures/markdown/bench-page.ts";
import { median } from "../pty.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles } from "../state/helpers.ts";
import { until } from "../tickets/helpers.tsx";
import { docsProject, mountDocs, pageNamed } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const RUNS = 100;
const OPEN_MS = 200;
const KEY_100_KB_MS = 16;
const KEY_1_MB_MS = 50;

function report(what: string, values: number[]): void {
  const parts = `median ${median(values).toFixed(2)} ms, min ${Math.min(...values).toFixed(2)} ms, max ${Math.max(...values).toFixed(2)} ms`;
  console.log(`${what} over ${RUNS} runs: ${parts}`);
}

test("the editor opens on the 1 MB page, and takes a key on it and on a 100 KB page, within budget", async () => {
  const loaded = await docsProject({
    pages: [
      { name: "Big", body: benchPage(1_000_000) },
      { name: "Medium", body: benchPage(100_000) },
    ],
  });
  const { app } = loaded;
  const docs = await mountDocs(mount, loaded, { width: 120, height: 40 });
  const { setup } = docs;
  const editing = () =>
    app.getState().screens.at(-1)?.kind === "doc-editor" &&
    setup.renderer.currentFocusedEditor !== null;
  const big = pageNamed(app, "Big");
  expect(app.getState().docsPage.selected).toEqual({ kind: "page", id: big.id });
  expect(app.getState().project?.bodies.get(big.id)?.body?.length).toBeGreaterThan(1_000_000);

  const opens: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const started = performance.now();
    await act(async () => setup.mockInput.pressKey("e"));
    await setup.renderOnce();
    opens.push(performance.now() - started);
    expect(editing()).toBe(true);
    await docs.pressEscape();
    expect(app.getState().screens.at(-1)?.kind).toBe("docs");
  }

  /** Medians of a key typed into the editor on the selected page. */
  const keys = async () => {
    await docs.press("e");
    await until(setup, editing);
    const times: number[] = [];
    for (let run = 0; run < RUNS; run++) {
      const started = performance.now();
      await act(async () => setup.mockInput.pressKey("x"));
      await setup.renderOnce();
      times.push(performance.now() - started);
    }
    const typed = (setup.renderer.currentFocusedEditor as { plainText: string } | null)?.plainText;
    expect(typed?.startsWith("x".repeat(RUNS))).toBe(true);
    return times;
  };

  const onBig = await keys();
  await step(setup, () => app.actions.closeScreen(app.getState().screens.at(-1)?.id ?? -1));
  await docs.arrow("down");
  const medium = pageNamed(app, "Medium");
  await until(setup, () => app.getState().project?.bodies.has(medium.id) === true);
  const onMedium = await keys();

  report("open on the 1 MB page", opens);
  report("key on the 100 KB page", onMedium);
  report("key on the 1 MB page", onBig);
  expect(median(opens)).toBeLessThan(OPEN_MS);
  expect(median(onMedium)).toBeLessThan(KEY_100_KB_MS);
  expect(median(onBig)).toBeLessThan(KEY_1_MB_MS);
});
