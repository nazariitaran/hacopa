import { afterEach, describe, expect, test } from "bun:test";
import { toggleTask } from "../../../src/core/markdown/segments.ts";
import { DARK } from "../../../src/core/themes/dark.ts";
import type {
  BlockView,
  BlockViews,
  MarkdownStops,
} from "../../../src/tui/widgets/markdown/runs.ts";
import { BLOCK_VIEWS, MARKDOWN_STOPS } from "../../../src/tui/widgets/markdown/views.ts";
import { footerOf } from "../commands/harness.tsx";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { closeHandles } from "../state/helpers.ts";
import { cliJson, until } from "../tickets/helpers.tsx";
import { cellColours, columnOf, lines, rowOf } from "../widgets/helpers.tsx";
import { docsProject, mountDocs, pageNamed, selectedDoc } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const LONG = Array.from({ length: 60 }, (_, n) => `- Item ${n + 1}`).join("\n");

/** The rows of the reader beside the tree: what is right of the tree's border. */
function readerRows(frame: string): string[] {
  return lines(frame)
    .filter((line) => line.includes("││"))
    .map((line) => line.slice(line.indexOf("││") + 2).replace(/[│ ]+$/, ""));
}

/** A `::: callout <title>` whose title line is a stop that `enter` acts on, the test's own block. */
const CALLOUT: BlockView = {
  layout(node) {
    const to = 2 + Bun.stringWidth(node.title);
    return {
      lines: [{ runs: [{ text: `> ${node.title}`, style: { fg: "accent" } }] }],
      stops: [{ key: node.id, line: 0, height: 1, from: 0, to, actions: { act: () => true } }],
    };
  },
};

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

// Each test registers its own blocks as a block's task would, by adding entries, and removes them.
const views = BLOCK_VIEWS as { [name: string]: BlockView | undefined } & BlockViews;
const markdownStops = MARKDOWN_STOPS as { -readonly [K in keyof MarkdownStops]: MarkdownStops[K] };

describe("the reader on the Docs page", () => {
  afterEach(() => {
    delete views.callout;
    delete views.progress;
    delete markdownStops.task;
  });

  test("draws the selected page from its markdown, under its name", async () => {
    const loaded = await docsProject({
      pages: [{ name: "Guide", body: "# Setting up\n\nRun **this** first.\n\n- one\n- two" }],
    });
    const { setup } = await mountDocs(mount, loaded);
    const rows = readerRows(setup.captureCharFrame());
    expect(rows.slice(0, 7)).toEqual([
      "Guide",
      "Setting up",
      "",
      "Run this first.",
      "",
      "• one",
      "• two",
    ]);
  });

  test("scroll, cover the reader with another page, come back: the same lines are on screen", async () => {
    const loaded = await docsProject({ pages: [{ name: "Long", body: LONG }] });
    const { app, setup, tab, arrow } = await mountDocs(mount, loaded, { height: 16 });
    await tab();
    for (let n = 0; n < 7; n++) await arrow("down");
    const scrolled = setup.captureCharFrame();
    expect(readerRows(scrolled)[1]).toBe("• Item 8");
    await step(setup, () => app.actions.pushScreen("settings"));
    expect(setup.captureCharFrame()).not.toContain("Item 8");
    await step(setup, () => app.actions.popScreen());
    await step(setup);
    expect(readerRows(setup.captureCharFrame())).toEqual(readerRows(scrolled));
  });

  test("tab walks the reader's stops on screen, then focus goes back to the tree", async () => {
    views.callout = CALLOUT;
    const body = "::: callout One\n:::\n\n::: callout Two\n:::";
    const loaded = await docsProject({ pages: [{ name: "A stops", body }, { name: "B next" }] });
    const { app, setup, tab, arrow } = await mountDocs(mount, loaded);
    const stops = { kind: "page" as const, id: pageNamed(app, "A stops").id };
    await tab();
    await tab();
    expect(stopBackground(setup, "> One")).toBe(DARK.colours.selection);
    await tab();
    expect(stopBackground(setup, "> One")).toBe(DARK.colours.background);
    expect(stopBackground(setup, "> Two")).toBe(DARK.colours.selection);
    // Still on the page: the tree has not moved.
    await arrow("down");
    expect(selectedDoc(app)).toEqual(stops);
    await tab();
    expect(stopBackground(setup, "> Two")).toBe(DARK.colours.background);
    await arrow("down");
    expect(selectedDoc(app)).toEqual({ kind: "page", id: pageNamed(app, "B next").id });
  });

  test("the footer follows the reader's stops as they come on screen and take focus", async () => {
    views.callout = CALLOUT;
    const body = "Some text first.\n\n::: callout One\n:::\n\n::: callout Two\n:::";
    const loaded = await docsProject({ pages: [{ name: "A stops", body }] });
    const { setup, tab } = await mountDocs(mount, loaded, { width: 120 });
    const footer = () => footerOf(setup.captureCharFrame());
    expect(footer()).toContain("tab Switch");
    await tab();
    expect(footer()).toContain("tab Next");
    expect(footer()).not.toContain("enter Act");
    await tab();
    expect(footer()).toContain("tab Next");
    expect(footer()).toContain("enter Act");
    await tab();
    // On the last stop, tab goes back to the tree.
    expect(footer()).toContain("tab Switch");
    expect(footer()).toContain("enter Act");
    await tab();
    expect(footer()).not.toContain("enter Act");
    expect(footer()).toContain("tab Switch");
  });

  test("a block view reads the app's data, and a task item becomes a stop that writes the page", async () => {
    views.progress = PAGE_COUNT;
    markdownStops.task = (item, context) => ({
      act: () => {
        const { body, save } = context.data;
        const source = body?.()?.body;
        if (save === undefined || source === undefined || source === null) return false;
        void save(toggleTask(source, item.taskLine));
      },
    });
    const body = "::progress\n\n- [ ] Ship it\n- plain item";
    const loaded = await docsProject({ pages: [{ name: "A tasks", body }, { name: "B other" }] });
    const { app, setup, tab, enter } = await mountDocs(mount, loaded);
    expect(readerRows(setup.captureCharFrame()).slice(1, 5)).toEqual([
      "2 pages here",
      "",
      "□ Ship it",
      "• plain item",
    ]);
    await tab();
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
    expect(readerRows(setup.captureCharFrame())[3]).toBe("▣ Ship it");
  });

  test("the doc screen draws the page in the reader", async () => {
    const loaded = await docsProject({
      pages: [{ name: "Guide", body: "# Setting up\n\n> quoted" }],
    });
    const { app, enter, setup } = await mountDocs(mount, loaded, { width: 60, height: 16 });
    await enter();
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["docs", "doc"]);
    const frame = setup.captureCharFrame();
    expect(frame).toContain("│Guide ");
    expect(frame).toContain("│Setting up ");
    expect(frame).toContain("││ quoted ");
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
