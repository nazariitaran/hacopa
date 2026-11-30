import { afterEach, expect, test } from "bun:test";
import { benchPage } from "../../../tests/fixtures/markdown/bench-page.ts";
import { docsProject, mountDocs, pageNamed } from "../../../tests/tui/docs/helpers.tsx";
import { mountPerTest, step } from "../../../tests/tui/render.ts";
import { closeHandles } from "../../../tests/tui/state/helpers.ts";
import { until } from "../../../tests/tui/tickets/helpers.tsx";
import { expectWithinBudgets, timedFrame } from "../../budget.ts";

const mount = mountPerTest();
afterEach(closeHandles);

const RUNS = 100;
const OPEN_MS = 200;
const KEY_100_KB_MS = 16;
const KEY_1_MB_MS = 50;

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
    opens.push(await timedFrame(setup, () => setup.mockInput.pressKey("e")));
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
      times.push(await timedFrame(setup, () => setup.mockInput.pressKey("x")));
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

  expectWithinBudgets([
    { what: "open on the 1 MB page", times: opens, budgetMs: OPEN_MS },
    { what: "key on the 100 KB page", times: onMedium, budgetMs: KEY_100_KB_MS },
    { what: "key on the 1 MB page", times: onBig, budgetMs: KEY_1_MB_MS },
  ]);
});
