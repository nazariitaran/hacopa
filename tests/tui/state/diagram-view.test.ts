import { describe, expect, test } from "bun:test";
import type { Scene } from "../../../src/core/diagram/scene.ts";
import {
  clampedPan,
  clearedFocus,
  type DiagramViewState,
  diagramName,
  diagramViewStart,
  drawnDiagram,
  focusDetail,
  focusedOn,
  focusUnder,
  highlightShown,
  movedFocus,
  pageFences,
  panned,
  shownFocus,
  sized,
  steppedDiagram,
  wheeled,
} from "../../../src/tui/state/diagram-view.ts";
import { SAMPLES } from "../../fixtures/diagrams/samples.ts";

const fence = (source: string) => ["```mermaid", source, "```"].join("\n");

const FLOW = [
  "flowchart TD",
  "  a[Alpha] --> b[Beta]",
  "  a --> c[Gamma]",
  "  b --> d[Delta]",
].join("\n");
const CHAT = ["sequenceDiagram", "  Alice->>Bob: Hello", "  Bob-->>Alice: Hi back"].join("\n");

/** A flowchart, a kind that is not drawn, and a sequence diagram titled in front matter. */
const PAGE = [
  "# Flows",
  fence(FLOW),
  fence("classDiagram\n  A <|-- B"),
  fence(["---", "title: Greeting", "---", CHAT].join("\n")),
].join("\n\n");

function sceneAt(body: string, index: number): Scene {
  const drawn = drawnDiagram(body, index);
  if (drawn === undefined) throw new Error(`no diagram is drawn at ${index}`);
  return drawn.scene;
}

function view(scene: Scene, width: number, height: number): DiagramViewState {
  return sized(scene, diagramViewStart(), { width, height });
}

const focusedBox = (state: DiagramViewState) =>
  state.focus !== null && "box" in state.focus ? state.focus.box : null;
const focusedEdge = (scene: Scene, state: DiagramViewState) =>
  state.focus !== null && "edge" in state.focus
    ? (scene.edges.find(
        (edge) => state.focus !== null && "edge" in state.focus && edge.id === state.focus.edge,
      ) ?? null)
    : null;

describe("a page's diagrams", () => {
  test("are numbered over every mermaid fence; one of a kind not drawn has none", () => {
    expect(pageFences(PAGE)).toHaveLength(3);
    expect(drawnDiagram(PAGE, 0)?.name).toBe("Flowchart");
    expect(drawnDiagram(PAGE, 1)).toBeUndefined();
    expect(drawnDiagram(PAGE, 2)?.name).toBe("Greeting");
    expect(drawnDiagram(PAGE, 3)).toBeUndefined();
    expect(drawnDiagram(null, 0)).toBeUndefined();
  });

  test("a title of nothing but escape and control sequences gives the kind's name", () => {
    const drawn = drawnDiagram(PAGE, 2);
    if (drawn === undefined) throw new Error("no diagram is drawn at 2");
    expect(diagramName({ ...drawn.diagram, title: "\x1b[31m\x07 \x1b]0;x\x07" })).toBe(
      "Sequence diagram",
    );
    expect(diagramName({ ...drawn.diagram, title: "\x1b[31mGreeting" })).toBe("Greeting");
  });

  test("next and previous skip a fence that is not drawn, and stop at the ends", () => {
    expect(steppedDiagram(PAGE, 0, 1)).toBe(2);
    expect(steppedDiagram(PAGE, 2, -1)).toBe(0);
    expect(steppedDiagram(PAGE, 2, 1)).toBeNull();
    expect(steppedDiagram(PAGE, 0, -1)).toBeNull();
  });

  test("the same body, read again as a new string, gives the same scene and highlights", () => {
    const again = `${PAGE} `.slice(0, -1);
    const scene = sceneAt(PAGE, 0);
    expect(sceneAt(again, 0)).toBe(scene);
    const focused = focusedOn(scene, view(scene, 80, 20), { box: "a" });
    expect(highlightShown(scene, focused)).toBe(highlightShown(sceneAt(again, 0), focused));
  });
});

describe("the focus", () => {
  test("the first arrow focuses the first box; the next ones its neighbours", () => {
    const scene = sceneAt(PAGE, 0);
    const first = movedFocus(scene, view(scene, 80, 20), "right");
    expect(focusedBox(first)).toBe("a");
    expect(focusedBox(movedFocus(scene, first, "down"))).not.toBe("a");
    // Nothing lies above the first box: the view stays as it was.
    expect(movedFocus(scene, first, "up")).toBe(first);
  });

  test("from an edge, an arrow goes to its end that way", () => {
    const scene = sceneAt(PAGE, 0);
    const edge = scene.edges.find((each) => each.from === "b" && each.to === "d");
    if (edge === undefined) throw new Error("no edge from b to d");
    const on = focusedOn(scene, view(scene, 80, 20), { edge: edge.id });
    expect(focusedBox(movedFocus(scene, on, "down"))).toBe("d");
    expect(focusedBox(movedFocus(scene, on, "up"))).toBe("b");
  });

  test("in a sequence diagram up and down walk the messages, left and right the participants", () => {
    const scene = sceneAt(PAGE, 2);
    const start = view(scene, 80, 20);
    const hello = movedFocus(scene, start, "down");
    expect(focusedEdge(scene, hello)?.detail).toBe("Alice → Bob: Hello");
    const back = movedFocus(scene, hello, "down");
    expect(focusedEdge(scene, back)?.detail).toBe("Bob → Alice: Hi back");
    expect(movedFocus(scene, back, "down")).toBe(back);
    expect(focusedEdge(scene, movedFocus(scene, back, "up"))?.detail).toBe("Alice → Bob: Hello");
    // Left from Hello is Alice, at its left end; right of Alice is Bob.
    const alice = movedFocus(scene, hello, "left");
    expect(focusDetail(scene, alice)).toBe("participant Alice");
    expect(focusDetail(scene, movedFocus(scene, alice, "right"))).toBe("participant Bob");
  });

  test("a focus the scene no longer holds counts as none, and clearing drops it", () => {
    const scene = sceneAt(PAGE, 0);
    const gone = { ...view(scene, 80, 20), focus: { box: "nowhere" } };
    expect(shownFocus(scene, gone)).toBeNull();
    expect(focusDetail(scene, gone)).toBeNull();
    const on = focusedOn(scene, view(scene, 80, 20), { box: "a" });
    expect(focusDetail(scene, on)).toContain("Alpha");
    expect(clearedFocus(on).focus).toBeNull();
    const none = clearedFocus(on);
    expect(clearedFocus(none)).toBe(none);
  });

  test("a focus out of sight pans to it", () => {
    const scene = sceneAt(fence(SAMPLES.flowchart), 0);
    const small = view(scene, 30, 10);
    const last = scene.boxes.filter((box) => box.selectable).at(-1);
    if (last === undefined) throw new Error("no box");
    const on = focusedOn(scene, small, { box: last.id });
    expect(on.top).toBeGreaterThan(small.top);
    expect(last.y).toBeGreaterThanOrEqual(on.top);
    expect(last.y + last.h).toBeLessThanOrEqual(on.top + 10);
  });

  test("a participant comes into sight sideways only: it stays on the top rows", () => {
    const scene = sceneAt(fence(SAMPLES.sequence), 0);
    const down = panned(scene, view(scene, 40, 20), 0, 30);
    expect(down.top).toBe(30);
    const last = scene.boxes.filter((box) => box.selectable && box.sticky === true).at(-1);
    if (last === undefined) throw new Error("no participant");
    const on = focusedOn(scene, down, { box: last.id });
    expect(on.top).toBe(30);
    expect(on.left).toBeGreaterThan(0);
  });
});

describe("the pan", () => {
  test("stays inside the part of the scene anything is drawn in", () => {
    const scene = sceneAt(fence(SAMPLES.flowchart), 0);
    const start = view(scene, 30, 10);
    const far = panned(scene, start, 1000, 1000);
    const back = panned(scene, far, -1000, -1000);
    expect(back).toMatchObject({ left: start.left, top: start.top });
    expect(far.left).toBeGreaterThan(start.left);
    expect(panned(scene, far, 5, 5)).toBe(far);
    // A view larger than the scene pans nowhere.
    const large = view(scene, 400, 200);
    expect(panned(scene, large, 10, 10)).toBe(large);
    expect(clampedPan(scene, { left: -50, top: -50 }, { width: 30, height: 10 })).toEqual({
      left: start.left,
      top: start.top,
    });
  });

  test("the wheel sums its parts of a cell and pans by the whole ones", () => {
    const scene = sceneAt(fence(SAMPLES.flowchart), 0);
    let state = view(scene, 30, 10);
    const top = state.top;
    for (let i = 0; i < 3; i++) state = wheeled(scene, state, "down", false);
    expect(state.top).toBe(top + 2);
    state = wheeled(scene, state, "down", false);
    expect(state.top).toBe(top + 3);
    const left = state.left;
    state = wheeled(scene, state, "down", true);
    expect(state.left).toBe(left + 2);
  });

  test("a pan kept for a larger scene is clamped as it is drawn", () => {
    const scene = sceneAt(PAGE, 0);
    const stale = { ...view(scene, 20, 5), left: 500, top: 500 };
    const drawn = sized(scene, stale, { width: 20, height: 5 });
    expect(drawn.left).toBeLessThan(500);
    expect(drawn.top).toBeLessThan(500);
  });
});

describe("what lies under a cell", () => {
  test("a box, else an edge, else nothing", () => {
    const scene = sceneAt(PAGE, 0);
    const state = view(scene, 80, 20);
    const alpha = scene.boxes.find((box) => box.id === "a");
    if (alpha === undefined) throw new Error("no box a");
    const x = alpha.x + 1 - state.left;
    const y = alpha.y + 1 - state.top;
    expect(focusUnder(scene, state, x, y)).toEqual({ box: "a" });
    const edge = scene.edges.find((each) => each.from === "b" && each.to === "d");
    if (edge === undefined) throw new Error("no edge from b to d");
    const [cx, cy] = edge.cells[1] ?? [-1, -1];
    expect(focusUnder(scene, state, cx - state.left, cy - state.top)).toEqual({ edge: edge.id });
    expect(focusUnder(scene, state, 79, 19)).toBeNull();
  });

  test("on a sequence diagram panned down, the top rows are its participants", () => {
    const scene = sceneAt(fence(SAMPLES.sequence), 0);
    const down = panned(scene, view(scene, 200, 20), 0, 30);
    const first = scene.boxes.find((box) => box.sticky === true);
    if (first === undefined) throw new Error("no participant");
    expect(focusUnder(scene, down, first.x + 1 - down.left, 1)).toEqual({ box: first.id });
  });
});
