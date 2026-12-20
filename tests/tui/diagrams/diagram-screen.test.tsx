import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { act } from "react";
import * as diagrams from "../../../src/core/markdown/diagram/diagram.ts";
import type { Scene } from "../../../src/core/markdown/diagram/scene.ts";
import { HACOPA } from "../../../src/core/themes/hacopa.ts";
import { deletePage, writePageBody } from "../../../src/service/pages.ts";
import { shownDiagram } from "../../../src/tui/diagrams/diagram-commands.ts";
import { usePageData } from "../../../src/tui/docs/reader-data.ts";
import type { AppStore, ProjectState } from "../../../src/tui/state/app-state.ts";
import {
  clampedPan,
  type DiagramViewState,
  focusedOn,
} from "../../../src/tui/state/diagram-view.ts";
import type { ReaderData } from "../../../src/tui/widgets/markdown/runs.ts";
import { ER_SAAS, SAMPLES } from "../../fixtures/diagrams/samples.ts";
import { footerOf } from "../commands/harness.tsx";
import { docsProject, mountDocs, pageNamed } from "../docs/helpers.tsx";
import { until } from "../frame.ts";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { closeHandles, type LoadedApp, screenKinds } from "../state/helpers.ts";
import { cellColours, columnOf, lines, lineWith, rowOf } from "../widgets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const fence = (source: string) => ["```mermaid", source, "```"].join("\n");

const FLOW = [
  "flowchart TD",
  "  a[Alpha] --> b[Beta]",
  "  a --> c[Gamma]",
  "  b --> d[Delta]",
].join("\n");

/** A flowchart, a kind that is not drawn, and a titled sequence diagram. */
const FLOWS = [
  "# Flows",
  fence(FLOW),
  fence("classDiagram\n  A <|-- B"),
  fence(["---", "title: Greeting", "---", "sequenceDiagram", "  Alice->>Bob: Hello"].join("\n")),
].join("\n\n");

const SIZE = { width: 80, height: 30 };

/** A flowchart with a line it does not read, and one with nothing to draw. */
const ROUGH = [
  "# Rough",
  fence(`${FLOW}\n  this is not flowchart`),
  fence("flowchart TD\n  this is not mermaid at all"),
].join("\n\n");

async function diagramsProject(): Promise<LoadedApp> {
  return docsProject({
    pages: [
      { name: "Flows", body: FLOWS },
      { name: "Big", body: fence(SAMPLES.flowchart) },
      { name: "Rough", body: ROUGH },
    ],
    startOnDocs: true,
  });
}

/** The app over the Docs page, with the page's diagram at `index` pushed and drawn. */
async function openDiagram(loaded: LoadedApp, page = "Flows", index = 0) {
  const mounted = await mountDocs(mount, loaded, SIZE);
  const { app } = loaded;
  const id = pageNamed(app, page).id;
  // The page's body is read once it is on show.
  await step(mounted.setup, () => app.actions.selectDoc({ kind: "page", id }));
  await step(mounted.setup, () => app.actions.pushDiagram(id, index));
  const frame = await step(mounted.setup);
  return { ...mounted, id, frame, screens: () => screenKinds(loaded) };
}

function shown(app: AppStore) {
  const found = shownDiagram(app);
  if (found === undefined) throw new Error("no diagram screen is on top");
  return found;
}

const focusOf = (app: AppStore) => shown(app).view.focus;

/** The line under the diagram's name and level: what the focus says about itself. */
function about(frame: string, name = "Flowchart"): string {
  const all = lines(frame);
  const at = all.findIndex((line, row) => row > 1 && line.trimStart().startsWith(name));
  return (all[at + 1] ?? "").trim();
}

/** The colour of the cell at that column of the first row holding `text`. */
function fgAt(setup: Mounted, text: string, column?: number): string {
  const frame = setup.captureCharFrame();
  const row = rowOf(frame, text);
  const x = column ?? columnOf(lineWith(frame, text), text);
  return cellColours(setup.captureSpans(), row)[x]?.fg ?? "";
}

/** The colour of the first `glyph` on the first line holding `text`, as the `▶` of the edge into Gamma. */
function glyphColour(setup: Mounted, glyph: string, text: string): string {
  return fgAt(setup, text, columnOf(lineWith(setup.captureCharFrame(), text), glyph));
}

/** Hands out the reader data a page's reader is given. */
function PageData(props: {
  app: AppStore;
  project: ProjectState;
  pageId: number;
  got: (data: ReaderData) => void;
}) {
  props.got(usePageData(props.app, props.project, props.pageId));
  return null;
}

describe("opening a diagram", () => {
  test("a click on a diagram in the page's reader opens it", async () => {
    const loaded = await diagramsProject();
    const { setup } = await mountDocs(mount, loaded, SIZE);
    const { app } = loaded;
    const id = pageNamed(app, "Flows").id;
    await step(setup, () => app.actions.selectDoc({ kind: "page", id }));
    const frame = await until(setup, () => setup.captureCharFrame().includes("Gamma"));
    expect(screenKinds(loaded)).toEqual(["docs"]);
    await step(setup, () =>
      setup.mockMouse.click(columnOf(lineWith(frame, "Gamma"), "Gamma"), rowOf(frame, "Gamma")),
    );
    await step(setup);
    expect(screenKinds(loaded)).toEqual(["docs", "diagram"]);
    expect(shown(app).view.focus).toBeNull();
  });

  test("a page's reader opens one by its index, named by its title, else its kind", async () => {
    const loaded = await diagramsProject();
    const { setup, id, screens } = await openDiagram(loaded);
    const project = loaded.app.getState().project as ProjectState;
    let data: ReaderData | undefined;
    await mount(
      <PageData app={loaded.app} project={project} pageId={id} got={(given) => (data = given)} />,
    );
    await step(setup, () => data?.openDiagram?.(2));
    const frame = await step(setup);
    expect(screens()).toEqual(["docs", "diagram", "diagram"]);
    expect(lines(frame)[2]).toContain("Greeting");
    expect(about(frame, "Greeting")).toBe("");
    expect(frame).toContain("Hello");
    expect(focusOf(loaded.app)).toBeNull();
  });

  test("an ER diagram opens with its entities and cardinality marks; a focused entity gives its attribute count", async () => {
    const schema = [
      "erDiagram",
      "  CUSTOMER ||--o{ ORDER : places",
      "  CUSTOMER {",
      "    uuid id PK",
      "    string email",
      "  }",
      "  ORDER {",
      "    uuid id PK",
      "  }",
    ].join("\n");
    const loaded = await docsProject({
      pages: [{ name: "Schema", body: fence(schema) }],
      startOnDocs: true,
    });
    const { arrow, frame } = await openDiagram(loaded, "Schema");
    expect(lines(frame)[2]).toContain("ER diagram");
    for (const text of ["CUSTOMER", "uuid    id     PK", "places", "╪", "○", "∧"]) {
      expect(frame).toContain(text);
    }
    const focused = await arrow("right");
    expect(focusOf(loaded.app)).toEqual({ box: "CUSTOMER" });
    expect(about(focused, "ER diagram")).toBe("CUSTOMER: 2 attributes");
  });

  test("a fence that is not drawn opens nothing, and the notice says so", async () => {
    const loaded = await diagramsProject();
    const { setup, id, screens } = await openDiagram(loaded);
    const frame = await step(setup, () => loaded.app.actions.pushDiagram(id, 1));
    expect(screens()).toEqual(["docs", "diagram"]);
    expect(frame).toContain('the diagram is gone from page "Flows"');
  });

  test("a fence of a kind drawn with nothing to draw opens nothing, and the notice says so", async () => {
    const loaded = await diagramsProject();
    const { setup, id, screens } = await openDiagram(loaded, "Rough");
    const frame = await step(setup, () => loaded.app.actions.pushDiagram(id, 1));
    expect(screens()).toEqual(["docs", "diagram"]);
    expect(frame).toContain('the diagram is gone from page "Rough"');
  });

  test("with nothing focused, the line under the name gives the lines it does not read", async () => {
    const loaded = await diagramsProject();
    const { frame } = await openDiagram(loaded, "Rough");
    expect(about(frame)).toBe("line 8: this line is not flowchart syntax hacopa reads");
  });
});

test("enter on a diagram's caption in the Docs page's reader opens that diagram", async () => {
  const loaded = await diagramsProject();
  const { app } = loaded;
  const docs = await mountDocs(mount, loaded, { width: 100, height: 50 });
  const { setup, tab, enter, pressEscape, click } = docs;
  await step(setup, () => app.actions.selectDoc({ kind: "page", id: pageNamed(app, "Flows").id }));
  // Tab moves from the tree to the page's first stop: the flowchart's caption.
  await tab();
  const flowchart = await enter();
  expect(screenKinds(loaded)).toEqual(["docs", "diagram"]);
  expect(shown(app).index).toBe(0);
  expect(lines(flowchart)[2]).toContain("Flowchart");
  await pressEscape();
  // The next stop is the sequence diagram's caption, past the class diagram drawn as code.
  await tab();
  await enter();
  expect(shown(app).index).toBe(2);
  await pressEscape();
  expect(screenKinds(loaded)).toEqual(["docs"]);
  // A click on a caption opens its diagram too.
  const clicked = await click("Greeting");
  expect(shown(app).index).toBe(2);
  expect(lines(clicked)[2]).toContain("Greeting");
});

describe("the focus", () => {
  test("the arrows focus boxes, and the focused box's edges are lit in their tokens", async () => {
    const loaded = await diagramsProject();
    const { setup, arrow, frame: start } = await openDiagram(loaded);
    expect(lines(start)[2]).toContain("Flowchart");
    expect(glyphColour(setup, "▶", "▶")).toBe(HACOPA.colours.mutedText);

    const alpha = await arrow("right");
    expect(focusOf(loaded.app)).toEqual({ box: "a" });
    expect(about(alpha)).toContain("Alpha");
    expect(alpha).toContain(" Alpha ┃");
    expect(glyphColour(setup, "┃", " Alpha ┃")).toBe(HACOPA.colours.focus);
    // Both edges out of Alpha in accent, the one out of Beta faded.
    expect(glyphColour(setup, "▶", "▶")).toBe(HACOPA.colours.accent);
    expect(fgAt(setup, "Delta")).toBe(HACOPA.colours.diagramFaded);

    const gamma = await arrow("down");
    expect(focusOf(loaded.app)).toEqual({ box: "c" });
    expect(about(gamma)).toContain("Gamma");
    // The edge into Gamma is in warning.
    expect(glyphColour(setup, "▶", "▶")).toBe(HACOPA.colours.warning);
    expect(glyphColour(setup, "┃", " Gamma ┃")).toBe(HACOPA.colours.focus);
  });

  test("a click focuses the box under it; a press and a release on two boxes do not", async () => {
    const loaded = await diagramsProject();
    const { setup, frame } = await openDiagram(loaded);
    const at = (text: string) => ({
      x: columnOf(lineWith(frame, text), text),
      y: rowOf(frame, text),
    });
    const beta = at("Beta");
    const delta = at("Delta");
    await step(setup, () => setup.mockMouse.pressDown(beta.x, beta.y));
    await step(setup, () => setup.mockMouse.release(delta.x, delta.y));
    expect(focusOf(loaded.app)).toBeNull();
    // A click on the empty right of the canvas focuses nothing.
    await step(setup, () => setup.mockMouse.click(70, delta.y));
    expect(focusOf(loaded.app)).toBeNull();
    const clicked = await step(setup, () => setup.mockMouse.click(delta.x, delta.y));
    expect(focusOf(loaded.app)).toEqual({ box: "d" });
    expect(about(clicked)).toContain("Delta");
  });

  test("escape clears the focus, then closes the screen", async () => {
    const loaded = await diagramsProject();
    const { arrow, pressEscape, screens } = await openDiagram(loaded);
    const focused = await arrow("right");
    expect(footerOf(focused)).toContain("esc Clear focus");
    const cleared = await pressEscape();
    expect(screens()).toEqual(["docs", "diagram"]);
    expect(focusOf(loaded.app)).toBeNull();
    expect(cleared).toContain(" Alpha │");
    expect(footerOf(cleared)).toContain("esc Back");
    await pressEscape();
    expect(screens()).toEqual(["docs"]);
  });

  test("a key reads the state as it runs, not as the last frame drew it", async () => {
    const loaded = await diagramsProject();
    const { app } = loaded;
    const { setup, arrow } = await openDiagram(loaded);
    await arrow("right");
    expect(focusOf(app)).toEqual({ box: "a" });
    // Focused on Delta and moved up from it before any frame shows Delta.
    await step(setup, () => {
      const now = shown(app);
      app.actions.setDiagramView(now.screen.id, focusedOn(now.scene, now.view, { box: "d" }));
      setup.mockInput.pressArrow("up");
    });
    expect(focusOf(app)).toEqual({ box: "b" });
    // Two arrows before a frame: the second moves on from the first.
    await step(setup, () => {
      setup.mockInput.pressArrow("down");
      setup.mockInput.pressArrow("down");
    });
    expect(focusOf(app)).toEqual({ box: "d" });
  });
});

describe("the pan", () => {
  /** The pan at the far end of the scene that way, for the canvas as last drawn. */
  function farPan(scene: Scene, view: DiagramViewState, to: number) {
    if (view.size === null) throw new Error("the canvas is not drawn");
    return clampedPan(scene, { left: to, top: to }, view.size);
  }

  test("shift and the arrows pan, and stop at the scene's edges", async () => {
    const loaded = await diagramsProject();
    const { app } = loaded;
    const { setup, frame: start } = await openDiagram(loaded, "Big");
    expect(start).toContain("Customer clicks Pay");
    expect(start).not.toContain("Order placed");
    const { scene, view } = shown(app);
    const end = farPan(scene, view, 10_000);
    const origin = farPan(scene, view, -10_000);
    expect(view).toMatchObject(origin);
    const shift = (direction: "up" | "down" | "left" | "right", times: number) =>
      step(setup, () => {
        for (let i = 0; i < times; i++) setup.mockInput.pressArrow(direction, { shift: true });
      });
    const bottom = await shift("down", 30);
    expect(shown(app).view).toMatchObject({ top: end.top, left: origin.left });
    expect(bottom).toContain("Order placed");
    expect(bottom).not.toContain("Customer clicks Pay");
    await shift("right", 30);
    expect(shown(app).view).toMatchObject(end);
    await shift("up", 30);
    await shift("left", 30);
    expect(shown(app).view).toMatchObject(origin);
    expect(await step(setup)).toContain("Customer clicks Pay");
    // Panning focuses nothing.
    expect(focusOf(app)).toBeNull();
  });

  test("the wheel pans by whole cells, summing a burst", async () => {
    const loaded = await diagramsProject();
    const { app } = loaded;
    const { setup, frame } = await openDiagram(loaded, "Big");
    const y = rowOf(frame, "Customer clicks Pay");
    const top = shown(app).view.top;
    await step(setup, async () => {
      for (let i = 0; i < 4; i++) await setup.mockMouse.scroll(20, y, "down");
    });
    expect(shown(app).view.top).toBe(top + 3);
    const left = shown(app).view.left;
    await step(setup, () => setup.mockMouse.scroll(20, y, "down", { modifiers: { shift: true } }));
    expect(shown(app).view.left).toBe(left + 2);
  });

  test("a focus out of sight is brought into it", async () => {
    const loaded = await diagramsProject();
    const { app } = loaded;
    const { setup } = await openDiagram(loaded, "Big");
    const { scene } = shown(app);
    const done = scene.boxes.find((box) => box.lines.some((line) => line.text === "Order placed"));
    if (done === undefined) throw new Error("no box for Order placed");
    const frame = await step(setup, () => {
      const now = shown(app);
      app.actions.setDiagramView(now.screen.id, focusedOn(now.scene, now.view, { box: done.id }));
    });
    expect(frame).toContain("┏━━━━━━━━━━━━━━┓");
    expect(frame).toContain("( Order placed )");
  });

  test("overflow arrows show only on sides where the canvas can still pan", async () => {
    const loaded = await diagramsProject();
    const { setup, frame: start } = await openDiagram(loaded, "Big");
    // At top-left of Big (91x69 in 80x30): right and bottom arrows show, left and top do not.
    expect(start).toContain("»");
    expect(start).toContain("⇓");
    expect(start).not.toContain("«");
    expect(start).not.toContain("⇑");
    expect(glyphColour(setup, "»", "»")).toBe(HACOPA.colours.accent);
    expect(glyphColour(setup, "⇓", "⇓")).toBe(HACOPA.colours.accent);

    // Panned partway right (by wheel, 2 cols) and down: all four arrows show.
    const y = rowOf(start, "Customer clicks Pay");
    const mid = await step(setup, async () => {
      setup.mockInput.pressArrow("down", { shift: true });
      await setup.mockMouse.scroll(20, y, "down", { modifiers: { shift: true } });
    });
    expect(mid).toContain("«");
    expect(mid).toContain("»");
    expect(mid).toContain("⇑");
    expect(mid).toContain("⇓");

    // Panned all the way to the far bottom-right: only left and top arrows show.
    const far = await step(setup, () => {
      for (let i = 0; i < 30; i++) {
        setup.mockInput.pressArrow("down", { shift: true });
        setup.mockInput.pressArrow("right", { shift: true });
      }
    });
    expect(far).toContain("«");
    expect(far).toContain("⇑");
    expect(far).not.toContain("»");
    expect(far).not.toContain("⇓");

    // A diagram that fits shows no overflow arrows.
    const small = await diagramsProject();
    const { frame: fits } = await openDiagram(small, "Flows");
    for (const arrow of ["«", "»", "⇑", "⇓"]) expect(fits).not.toContain(arrow);
  });
});

describe("zoom", () => {
  const SCHEMA = [
    "erDiagram",
    "  CUSTOMER ||--o{ ORDER : places",
    "  CUSTOMER {",
    "    uuid id PK",
    "    string email",
    "  }",
    "  ORDER {",
    "    uuid id PK",
    "  }",
  ].join("\n");

  /** The row with the diagram's name, and its level at the right. */
  const titleRow = (frame: string, name = "ER diagram") =>
    (lines(frame).find((line, row) => row > 1 && line.trimStart().startsWith(name)) ?? "").trim();

  async function openSchema() {
    const loaded = await docsProject({
      pages: [{ name: "Schema", body: fence(SCHEMA) }],
      startOnDocs: true,
    });
    return { loaded, ...(await openDiagram(loaded, "Schema")) };
  }

  test("opens in full detail, named at the right of the title row", async () => {
    const { frame } = await openSchema();
    expect(titleRow(frame)).toMatch(/^ER diagram +full$/);
    expect(frame).toContain("string  email");
  });

  test("- draws less, + more, each step named, and 0 goes back to the level that fits", async () => {
    const { loaded, press, arrow } = await openSchema();
    await arrow("right");
    const keys = await press("-");
    expect(titleRow(keys)).toMatch(/keys only$/);
    expect(keys).not.toContain("email");
    expect(keys).toContain("id  PK");
    expect(keys).toContain("places");
    const names = await press("-");
    expect(titleRow(names)).toMatch(/names only$/);
    for (const text of ["id", "places"]) expect(names).not.toContain(text);
    expect(names).toContain("CUSTOMER");
    // The focus carries across, and a relationship still says its label.
    expect(focusOf(loaded.app)).toEqual({ box: "CUSTOMER" });
    expect(about(names, "ER diagram")).toBe("CUSTOMER: 2 attributes");
    expect(shown(loaded.app).view.level).toBe("names");
    // Past the outermost level, - does nothing.
    await press("-");
    expect(shown(loaded.app).view.level).toBe("names");
    await press("+");
    const full = await press("=");
    expect(titleRow(full)).toMatch(/full$/);
    expect(full).toContain("string  email");
    await press("-");
    // The schema fits the screen in full.
    const fit = await press("0");
    expect(shown(loaded.app).view.level).toBeNull();
    expect(titleRow(fit)).toMatch(/full$/);
  });

  test("a diagram too large for the screen opens in full detail too, and 0 picks the level that fits", async () => {
    const loaded = await docsProject({
      pages: [{ name: "Saas", body: fence(ER_SAAS) }],
      startOnDocs: true,
    });
    const { frame, press } = await openDiagram(loaded, "Saas");
    expect(titleRow(frame, "Multi-tenant SaaS")).toMatch(/full$/);
    expect(titleRow(await press("0"), "Multi-tenant SaaS")).toMatch(/names only$/);
    expect(titleRow(await press("+"), "Multi-tenant SaaS")).toMatch(/keys only$/);
  });

  test("a focused relationship says its label at a level that draws none", async () => {
    const { loaded, setup, press } = await openSchema();
    await press("-");
    await press("-");
    const frame = await step(setup, () => {
      const now = shown(loaded.app);
      loaded.app.actions.setDiagramView(
        now.screen.id,
        focusedOn(now.scene, now.view, { edge: "edge:0" }),
      );
    });
    // Only the line under the name says it: the canvas draws no label.
    expect(frame.split("places")).toHaveLength(2);
    expect(about(frame, "ER diagram")).toBe("CUSTOMER places ORDER: exactly one to zero or more");
  });

  test("a mind map offers no zoom, and - does nothing", async () => {
    const loaded = await docsProject({
      pages: [{ name: "Map", body: fence(SAMPLES.mindmap) }],
      startOnDocs: true,
    });
    const { press, frame } = await openDiagram(loaded, "Map");
    expect(titleRow(frame, "Bookshop launch")).toBe("Bookshop launch");
    const after = await press("-");
    expect(after).toBe(frame);
  });
});

describe("the diagram source", () => {
  test("s shows the fence's source over the diagram, and s or escape hides it", async () => {
    const loaded = await diagramsProject();
    const { press, pressEscape, screens, setup } = await openDiagram(loaded);
    await press("s");
    // The overlay's reader fits its rows a frame after it is laid out.
    const source = await until(setup, () => setup.captureCharFrame().includes("· source"));
    expect(screens()).toEqual(["docs", "diagram", "diagram-source"]);
    expect(source).toContain("Flowchart · source");
    expect(source).toContain("a[Alpha] --> b[Beta]");
    expect(source).toContain("b --> d[Delta]");
    await press("s");
    expect(screens()).toEqual(["docs", "diagram"]);
    await press("s");
    await pressEscape();
    expect(screens()).toEqual(["docs", "diagram"]);
  });
});

describe("refresh", () => {
  test("draws the diagram as the page holds it now, keeping the focus", async () => {
    const loaded = await diagramsProject();
    const { arrow, refresh, id } = await openDiagram(loaded);
    await arrow("right");
    await writePageBody(loaded.handle, id, FLOWS.replace("a[Alpha]", "a[Apex]"));
    const frame = await refresh();
    expect(frame).toContain("Apex");
    expect(frame).not.toContain("Alpha");
    expect(focusOf(loaded.app)).toEqual({ box: "a" });
  });

  test("closes the screen when the page is deleted elsewhere, saying so", async () => {
    const loaded = await diagramsProject();
    const { refresh, screens, id, press } = await openDiagram(loaded);
    await press("s");
    await deletePage(loaded.handle, id);
    await refresh();
    expect(screens()).toEqual(["docs"]);
    expect(loaded.app.getState().notice).toBe('page "Flows" was deleted');
  });

  test("closes the screen when the page no longer holds the diagram, saying so", async () => {
    const loaded = await diagramsProject();
    const { refresh, screens, id, press } = await openDiagram(loaded, "Flows", 2);
    await press("s");
    // The sequence diagram is gone; the first two fences stay.
    await writePageBody(loaded.handle, id, FLOWS.slice(0, FLOWS.lastIndexOf("```mermaid")));
    await refresh();
    expect(screens()).toEqual(["docs"]);
    expect(loaded.app.getState().notice).toBe('the diagram is gone from page "Flows"');
  });
});

test("the state reads a page's body for a diagram opened while the page is not on show", async () => {
  const loaded = await diagramsProject();
  const { setup } = await mountDocs(mount, loaded, SIZE);
  const { app } = loaded;
  const flows = pageNamed(app, "Flows").id;
  await step(setup, () => app.actions.selectDoc({ kind: "page", id: flows }));
  const big = pageNamed(app, "Big").id;
  expect(app.getState().project?.bodies.has(big)).toBe(false);
  await act(async () => {
    app.actions.pushDiagram(big, 0);
  });
  await step(setup);
  const frame = await step(setup);
  expect(frame).toContain("Customer clicks Pay");
  expect(lines(frame)[2]).toContain("Checkout");
});

test("a page with many fences not drawn after the shown diagram parses it once, however it moves", async () => {
  const notDrawn = Array.from({ length: 20 }, (_, i) => fence(`classDiagram\n  A${i} <|-- B${i}`));
  const loaded = await docsProject({
    pages: [{ name: "Many", body: [fence(FLOW), ...notDrawn].join("\n\n") }],
    startOnDocs: true,
  });
  const { setup, arrow } = await openDiagram(loaded, "Many");
  const parses = spyOn(diagrams, "diagramOf");
  try {
    for (const direction of ["right", "down", "up", "left"] as const) await arrow(direction);
    await step(setup, () => setup.mockInput.pressArrow("down", { shift: true }));
    await step(setup);
    expect(focusOf(loaded.app)).not.toBeNull();
    expect(parses).toHaveBeenCalledTimes(0);
  } finally {
    parses.mockRestore();
  }
});

test("a diagram opened on a page deleted elsewhere, its body not read, closes saying so", async () => {
  const loaded = await diagramsProject();
  const { setup } = await mountDocs(mount, loaded, SIZE);
  const { app } = loaded;
  await step(setup, () => app.actions.selectDoc({ kind: "page", id: pageNamed(app, "Flows").id }));
  const big = pageNamed(app, "Big").id;
  await deletePage(loaded.handle, big);
  await step(setup, () => app.actions.pushDiagram(big, 0));
  await until(setup, () => screenKinds(loaded).at(-1) !== "diagram");
  expect(screenKinds(loaded)).toEqual(["docs"]);
  expect(app.getState().notice).toBe('page "Big" was deleted');
});

describe("a mind map", () => {
  const SMALL = [
    "mindmap",
    "  root((Launch))",
    "    Catalogue",
    "      Search",
    "      Reviews",
    "    Payments",
    "      Refunds",
    "    Delivery",
    "      Couriers",
    "        Same day",
    "        Next day",
  ].join("\n");

  async function openMap(source: string, size = { width: 100, height: 30 }) {
    const loaded = await docsProject({
      pages: [{ name: "Map", body: fence(source) }],
      startOnDocs: true,
    });
    const mounted = await mountDocs(mount, loaded, size);
    const { app } = loaded;
    const id = pageNamed(app, "Map").id;
    await step(mounted.setup, () => app.actions.selectDoc({ kind: "page", id }));
    await step(mounted.setup, () => app.actions.pushDiagram(id, 0));
    const frame = await step(mounted.setup);
    /** Where a label is drawn in a frame: its row and column. */
    const at = (text: string, of = mounted.setup.captureCharFrame()) => ({
      x: columnOf(lineWith(of, text), text),
      y: rowOf(of, text),
    });
    return { ...mounted, loaded, app, frame, at };
  }

  test("opens with every node; enter collapses the focused node, which shows how many it hides, and expands it", async () => {
    const { app, frame, at, setup, enter, press } = await openMap(SMALL);
    for (const name of ["Launch", "Catalogue", "Search", "Same day"]) expect(frame).toContain(name);
    expect(footerOf(frame)).not.toContain("Toggle");
    await step(setup, () => setup.mockMouse.click(at("Delivery").x, at("Delivery").y));
    expect(focusOf(app)).toEqual({ box: "n6" });
    expect(footerOf(setup.captureCharFrame())).toContain("Toggle");

    const collapsed = await enter();
    expect(focusOf(app)).toEqual({ box: "n6" });
    expect(shown(app).view.collapsed).toEqual(new Set(["n6"]));
    for (const name of ["Couriers", "Same day", "Next day"]) expect(collapsed).not.toContain(name);
    expect(collapsed).toContain("+3 ┃ Delivery");
    expect(about(collapsed, "Mind map")).toBe("Delivery · under Launch · 3 hidden");

    const expanded = await press(" ");
    expect(shown(app).view.collapsed.size).toBe(0);
    expect(expanded).toContain("Same day");
    expect(about(expanded, "Mind map")).toBe("Delivery · under Launch · 1 child");
  });

  test("a leaf offers no toggle, and enter on it does nothing", async () => {
    const { app, at, setup, enter } = await openMap(SMALL);
    await step(setup, () => setup.mockMouse.click(at("Refunds").x, at("Refunds").y));
    expect(footerOf(setup.captureCharFrame())).not.toContain("Toggle");
    await enter();
    expect(shown(app).view.collapsed.size).toBe(0);
  });

  test("the toggled node stays where it was on screen", async () => {
    const { app, at, setup, enter, arrow } = await openMap(SAMPLES.mindmap, {
      width: 80,
      height: 20,
    });
    // Payments is on the right, out of sight until focused.
    await step(setup, () => {
      const { screen, scene, view } = shown(app);
      app.actions.setDiagramView(screen.id, focusedOn(scene, view, { box: "n7" }));
    });
    const before = at("Payments", await step(setup));
    expect(focusOf(app)).toEqual({ box: "n7" });
    const after = at("Payments", await enter());
    expect(shown(app).view.collapsed).toEqual(new Set(["n7"]));
    expect(after).toEqual(before);
    expect(setup.captureCharFrame()).toContain("Payments ┃ +3");
    await arrow("down");
    expect(focusOf(app)).not.toEqual({ box: "n7" });
  });

  test("c collapses every branch, keeping the root and its first-level branches, and e expands them all", async () => {
    const { app, at, setup, press, enter, frame } = await openMap(SMALL);
    expect(footerOf(frame)).toContain("c Collapse all");
    expect(footerOf(frame)).not.toContain("Expand all");
    // A focus under a branch moves to the branch.
    await step(setup, () => setup.mockMouse.click(at("Same day").x, at("Same day").y));
    expect(focusOf(app)).toEqual({ box: "n8" });

    const folded = await press("c");
    expect(shown(app).view.collapsed).toEqual(new Set(["n1", "n4", "n6", "n7"]));
    expect(focusOf(app)).toEqual({ box: "n6" });
    for (const name of ["Launch", "Catalogue", "Payments", "Delivery"]) {
      expect(folded).toContain(name);
    }
    for (const name of ["Search", "Refunds", "Couriers"]) expect(folded).not.toContain(name);
    for (const marker of ["+2", "+1", "+3"]) expect(folded).toContain(marker);
    expect(footerOf(folded)).toContain("e Expand all");
    expect(footerOf(folded)).not.toContain("Collapse all");

    // One branch opened shows its children, each collapsed in turn.
    const opened = await enter();
    expect(opened).toContain("Couriers");
    expect(opened).not.toContain("Same day");
    expect(opened).toContain("+2");

    const all = await press("e");
    expect(shown(app).view.collapsed.size).toBe(0);
    expect(focusOf(app)).toEqual({ box: "n6" });
    expect(all).toContain("Same day");
    expect(shown(app).scene).toBe(shown(app).drawn.scene);
  });

  test("a click on a marker expands its node; a click on the focused node toggles it", async () => {
    const { app, at, setup, press } = await openMap(SMALL);
    const folded = await press("c");
    const marker = at("+3", folded);
    await step(setup, () => setup.mockMouse.click(marker.x + 1, marker.y));
    const opened = await step(setup);
    expect(opened).toContain("Couriers");
    expect(focusOf(app)).toEqual({ box: "n6" });

    // A first click focuses Catalogue; a second collapses... it is collapsed, so it expands.
    const catalogue = at("Catalogue", opened);
    await step(setup, () => setup.mockMouse.click(catalogue.x, catalogue.y));
    expect(focusOf(app)).toEqual({ box: "n1" });
    expect(setup.captureCharFrame()).not.toContain("Search");
    await step(setup, () => setup.mockMouse.click(catalogue.x, catalogue.y));
    const again = await step(setup);
    expect(again).toContain("Search");
    expect(focusOf(app)).toEqual({ box: "n1" });
  });

  test("the collapsed nodes are kept on the screen only: a diagram opened again starts open", async () => {
    const { app, press, pressEscape, loaded } = await openMap(SMALL);
    await press("c");
    expect(shown(app).view.collapsed.size).toBe(4);
    await pressEscape();
    expect(screenKinds(loaded)).toEqual(["docs"]);
    await act(async () => {
      app.actions.pushDiagram(pageNamed(app, "Map").id, 0);
    });
    expect(shown(app).view.collapsed.size).toBe(0);
  });
});

test("another kind's view offers no collapse, and enter does nothing", async () => {
  const loaded = await diagramsProject();
  const { arrow, enter, press, frame } = await openDiagram(loaded);
  expect(footerOf(frame)).not.toContain("Collapse all");
  const focused = await arrow("right");
  expect(footerOf(focused)).not.toContain("Toggle");
  await enter();
  await press("c");
  await press("e");
  expect(shown(loaded.app).view.collapsed.size).toBe(0);
  expect(focusOf(loaded.app)).toEqual({ box: "a" });
});
