import { afterEach, describe, expect, test } from "bun:test";
import { DARK } from "../../../src/core/themes/dark.ts";
import type { BlockView, BlockViews } from "../../../src/tui/widgets/markdown/runs.ts";
import { BLOCK_VIEWS } from "../../../src/tui/widgets/markdown/views.ts";
import { footerOf } from "../commands/harness.tsx";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { boxRows } from "../shell/command-lists.tsx";
import { closeHandles } from "../state/helpers.ts";
import { cliJson, runElsewhere, until } from "../tickets/helpers.tsx";
import { cellColours, columnOf, lines, rowOf, thumbOf } from "../widgets/helpers.tsx";
import { docsProject, mountDocs, pageNamed, selectedDoc } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const LONG = Array.from({ length: 60 }, (_, n) => `- Item ${n + 1}`).join("\n");

/** The rows of the reader beside the tree: what is right of the tree's border and left padding. */
function readerRows(frame: string): string[] {
  const rows = lines(frame)
    .filter((line) => line.includes("││"))
    .map((line) => line.slice(line.indexOf("││") + 3).replace(/[│ ]+$/, ""));
  // A reader wider than the page centres it: the rows are counted from where the page starts.
  const indent = Math.min(
    ...rows.filter((row) => row !== "").map((row) => row.length - row.trimStart().length),
  );
  return rows.map((row) => row.slice(Number.isFinite(indent) ? indent : 0));
}

/** A `::progress`, the test's own, that counts the project's pages from the reader's data. */
const PAGE_COUNT: BlockView = {
  layout(_node, context) {
    const pages = context.data.project?.pages.length ?? -1;
    return {
      lines: [{ runs: [{ text: `${pages} pages here`, style: { fg: "text" } }] }],
      stops: [],
    };
  },
};

/** The background of the first cell of `text`. */
function stopBackground(setup: Mounted, text: string): string | undefined {
  const frame = setup.captureCharFrame();
  const row = rowOf(frame, text);
  const column = columnOf(lines(frame)[row] ?? "", text);
  return cellColours(setup.captureSpans(), row)[column]?.bg;
}

// A test registers a block of its own as a block's task would, by adding an entry, and puts back
// what the table held.
const views = BLOCK_VIEWS as { [name: string]: BlockView | undefined } & BlockViews;
const progress = views.progress;

describe("the reader on the Docs page", () => {
  test("a long page's thumb is its share of the track, though the page arrives after the reader", async () => {
    const loaded = await docsProject({ pages: [{ name: "Long", body: LONG }] });
    const { setup } = await mountDocs(mount, loaded);
    await until(setup, () => setup.captureCharFrame().includes("Item 1"));
    const { drawn, share } = thumbOf(setup);
    expect(share).toBeGreaterThan(5);
    expect(Math.abs(drawn - share)).toBeLessThanOrEqual(1);
  });

  afterEach(() => {
    if (progress === undefined) delete views.progress;
    else views.progress = progress;
  });

  test("draws the selected page from its markdown, with its name in the border", async () => {
    const loaded = await docsProject({
      pages: [{ name: "Guide", body: "# Setting up\n\nRun **this** first.\n\n- one\n- two" }],
    });
    const { setup } = await mountDocs(mount, loaded);
    const frame = setup.captureCharFrame();
    expect(frame).toContain("┌─Guide");
    const rows = readerRows(frame);
    expect(rows.slice(0, 6)).toEqual(["Setting up", "", "Run this first.", "", "• one", "• two"]);
  });

  test("scroll, cover the reader with another page, come back: the same lines are on screen", async () => {
    const loaded = await docsProject({ pages: [{ name: "Long", body: LONG }] });
    const { app, setup, tab, arrow } = await mountDocs(mount, loaded, { height: 16 });
    await tab();
    for (let n = 0; n < 7; n++) await arrow("down");
    const scrolled = setup.captureCharFrame();
    expect(readerRows(scrolled)[0]).toBe("• Item 8");
    await step(setup, () => app.actions.pushScreen("settings"));
    expect(setup.captureCharFrame()).not.toContain("Item 8");
    await step(setup, () => app.actions.popScreen());
    await step(setup);
    expect(readerRows(setup.captureCharFrame())).toEqual(readerRows(scrolled));
  });

  test("tab walks the reader's stops on screen, then focus goes back to the tree", async () => {
    const body = "::: details One\n:::\n\n::: details Two\n:::";
    const loaded = await docsProject({ pages: [{ name: "A stops", body }, { name: "B next" }] });
    const { app, setup, tab, arrow } = await mountDocs(mount, loaded);
    const stops = { kind: "page" as const, id: pageNamed(app, "A stops").id };
    await tab();
    expect(stopBackground(setup, "▸ One")).toBe(DARK.colours.selection);
    await tab();
    expect(stopBackground(setup, "▸ One")).toBe(DARK.colours.background);
    expect(stopBackground(setup, "▸ Two")).toBe(DARK.colours.selection);
    // Still on the page: the tree has not moved.
    await arrow("down");
    expect(selectedDoc(app)).toEqual(stops);
    await tab();
    expect(stopBackground(setup, "▸ Two")).toBe(DARK.colours.background);
    await arrow("down");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "B next").id });
  });

  test("the footer follows the reader's stops as they come on screen and take focus", async () => {
    const body = "Some text first.\n\n::: details One\n:::\n\n::: details Two\n:::";
    const loaded = await docsProject({ pages: [{ name: "A stops", body }] });
    const { setup, tab } = await mountDocs(mount, loaded, { width: 120 });
    const footer = () => footerOf(setup.captureCharFrame());
    expect(footer()).toContain("tab Next");
    expect(footer()).toContain("enter Open");
    expect(footer()).not.toContain("enter Toggle");
    await tab();
    expect(footer()).toContain("tab Next");
    expect(footer()).toContain("enter Toggle");
    await tab();
    // On the last stop, tab goes back to the tree.
    expect(footer()).toContain("tab Next");
    expect(footer()).toContain("enter Toggle");
    await tab();
    expect(footer()).not.toContain("enter Toggle");
    expect(footer()).toContain("enter Open");
    expect(footer()).toContain("tab Next");
  });

  test("a block view reads the app's data, and a task item is a stop that ticks the page", async () => {
    views.progress = PAGE_COUNT;
    const body = "::progress\n\n- [ ] Ship it\n- plain item";
    const loaded = await docsProject({ pages: [{ name: "A tasks", body }, { name: "B other" }] });
    const { app, setup, tab, enter } = await mountDocs(mount, loaded);
    expect(readerRows(setup.captureCharFrame()).slice(0, 5)).toEqual([
      "2 pages here",
      "",
      "□ Ship it",
      "",
      "• plain item",
    ]);
    await tab();
    expect(stopBackground(setup, "□ Ship it")).toBe(DARK.colours.selection);
    // The plain item is no stop: tab passes on, past the task.
    await enter();
    const page = pageNamed(app, "A tasks");
    await until(
      setup,
      () => app.getState().project?.bodies.get(page.id)?.body?.includes("[x]") === true,
    );
    const shown = (await cliJson(loaded, ["page", "show", "A tasks"])) as { body: string };
    expect(shown.body).toBe("::progress\n\n- [x] Ship it\n- plain item");
    expect(readerRows(setup.captureCharFrame())[2]).toBe("▣ Ship it");
  });

  test("the doc screen draws the page in the reader", async () => {
    const loaded = await docsProject({
      pages: [{ name: "Guide", body: "# Setting up\n\n> quoted" }],
    });
    const { app, enter, setup } = await mountDocs(mount, loaded, { width: 60, height: 16 });
    await enter();
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["docs", "doc"]);
    const frame = setup.captureCharFrame();
    expect(frame).toContain("┌─Guide");
    expect(frame).toContain("│ Setting up ");
    expect(frame).toContain("│ │ quoted ");
    expect(frame).not.toContain("# Setting up");
  });

  test("a page saved through the state shows its new body", async () => {
    const loaded = await docsProject({ pages: [{ name: "Guide", body: "Old words" }] });
    const { app, setup } = await mountDocs(mount, loaded);
    const page = pageNamed(app, "Guide");
    const etag = app.getState().project?.bodies.get(page.id)?.etag ?? "";
    await step(setup, () => app.actions.savePageBody(page.id, "## New words", etag));
    const frame = await until(setup, () => setup.captureCharFrame().includes("New words"));
    expect(frame).not.toContain("Old words");
    expect(frame).not.toContain("## New");
  });
});

describe("focus between the tree and the reader's stops", () => {
  const STOPS =
    "Some text first.\n\n::: details One\n:::\n\n::: details Two\n:::\n\n::: details Three\n:::";
  const PAGES = { pages: [{ name: "A stops", body: STOPS }, { name: "B next" }] };
  const focusedOn = (setup: Mounted, text: string) =>
    stopBackground(setup, text) === DARK.colours.selection;

  test("the tab that moves focus into the page lands on its first stop on screen", async () => {
    const loaded = await docsProject(PAGES);
    const { setup, tab } = await mountDocs(mount, loaded);
    await tab();
    expect(focusedOn(setup, "▸ One")).toBe(true);
    await tab();
    expect(focusedOn(setup, "▸ One")).toBe(false);
    expect(focusedOn(setup, "▸ Two")).toBe(true);
  });

  test("shift+tab from the tree moves focus into the page on its last stop on screen", async () => {
    const loaded = await docsProject(PAGES);
    const { setup, press } = await mountDocs(mount, loaded);
    await press("TAB", { shift: true });
    expect(focusedOn(setup, "▸ Three")).toBe(true);
    expect(focusedOn(setup, "▸ One")).toBe(false);
  });

  test("shift+tab walks the stops back, and on the first it gives focus back to the tree", async () => {
    const loaded = await docsProject(PAGES);
    const { app, setup, tab, press, click, arrow } = await mountDocs(mount, loaded);
    await click("Some text first.");
    await tab();
    await tab();
    expect(focusedOn(setup, "▸ Two")).toBe(true);
    await press("TAB", { shift: true });
    expect(focusedOn(setup, "▸ One")).toBe(true);
    await press("TAB", { shift: true });
    for (const name of ["▸ One", "▸ Two", "▸ Three"]) expect(focusedOn(setup, name)).toBe(false);
    await arrow("down");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "B next").id });
  });

  test("help lists the switch with the key that does it from where it opened, or leaves it out", async () => {
    const loaded = await docsProject(PAGES);
    const { setup, tab, press, click } = await mountDocs(mount, loaded, { height: 40 });
    const SWITCH = "Switch between the tree and the page";
    const help = async () => {
      const rows = boxRows(await press("?"), "Help");
      await press("?");
      return rows.filter((row) => row.endsWith(SWITCH));
    };
    expect(await help()).toEqual([`tab, ⇧tab  ${SWITCH}`]);
    await click("Some text first.");
    await tab();
    expect(focusedOn(setup, "▸ One")).toBe(true);
    expect(await help()).toEqual([`⇧tab  ${SWITCH}`]);
    await tab();
    expect(focusedOn(setup, "▸ Two")).toBe(true);
    expect(await help()).toEqual([]);
    await tab();
    expect(focusedOn(setup, "▸ Three")).toBe(true);
    expect(await help()).toEqual([`tab  ${SWITCH}`]);
  });

  test("a stop keeps focus while help covers the page and after it closes", async () => {
    const loaded = await docsProject(PAGES);
    const { app, setup, tab, press } = await mountDocs(mount, loaded);
    await tab();
    await tab();
    expect(focusedOn(setup, "▸ Two")).toBe(true);
    await press("?");
    expect(app.getState().screens.at(-1)?.kind).toBe("help");
    await press("?");
    expect(app.getState().screens.at(-1)?.kind).toBe("docs");
    expect(focusedOn(setup, "▸ Two")).toBe(true);
    expect(focusedOn(setup, "▸ One")).toBe(false);
  });

  test("in a scrolled page, tab and shift+tab from the tree land on the first and last stop on screen", async () => {
    const filler = Array.from({ length: 10 }, (_, n) => `Filler ${n + 1}.`).join("\n\n");
    const body = [
      "::: details Above\n:::",
      filler,
      "::: details Mid one\n:::",
      "::: details Mid two\n:::",
      filler,
      "::: details Below\n:::",
    ].join("\n\n");
    const loaded = await docsProject({ pages: [{ name: "Long", body }] });
    const { setup, tab, press } = await mountDocs(mount, loaded, { height: 16 });
    const frame = () => setup.captureCharFrame();
    const at = lines(frame()).findIndex((line) => line.includes("▸ Above"));
    const column = columnOf(lines(frame())[at] ?? "", "▸ Above");
    for (let n = 0; n < 60 && !frame().includes("▸ Mid two"); n++) {
      await step(setup, () => setup.mockMouse.scroll(column, at, "down"));
    }
    expect(frame()).toContain("▸ Mid one");
    expect(frame()).not.toContain("▸ Above");
    expect(frame()).not.toContain("▸ Below");
    await tab();
    expect(focusedOn(setup, "▸ Mid one")).toBe(true);
    await press("TAB", { shift: true });
    expect(focusedOn(setup, "▸ Mid one")).toBe(false);
    await press("TAB", { shift: true });
    expect(focusedOn(setup, "▸ Mid two")).toBe(true);
    expect(frame()).not.toContain("▸ Above");
    expect(frame()).not.toContain("▸ Below");
  });

  test("a tab that comes before the page's body is read lands on its first stop once it is", async () => {
    const loaded = await docsProject({
      pages: [
        { name: "A plain", body: "Plain" },
        { name: "B stops", body: STOPS },
      ],
    });
    const { app, setup } = await mountDocs(mount, loaded);
    const stops = pageNamed(app, "B stops");
    let read: unknown = "not looked";
    await step(setup, () => {
      setup.mockInput.pressArrow("down");
      setup.mockInput.pressTab();
      read = app.getState().project?.bodies.get(stops.id);
    });
    expect(read).toBeUndefined();
    await until(setup, () => setup.captureCharFrame().includes("▸ One"));
    await step(setup);
    expect(focusedOn(setup, "▸ One")).toBe(true);
  });
});

const CHECKS = [
  "# Release",
  "",
  "::: tabs",
  "::: tab Notes",
  "Nothing yet.",
  ":::",
  "::: tab Checks",
  "> Before the release:",
  ">",
  "> - [x] Draft the plan",
  "> - [ ] Rehearse the rollback",
  ":::",
  ":::",
].join("\n");

interface ShownPage {
  readonly body: string;
  readonly etag: string;
}

describe("ticking a task on the Docs page", () => {
  /** The app over the page, with the reader's focus on the second task of the Checks tab. */
  async function onSecondTask() {
    const loaded = await docsProject({ pages: [{ name: "Release", body: CHECKS }] });
    const mounted = await mountDocs(mount, loaded, { width: 160 });
    const { tab, arrow } = mounted;
    await tab();
    expect(footerOf(mounted.setup.captureCharFrame())).toContain("Switch tab");
    await arrow("right");
    await tab();
    await tab();
    expect(stopBackground(mounted.setup, "□ Rehearse")).toBe(DARK.colours.selection);
    return { loaded, ...mounted };
  }

  test("a task in a list in a quote in a tab ticks: the body changes in that line alone", async () => {
    const { loaded, app, setup, enter } = await onSecondTask();
    const before = (await cliJson(loaded, ["page", "show", "Release"])) as ShownPage;
    await enter();
    const page = pageNamed(app, "Release");
    await until(setup, () => app.getState().project?.bodies.get(page.id)?.etag !== before.etag);
    const after = (await cliJson(loaded, ["page", "show", "Release"])) as ShownPage;
    const old = before.body.split("\n");
    const changed = after.body.split("\n");
    expect(changed.length).toBe(old.length);
    expect(changed.flatMap((line, index) => (line === old[index] ? [] : [index]))).toEqual([10]);
    expect(changed[10]).toBe("> - [x] Rehearse the rollback");
    expect(after.etag).not.toBe(before.etag);
    expect(readerRows(setup.captureCharFrame())).toContain("│ ▣ Rehearse the rollback");
    // The tab and the stop are where they were.
    expect(stopBackground(setup, "▣ Rehearse")).toBe(DARK.colours.selection);
  });

  test("after another process updates the page, a tick writes nothing and shows its body", async () => {
    const { loaded, app, setup, press } = await onSecondTask();
    const elsewhere = CHECKS.replace("Before the release:", "Changed elsewhere:");
    await runElsewhere(loaded, ["page", "update", "Release", "--body", elsewhere]);
    const written = (await cliJson(loaded, ["page", "show", "Release"])) as ShownPage;
    await press(" ");
    const frame = await until(setup, () => app.getState().notice !== null);
    expect(app.getState().notice).toBe(
      'page "Release" changed elsewhere and was read again; nothing was ticked',
    );
    const after = (await cliJson(loaded, ["page", "show", "Release"])) as ShownPage;
    expect(after).toEqual(written);
    expect(readerRows(frame)).toContain("│ Changed elsewhere:");
    expect(readerRows(frame)).toContain("│ □ Rehearse the rollback");
    const page = pageNamed(app, "Release");
    expect(app.getState().project?.bodies.get(page.id)).toEqual({
      etag: written.etag,
      body: elsewhere,
    });
  });

  test("two ticks sent back to back each land: both lines change", async () => {
    const { loaded, app, setup } = await onSecondTask();
    const page = pageNamed(app, "Release");
    const seen = app.getState().project?.bodies.get(page.id)?.etag ?? "";
    const first = app.actions.tickTask(page.id, 9, seen);
    const second = app.actions.tickTask(page.id, 10, seen);
    await step(setup, async () => {
      await Promise.all([first, second]);
    });
    const after = (await cliJson(loaded, ["page", "show", "Release"])) as ShownPage;
    const lines = after.body.split("\n");
    expect(lines.slice(9, 11)).toEqual(["> - [ ] Draft the plan", "> - [x] Rehearse the rollback"]);
    expect(app.getState().project?.bodies.get(page.id)).toEqual({
      etag: after.etag,
      body: after.body,
    });
    expect(app.getState().notice).toBeNull();
  });

  test("a tick queued behind one that conflicts writes nothing to the body read again", async () => {
    const { loaded, app, setup } = await onSecondTask();
    const page = pageNamed(app, "Release");
    const elsewhere = CHECKS.replace("Draft the plan", "Ship it").replace(
      "[ ] Rehearse the rollback",
      "[ ] Tell support",
    );
    await runElsewhere(loaded, ["page", "update", "Release", "--body", elsewhere]);
    const written = (await cliJson(loaded, ["page", "show", "Release"])) as ShownPage;
    const seen = app.getState().project?.bodies.get(page.id)?.etag ?? "";
    const first = app.actions.tickTask(page.id, 9, seen);
    const second = app.actions.tickTask(page.id, 10, seen);
    await step(setup, async () => {
      await Promise.all([first, second]);
    });
    expect(await first).toBeUndefined();
    expect(await second).toBeUndefined();
    expect(await cliJson(loaded, ["page", "show", "Release"])).toEqual(written);
    expect(app.getState().project?.bodies.get(page.id)).toEqual({
      etag: written.etag,
      body: elsewhere,
    });
    expect(app.getState().notice).toBe(
      'page "Release" changed elsewhere and was read again; nothing was ticked',
    );
    // A tick on the body now on screen writes.
    await step(setup, () => app.actions.tickTask(page.id, 10, written.etag));
    const ticked = (await cliJson(loaded, ["page", "show", "Release"])) as ShownPage;
    expect(ticked.body.split("\n")[10]).toBe("> - [x] Tell support");
  });

  test("a click on a task ticks it", async () => {
    const loaded = await docsProject({ pages: [{ name: "Tasks", body: "- [ ] Click me" }] });
    const { app, setup, click } = await mountDocs(mount, loaded);
    const page = pageNamed(app, "Tasks");
    await click("Click me");
    await until(
      setup,
      () => app.getState().project?.bodies.get(page.id)?.body === "- [x] Click me",
    );
    const shown = (await cliJson(loaded, ["page", "show", "Tasks"])) as ShownPage;
    expect(shown.body).toBe("- [x] Click me");
    expect(readerRows(setup.captureCharFrame())).toContain("▣ Click me");
  });
});
