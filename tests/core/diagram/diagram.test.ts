import { describe, expect, test } from "bun:test";
import { parseC4 } from "../../../src/core/diagram/c4.ts";
import { checkDiagram } from "../../../src/core/diagram/check.ts";
import { diagramOf } from "../../../src/core/diagram/diagram.ts";
import { parseFlowchart } from "../../../src/core/diagram/flowchart.ts";
import type { Cell, Rect, Scene } from "../../../src/core/diagram/scene.ts";
import { DIAGRAM_KIND_NAMES, readSource } from "../../../src/core/diagram/source.ts";
import { parseState } from "../../../src/core/diagram/state.ts";
import { SAMPLE_NAMES, SAMPLES } from "../../fixtures/diagrams/samples.ts";

const DETAILS = ["full", "compact"] as const;

/** Next to a box's side, not on a corner's diagonal. */
const touches = ([x, y]: Cell, box: Rect) => {
  const insideX = x >= box.x && x < box.x + box.w;
  const insideY = y >= box.y && y < box.y + box.h;
  return (
    (insideX && (y === box.y - 1 || y === box.y + box.h)) ||
    (insideY && (x === box.x - 1 || x === box.x + box.w))
  );
};

const inside = ([x, y]: Cell, box: Rect) =>
  x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h;

function sceneOf(name: (typeof SAMPLE_NAMES)[number], detail: (typeof DETAILS)[number]): Scene {
  const scene = diagramOf(SAMPLES[name], detail).scene;
  if (scene === null) throw new Error(`${name} has no scene`);
  return scene;
}

describe("the samples", () => {
  const notes: Record<string, readonly string[]> = {
    "flowchart full": [],
    "flowchart compact": [],
    "state full": ['no room for the label "item missing"', 'no room for the label "stock arrives"'],
    "state compact": [
      'no room for the label "item missing"',
      'no room for the label "stock arrives"',
    ],
    "c4 full": ['no room for the label "Updates orders [SQL]"'],
    "c4 compact": ['no room for the label "Updates orders"'],
    "sequence full": [],
    "sequence compact": [],
  };
  const sizes: Record<string, readonly [number, number]> = {
    "flowchart full": [105, 77],
    "state full": [69, 79],
    "c4 full": [164, 62],
    "c4 compact": [151, 54],
    "sequence full": [175, 68],
  };

  for (const name of SAMPLE_NAMES) {
    for (const detail of DETAILS) {
      test(`${name} (${detail}) parses, lays out and routes with no problem`, () => {
        const diagram = diagramOf(SAMPLES[name], detail);
        expect(diagram.kind).toBe(name);
        expect(diagram.problems).toEqual([]);
        expect(diagram.notes).toEqual(notes[`${name} ${detail}`] ?? []);
        const scene = diagram.scene;
        expect(scene).not.toBeNull();
        if (scene === null) return;
        const size = sizes[`${name} ${detail}`];
        if (size !== undefined) expect([scene.width, scene.height]).toEqual([...size]);
        for (const box of scene.boxes) {
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(box.x + box.w).toBeLessThanOrEqual(scene.width);
          expect(box.y + box.h).toBeLessThanOrEqual(scene.height);
        }
        const nodes = scene.boxes.filter((box) => box.shape !== "frame" && box.shape !== "note");
        const owner = new Map<string, string>();
        for (const box of nodes) {
          for (let y = box.y; y < box.y + box.h; y++) {
            for (let x = box.x; x < box.x + box.w; x++) {
              expect(owner.get(`${x},${y}`)).toBeUndefined();
              owner.set(`${x},${y}`, box.id);
            }
          }
        }
      });

      test(`${name} (${detail}) gives the same scene every time`, () => {
        expect(diagramOf(SAMPLES[name], detail)).toEqual(diagramOf(SAMPLES[name], detail));
      });
    }
  }

  test("titles come from front matter or a title line", () => {
    expect(SAMPLE_NAMES.map((name) => diagramOf(SAMPLES[name]).title)).toEqual([
      "Checkout",
      "Order lifecycle",
      "Bookshop — containers",
      "Paying for an order",
    ]);
    expect(DIAGRAM_KIND_NAMES.c4).toBe("C4 diagram");
  });

  test("the check reports what the drawing does, with no scene", () => {
    for (const name of SAMPLE_NAMES)
      expect(checkDiagram(SAMPLES[name])).toEqual({ kind: name, problems: [] });
    const bad = "flowchart TD\n  a --> b\n  this is not it\n";
    expect(checkDiagram(bad).problems).toEqual(diagramOf(bad).problems);
  });

  test("C4 compact leaves out descriptions and technologies on relationships", () => {
    const full = sceneOf("c4", "full");
    const compact = sceneOf("c4", "compact");
    const api = (scene: Scene) =>
      scene.boxes.find((box) => box.id === "api")?.lines.map((l) => l.text);
    expect(api(full)).toEqual([
      "API",
      "[Container: Bun, HTTP]",
      "Business logic behind both",
      "front ends",
    ]);
    expect(api(compact)).toEqual(["API", "[Container: Bun, HTTP]"]);
    expect(full.edges.find((edge) => edge.from === "web")?.label?.text).toBe("Calls [JSON/HTTPS]");
    expect(compact.edges.find((edge) => edge.from === "web")?.label?.text).toBe("Calls");
  });
});

describe("the router's invariants on every graph sample", () => {
  for (const name of ["flowchart", "state", "c4"] as const) {
    for (const detail of DETAILS) {
      test(`${name} (${detail}): every edge runs from its source's border to its target's, never through a box`, () => {
        const scene = sceneOf(name, detail);
        const byId = new Map(scene.boxes.map((box) => [box.id, box]));
        const nodes = scene.boxes.filter((box) => box.shape !== "frame");
        expect(scene.edges.length).toBeGreaterThan(5);
        for (const edge of scene.edges) {
          const from = byId.get(edge.from ?? "");
          const to = byId.get(edge.to ?? "");
          const first = edge.cells[0];
          const last = edge.cells[edge.cells.length - 1];
          if (from === undefined || to === undefined || first === undefined || last === undefined) {
            throw new Error(`${edge.id} has no ends`);
          }
          expect(touches(first, from)).toBe(true);
          expect(touches(last, to)).toBe(true);
          for (const cell of edge.cells)
            for (const box of nodes) expect(inside(cell, box)).toBe(false);
          for (let k = 1; k < edge.cells.length; k++) {
            const [x0, y0] = edge.cells[k - 1] ?? [0, 0];
            const [x1, y1] = edge.cells[k] ?? [0, 0];
            expect(Math.abs(x1 - x0) + Math.abs(y1 - y0)).toBe(1);
          }
        }
      });

      test(`${name} (${detail}): edges of different nets never run along the same cell, and cross at right angles`, () => {
        const scene = sceneOf(name, detail);
        // The router's nets: an edge's source, or the edge itself when it has a label.
        // A labelled edge is its own net, whether or not its label found room; the parsed graph
        // says which edges have one, `edge:<i>` being its i-th edge.
        const source = readSource(SAMPLES[name]);
        const parsed =
          name === "flowchart"
            ? parseFlowchart(source)
            : name === "state"
              ? parseState(source)
              : parseC4(source, detail);
        const labelled = new Set(
          (parsed.spec?.edges ?? []).flatMap((e, i) =>
            e.label === undefined ? [] : [`edge:${i}`],
          ),
        );
        expect(labelled.size).toBeGreaterThan(3);
        const netOf = (id: string) => {
          const edge = scene.edges.find((e) => e.id === id);
          return labelled.has(id) ? id : (edge?.from ?? id);
        };
        const along = new Map<string, string>();
        const axes = new Map<string, Map<string, Set<string>>>();
        for (const edge of scene.edges) {
          const net = netOf(edge.id);
          edge.cells.forEach(([x, y], k) => {
            const neighbours = [edge.cells[k - 1], edge.cells[k + 1]];
            for (const next of neighbours) {
              if (next === undefined) continue;
              const axis = next[1] === y ? "h" : "v";
              const key = `${x},${y},${axis}`;
              const other = along.get(key);
              expect(other === undefined || other === net).toBe(true);
              along.set(key, net);
              const byNet = axes.get(`${x},${y}`) ?? new Map<string, Set<string>>();
              const set = byNet.get(net) ?? new Set<string>();
              set.add(axis);
              byNet.set(net, set);
              axes.set(`${x},${y}`, byNet);
            }
          });
        }
        // Where two nets share a cell, each runs straight through it on its own axis.
        for (const byNet of axes.values()) {
          if (byNet.size < 2) continue;
          expect(byNet.size).toBe(2);
          const [a, b] = [...byNet.values()];
          expect(a?.size).toBe(1);
          expect(b?.size).toBe(1);
          expect([...(a ?? [])][0]).not.toBe([...(b ?? [])][0]);
        }
      });
    }
  }
});

describe("kinds not drawn", () => {
  test("give no scene, no problem and no note", () => {
    for (const source of [
      "classDiagram\n  A <|-- B",
      "erDiagram\n  A ||--o{ B : has",
      "",
      "pie\n",
    ]) {
      expect(diagramOf(source)).toEqual({
        kind: null,
        title: null,
        scene: null,
        problems: [],
        notes: [],
      });
      expect(checkDiagram(source)).toEqual({ kind: null, problems: [] });
    }
  });
});
