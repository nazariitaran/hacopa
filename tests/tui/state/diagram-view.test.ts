import { describe, expect, test } from "bun:test";
import { focusRect, type Scene } from "../../../src/core/markdown/diagram/scene.ts";
import {
  canExpandAll,
  canZoom,
  clampedPan,
  clearedFocus,
  collapsedAll,
  type DiagramViewState,
  type DrawnDiagram,
  diagramName,
  diagramViewStart,
  drawnDiagram,
  fitted,
  focusDetail,
  focusedOn,
  focusUnder,
  highlightShown,
  levelDiagram,
  levelShown,
  movedFocus,
  pageFences,
  panned,
  shownFocus,
  sized,
  viewScene,
  wheeled,
  zoomed,
  zoomLevels,
} from "../../../src/tui/state/diagram-view.ts";
import { ER_SAAS, SAMPLES } from "../../fixtures/diagrams/samples.ts";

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

/** A labelled message well below a sequence diagram's participants. */
function laterMessage(scene: Scene) {
  const message = scene.edges.find(
    (edge) => edge.selectable && edge.label !== undefined && edge.label.y > scene.stickyTop + 10,
  );
  if (message === undefined) throw new Error("no message far enough down");
  return message;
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

  test("a fence of a drawn kind with nothing to draw is not drawn", () => {
    const body = [
      fence(FLOW),
      fence("flowchart TD\n  this is not flowchart"),
      fence("sequenceDiagram\n  junk"),
      fence(CHAT),
    ].join("\n\n");
    expect(pageFences(body)).toHaveLength(4);
    expect(drawnDiagram(body, 1)).toBeUndefined();
    expect(drawnDiagram(body, 2)).toBeUndefined();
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

  test("on a sequence diagram panned down, a message under the divider comes into sight", () => {
    const scene = sceneAt(fence(SAMPLES.sequence), 0);
    const message = laterMessage(scene);
    const rect = focusRect(scene, { edge: message.id });
    if (rect === null) throw new Error("no rectangle");
    // The message's top row is on the divider's row.
    const hidden = panned(scene, view(scene, 200, 20), 0, rect.y - scene.stickyTop);
    expect(hidden.top).toBe(rect.y - scene.stickyTop);
    const on = focusedOn(scene, hidden, { edge: message.id });
    expect(rect.y).toBeGreaterThan(on.top + scene.stickyTop);
  });

  test("on a sequence diagram, a message that just fits under the divider lands below it", () => {
    const scene = sceneAt(fence(SAMPLES.sequence), 0);
    const message = laterMessage(scene);
    const rect = focusRect(scene, { edge: message.id });
    if (rect === null) throw new Error("no rectangle");
    const height = scene.stickyTop + 1 + rect.h;
    const on = focusedOn(scene, view(scene, 200, height), { edge: message.id });
    expect(on.top).toBeGreaterThan(0);
    expect(rect.y).toBe(on.top + scene.stickyTop + 1);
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

  test("on a sequence diagram panned down, the divider under the participants is nothing", () => {
    const scene = sceneAt(fence(SAMPLES.sequence), 0);
    const message = laterMessage(scene);
    const label = message.label;
    if (label === undefined) throw new Error("no label");
    const start = view(scene, 200, 20);
    const at = (top: number) => {
      const state = panned(scene, start, 0, top);
      expect(state.top).toBe(top);
      return focusUnder(scene, state, label.x + 1 - state.left, label.y - top);
    };
    expect(at(label.y - scene.stickyTop - 1)).toEqual({ edge: message.id });
    expect(at(label.y - scene.stickyTop)).toBeNull();
  });

  test("an overflow cue cell finds nothing under it, and focusing a box under a cue brings it clear", () => {
    const scene = sceneAt(fence(SAMPLES.flowchart), 0);
    const size = { width: 30, height: 12 };
    const start = view(scene, size.width, size.height);
    const box = scene.boxes.find(
      (each) =>
        each.selectable &&
        each.x >= start.left + 5 &&
        each.x + each.w >= start.left + size.width &&
        each.x + each.w + 5 < scene.width &&
        each.y >= start.top + 5 &&
        each.y + each.h >= start.top + size.height &&
        each.y + each.h + 5 < scene.height,
    );
    if (box === undefined) throw new Error("no interior box");
    const panTo = (left: number, top: number) =>
      panned(scene, start, left - start.left, top - start.top);

    // Top cue (row 0) covers the box's top row; row 1 still hits the box; focusing clears the cue.
    const underTop = panTo(box.x - 5, box.y);
    expect(underTop.top).toBe(box.y);
    expect(focusUnder(scene, underTop, box.x + 1 - underTop.left, 0)).toBeNull();
    expect(focusUnder(scene, underTop, box.x + 1 - underTop.left, 1)).toEqual({ box: box.id });
    expect(box.y).toBeGreaterThan(focusedOn(scene, underTop, { box: box.id }).top);

    // Bottom cue (row height - 1) covers the box's bottom row.
    const underBottom = panTo(box.x - 5, box.y + box.h - size.height);
    expect(underBottom.top).toBe(box.y + box.h - size.height);
    expect(
      focusUnder(scene, underBottom, box.x + 1 - underBottom.left, size.height - 1),
    ).toBeNull();
    expect(focusUnder(scene, underBottom, box.x + 1 - underBottom.left, size.height - 2)).toEqual({
      box: box.id,
    });
    expect(box.y + box.h).toBeLessThan(
      focusedOn(scene, underBottom, { box: box.id }).top + size.height,
    );

    // Left cue (col 0) covers the box's left border.
    const underLeft = panTo(box.x, box.y - 4);
    expect(underLeft.left).toBe(box.x);
    expect(focusUnder(scene, underLeft, 0, box.y + 1 - underLeft.top)).toBeNull();
    expect(focusUnder(scene, underLeft, 1, box.y + 1 - underLeft.top)).toEqual({ box: box.id });
    expect(box.x).toBeGreaterThan(focusedOn(scene, underLeft, { box: box.id }).left);

    // Right cue (col width - 1) covers the box's right border.
    const underRight = panTo(box.x + box.w - size.width, box.y - 4);
    expect(underRight.left).toBe(box.x + box.w - size.width);
    expect(focusUnder(scene, underRight, size.width - 1, box.y + 1 - underRight.top)).toBeNull();
    expect(focusUnder(scene, underRight, size.width - 2, box.y + 1 - underRight.top)).toEqual({
      box: box.id,
    });
    expect(box.x + box.w).toBeLessThan(
      focusedOn(scene, underRight, { box: box.id }).left + size.width,
    );

    // A sticky participant clipped by a side cue is blocked on the cue column and hit beside it.
    const seq = sceneAt(fence(SAMPLES.sequence), 0);
    const participant = seq.boxes.find((each) => each.sticky === true && each.x > 0);
    if (participant === undefined) throw new Error("no interior participant");
    const seqStart = view(seq, 40, 20);
    const underSeqLeft = panned(seq, seqStart, participant.x - seqStart.left, 0);
    expect(underSeqLeft.left).toBe(participant.x);
    expect(focusUnder(seq, underSeqLeft, 0, 1)).toBeNull();
    expect(focusUnder(seq, underSeqLeft, 1, 1)).toEqual({ box: participant.id });
  });
});

describe("a mind map's collapsed nodes and focus kept from before an edit", () => {
  const MAP = ["mindmap", "  root", "    A", "      a1", "      a2", "    B", "      b1"].join(
    "\n",
  );
  const drawn = () => {
    const found = drawnDiagram(fence(MAP), 0);
    if (found === undefined) throw new Error("no mind map");
    return found;
  };

  test("expand-all is not offered for collapsed ids that name a leaf or no node", () => {
    const start = diagramViewStart();
    expect(canExpandAll(drawn(), { ...start, collapsed: new Set(["n2", "n99"]) })).toBe(false);
    expect(canExpandAll(drawn(), { ...start, collapsed: new Set(["n99", "n1"]) })).toBe(true);
  });

  test("collapse-all with a focus that names no node drops it and keeps the pan inside the map", () => {
    const shown = drawn();
    const stale: DiagramViewState = {
      ...view(shown.scene, 20, 5),
      focus: { box: "n99" },
      left: 9_999,
      top: 9_999,
    };
    const folded = collapsedAll(shown, stale);
    expect(folded.collapsed).toEqual(new Set(["n1", "n4"]));
    expect(folded.focus).toBeNull();
    const size = { width: 20, height: 5 };
    const scene = shown.scene;
    expect({ left: folded.left, top: folded.top }).not.toEqual({ left: 9_999, top: 9_999 });
    expect(folded.left).toBeLessThanOrEqual(clampedPan(scene, { left: 9_999, top: 0 }, size).left);
  });
});

describe("zoom levels", () => {
  const SAAS = fence(ER_SAAS);
  const saas = (): DrawnDiagram => {
    const found = drawnDiagram(SAAS, 0);
    if (found === undefined) throw new Error("no ER diagram");
    return found;
  };
  /** A new view of the schema drawn at that size. */
  const at = (width: number, height: number, level: DiagramViewState["level"] = null) => {
    const start = { ...diagramViewStart(), level };
    return sized(viewScene(saas(), start, { width, height }), start, { width, height });
  };
  /** Where a box's middle is on the canvas. */
  const onScreen = (state: DiagramViewState, id: string) => {
    const box = viewScene(saas(), state).boxes.find((each) => each.id === id);
    if (box === undefined) throw new Error(`no box ${id}`);
    return { x: box.x + box.w / 2 - state.left, y: box.y + box.h / 2 - state.top };
  };

  test("a page's fence gives one drawn diagram while it is kept, so a painter made for it lasts", () => {
    expect(drawnDiagram(SAAS, 0)).toBe(saas());
  });

  test("each level is laid out once, and a zoom there and back draws the same scene", () => {
    expect(levelDiagram(saas(), "keys")).toBe(levelDiagram(saas(), "keys"));
    expect(levelDiagram(saas(), "full")).toBe(saas().diagram);
    const start = at(220, 70);
    const there = zoomed(saas(), start, 1);
    expect(viewScene(saas(), zoomed(saas(), there, -1))).toBe(viewScene(saas(), start));
  });

  test("a new view is in full detail; with no level chosen, the most detailed one that fits", () => {
    expect(levelShown(saas(), diagramViewStart(), { width: 60, height: 20 })).toBe("full");
    expect(levelShown(saas(), { ...diagramViewStart(), level: null })).toBe("full");
    expect(levelShown(saas(), at(700, 140))).toBe("full");
    expect(levelShown(saas(), at(420, 100))).toBe("keys");
    expect(levelShown(saas(), at(220, 70))).toBe("names");
  });

  test("step in to more detail and out to less, and stop at each end", () => {
    const start = at(220, 70);
    expect(canZoom(saas(), start, -1)).toBe(false);
    expect(zoomed(saas(), start, -1)).toBe(start);
    const keys = zoomed(saas(), start, 1);
    expect(keys.level).toBe("keys");
    const full = zoomed(saas(), keys, 1);
    expect(full.level).toBe("full");
    expect(canZoom(saas(), full, 1)).toBe(false);
    expect(zoomed(saas(), full, -1).level).toBe("keys");
  });

  test("the focused box keeps its place on screen", () => {
    const base = at(60, 16, "keys");
    const focused = focusedOn(viewScene(saas(), base), base, { box: "MEMBERSHIP" });
    const before = onScreen(focused, "MEMBERSHIP");
    const after = zoomed(saas(), focused, -1);
    expect(after.level).toBe("names");
    expect(after.focus).toEqual({ box: "MEMBERSHIP" });
    const now = onScreen(after, "MEMBERSHIP");
    expect(Math.abs(now.x - before.x)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(now.y - before.y)).toBeLessThanOrEqual(0.5);
  });

  test("with nothing focused, the box nearest the middle of the canvas keeps its place", () => {
    const base = at(120, 40, "full");
    const panned = { ...base, left: base.left + 200, top: base.top + 40 };
    const scene = viewScene(saas(), panned);
    const middle = { x: panned.left + 60, y: panned.top + 20 };
    const nearest = [...scene.boxes]
      .filter((box) => box.selectable)
      .sort(
        (a, b) =>
          Math.abs(a.x + a.w / 2 - middle.x) +
          Math.abs(a.y + a.h / 2 - middle.y) -
          (Math.abs(b.x + b.w / 2 - middle.x) + Math.abs(b.y + b.h / 2 - middle.y)),
      )[0];
    if (nearest === undefined) throw new Error("no box");
    const before = onScreen(panned, nearest.id);
    const after = zoomed(saas(), panned, -1);
    const now = onScreen(after, nearest.id);
    expect(Math.abs(now.x - before.x)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(now.y - before.y)).toBeLessThanOrEqual(0.5);
  });

  test("fit goes back to the level that fits, and is the same view when it already does", () => {
    const start = at(220, 70);
    expect(fitted(saas(), start)).toBe(start);
    const full = zoomed(saas(), zoomed(saas(), start, 1), 1);
    const back = fitted(saas(), full);
    expect(back.level).toBeNull();
    expect(levelShown(saas(), back)).toBe("names");
  });

  test("a level the diagram does not have, kept from before an edit changed its kind, fits", () => {
    const flow = drawnDiagram(PAGE, 0);
    if (flow === undefined) throw new Error("no flowchart");
    const stale = { ...diagramViewStart(), level: "keys" as const };
    expect(levelShown(flow, stale, { width: 10, height: 5 })).toBe("full");
  });

  test("with no level that fits, the one least past the canvas, the more detailed on a tie", () => {
    // The flowchart's short labels make it no smaller: both levels are as far past the canvas.
    const flow = drawnDiagram(fence(SAMPLES.flowchart), 0);
    if (flow === undefined) throw new Error("no flowchart");
    expect(levelShown(flow, diagramViewStart(), { width: 40, height: 20 })).toBe("full");
    expect(levelShown(saas(), at(60, 20))).toBe("names");
  });

  test("a sequence diagram and a mind map have one level", () => {
    const page = [fence(SAMPLES.sequence), fence(SAMPLES.mindmap)].join("\n\n");
    for (const index of [0, 1]) {
      const drawn = drawnDiagram(page, index);
      if (drawn === undefined) throw new Error("not drawn");
      const state = sized(drawn.scene, diagramViewStart(), { width: 20, height: 10 });
      expect(zoomLevels(drawn)).toEqual(["full"]);
      expect(canZoom(drawn, state, 1)).toBe(false);
      expect(canZoom(drawn, state, -1)).toBe(false);
    }
  });
});
