import { describe, expect, test } from "bun:test";
import { diagramOf } from "../../../../src/core/markdown/diagram/diagram.ts";
import {
  boxAt,
  EdgeLight,
  edgeAt,
  focusRect,
  highlightOf,
  neighbourBox,
  type Scene,
  sceneBounds,
} from "../../../../src/core/markdown/diagram/scene.ts";
import { SAMPLES } from "../../../fixtures/diagrams/samples.ts";

function sample(name: keyof typeof SAMPLES): Scene {
  const scene = diagramOf(SAMPLES[name]).scene;
  if (scene === null) throw new Error("no scene");
  return scene;
}

describe("highlight", () => {
  test("with no focus, edges are plain and lines in a tone are toned", () => {
    const scene = sample("sequence");
    const highlight = highlightOf(scene, null);
    expect(highlight.bright.size).toBe(0);
    for (const edge of scene.edges) {
      expect(highlight.edgeLight.get(edge.id)).toBe(
        edge.tone === undefined ? EdgeLight.plain : EdgeLight.toned,
      );
    }
  });

  test("a focused box lights its outgoing and incoming edges and its neighbours, and fades the rest", () => {
    const scene = sample("flowchart");
    const highlight = highlightOf(scene, { box: "stock" });
    for (const edge of scene.edges) {
      const light = highlight.edgeLight.get(edge.id);
      if (edge.from === "stock") expect(light).toBe(EdgeLight.out);
      else if (edge.to === "stock") expect(light).toBe(EdgeLight.into);
      else expect(light).toBe(EdgeLight.faded);
    }
    expect([...highlight.bright].sort()).toEqual(["cart", "notify", "pay", "stock"]);
  });

  test("a focused edge lights itself and its ends", () => {
    const scene = sample("flowchart");
    const edge = scene.edges.find((e) => e.from === "cart");
    if (edge === undefined) throw new Error("missing");
    const highlight = highlightOf(scene, { edge: edge.id });
    expect(highlight.edgeLight.get(edge.id)).toBe(EdgeLight.focused);
    expect([...highlight.bright].sort()).toEqual(["cart", "stock"]);
    expect(
      scene.edges.filter((e) => highlight.edgeLight.get(e.id) === EdgeLight.faded),
    ).toHaveLength(scene.edges.length - 1);
  });

  test("lifelines and activation bars follow their participant", () => {
    const scene = sample("sequence");
    const highlight = highlightOf(scene, { box: "K" });
    expect(highlight.edgeLight.get("life:K")).toBe(EdgeLight.toned);
    expect(highlight.edgeLight.get("life:C")).toBe(EdgeLight.faded);
    const message = scene.edges.find((e) => e.from === "K" && e.selectable);
    expect(highlight.edgeLight.get(message?.id ?? "")).toBe(EdgeLight.out);
  });
});

describe("hit testing", () => {
  test("boxAt finds the smallest selectable box, a node rather than its frame", () => {
    const scene = sample("flowchart");
    const pay = scene.boxes.find((b) => b.id === "pay");
    const frame = scene.boxes.find((b) => b.id === "group:payment");
    if (pay === undefined || frame === undefined) throw new Error("missing");
    expect(boxAt(scene, pay.x + 1, pay.y + 1)?.id).toBe("pay");
    expect(boxAt(scene, frame.x + 1, frame.y + 1)).toBeNull();
    expect(boxAt(scene, 0, 0)).toBeNull();
  });

  test("boxAt finds sticky boxes only when asked", () => {
    const scene = sample("sequence");
    expect(boxAt(scene, 4, 1)).toBeNull();
    expect(boxAt(scene, 4, 1, true)?.id).toBe("C");
  });

  test("edgeAt finds an edge by a cell of its route or of its label", () => {
    const scene = sample("flowchart");
    const edge = scene.edges.find((e) => e.label?.text === "no" && e.from === "stock");
    if (edge === undefined || edge.label === undefined) throw new Error("missing");
    const [x, y] = edge.cells[1] ?? [0, 0];
    expect(edgeAt(scene, x, y)?.id).toBe(edge.id);
    expect(edgeAt(scene, edge.label.x + 1, edge.label.y)?.id).toBe(edge.id);
    expect(edgeAt(scene, 0, 0)).toBeNull();
  });
});

describe("moving between boxes", () => {
  test("the nearest selectable box in each direction", () => {
    const scene = sample("flowchart");
    expect(neighbourBox(scene, "start", "down")).toBe("cart");
    expect(neighbourBox(scene, "cart", "up")).toBe("start");
    expect(neighbourBox(scene, "start", "up")).toBeNull();
    expect(neighbourBox(scene, "notify", "right")).not.toBeNull();
  });

  test("from no focus, or a box that is gone, the first box", () => {
    const scene = sample("flowchart");
    expect(neighbourBox(scene, null, "down")).toBe("start");
    expect(neighbourBox(scene, "gone", "left")).toBe("start");
  });
});

describe("rectangles", () => {
  test("a focused box's rectangle; a sticky one's is the row under the sticky rows", () => {
    const flow = sample("flowchart");
    const cart = flow.boxes.find((b) => b.id === "cart");
    expect(focusRect(flow, { box: "cart" })).toEqual({
      x: cart?.x ?? 0,
      y: cart?.y ?? 0,
      w: cart?.w ?? 0,
      h: cart?.h ?? 0,
    });
    const seq = sample("sequence");
    expect(focusRect(seq, { box: "C" })).toEqual({ x: 2, y: 3, w: 12, h: 1 });
    expect(focusRect(flow, null)).toBeNull();
    expect(focusRect(flow, { box: "gone" })).toBeNull();
  });

  test("a focused edge's rectangle holds its route and its label", () => {
    const scene = sample("flowchart");
    const edge = scene.edges.find((e) => e.label?.text === "yes" && e.from === "stock");
    const rect = focusRect(scene, { edge: edge?.id ?? "" });
    if (edge === undefined || edge.label === undefined || rect === null) throw new Error("missing");
    for (const [x, y] of [...edge.cells, [edge.label.x, edge.label.y] as const]) {
      expect(x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h).toBe(true);
    }
  });

  test("bounds hold everything drawn, with a column of margin, and drop the layout's margins", () => {
    const scene = sample("flowchart");
    const bounds = sceneBounds(scene);
    expect(bounds).toEqual({ x: 4, y: 3, w: 91, h: 69 });
    for (const box of scene.boxes) {
      expect(box.x).toBeGreaterThan(bounds.x - 1);
      expect(box.x + box.w).toBeLessThan(bounds.x + bounds.w);
      expect(box.y + box.h).toBeLessThanOrEqual(bounds.y + bounds.h);
    }
    expect(sceneBounds(sample("sequence")).y).toBe(0);
    const empty: Scene = {
      width: 5,
      height: 5,
      boxes: [],
      edges: [],
      texts: [],
      stickyTop: 0,
      navigation: "boxes",
    };
    expect(sceneBounds(empty)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
});
