import { describe, expect, test } from "bun:test";
import { textWidth } from "../../../../src/core/drawing/text.ts";
import { parseC4 } from "../../../../src/core/markdown/diagram/c4.ts";
import { checkDiagram } from "../../../../src/core/markdown/diagram/check.ts";
import { diagramOf, problemLines } from "../../../../src/core/markdown/diagram/diagram.ts";
import { parseEr } from "../../../../src/core/markdown/diagram/er.ts";
import { parseFlowchart } from "../../../../src/core/markdown/diagram/flowchart.ts";
import type { Cell, Rect, Scene } from "../../../../src/core/markdown/diagram/scene.ts";
import {
  type Detail,
  DIAGRAM_KIND_NAMES,
  readSource,
  ZOOM_LEVELS,
} from "../../../../src/core/markdown/diagram/source.ts";
import { parseState } from "../../../../src/core/markdown/diagram/state.ts";
import { SAMPLE_NAMES, SAMPLES } from "../../../fixtures/diagrams/samples.ts";

/** The reader's two details and the full-screen view's zoom levels. */
const detailsOf = (name: (typeof SAMPLE_NAMES)[number]): Detail[] => [
  ...new Set<Detail>(["full", "compact", ...ZOOM_LEVELS[name]]),
];
/** The levels that draw no edge label. */
const UNLABELLED = new Set<Detail>(["short", "names"]);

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

function sceneOf(name: (typeof SAMPLE_NAMES)[number], detail: Detail): Scene {
  const scene = diagramOf(SAMPLES[name], detail).scene;
  if (scene === null) throw new Error(`${name} has no scene`);
  return scene;
}

describe("the samples", () => {
  const sizes: Record<string, readonly [number, number]> = {
    "flowchart full": [105, 77],
    "state full": [93, 80],
    "c4 full": [164, 62],
    "c4 compact": [151, 54],
    "sequence full": [175, 68],
  };

  for (const name of SAMPLE_NAMES) {
    for (const detail of detailsOf(name)) {
      test(`${name} (${detail}) parses, lays out and routes with no problem`, () => {
        const diagram = diagramOf(SAMPLES[name], detail);
        expect(diagram.kind).toBe(name);
        expect(diagram.problems).toEqual([]);
        expect(diagram.notes).toEqual([]);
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
      "Shop",
      "Bookshop launch",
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

describe("zoom levels", () => {
  test("start at full, and hold the same boxes and edges as full, so a focus carries across", () => {
    for (const name of SAMPLE_NAMES) {
      const levels = ZOOM_LEVELS[name];
      expect(levels[0]).toBe("full");
      const ids = (scene: Scene) => [
        ...scene.boxes.filter((box) => box.selectable).map((box) => box.id),
        ...scene.edges.filter((edge) => edge.selectable).map((edge) => edge.id),
      ];
      const full = ids(sceneOf(name, "full"));
      for (const level of levels) expect(ids(sceneOf(name, level))).toEqual(full);
    }
  });

  test("each kind's outermost level is smaller than full, where the sample's labels are long", () => {
    const area = (scene: Scene) => scene.width * scene.height;
    for (const name of ["state", "c4", "er"] as const) {
      const outermost = ZOOM_LEVELS[name].at(-1) ?? "full";
      expect(area(sceneOf(name, outermost))).toBeLessThan(area(sceneOf(name, "full")));
    }
  });

  test("a label not drawn stays in its edge's detail", () => {
    const flow = "flowchart TD\n  a[Alpha] -->|yes| b[Beta]";
    const edge = diagramOf(flow, "short").scene?.edges[0];
    expect(edge?.label).toBeUndefined();
    expect(edge?.detail).toBe("Alpha → Beta: yes");
  });
});

describe("the router's invariants on every graph sample", () => {
  for (const name of ["flowchart", "state", "c4", "er"] as const) {
    for (const detail of detailsOf(name)) {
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

      test(`${name} (${detail}): every label is placed clear of every line, box and other label`, () => {
        const scene = sceneOf(name, detail);
        const labelled = scene.edges.filter((edge) => edge.label !== undefined);
        if (UNLABELLED.has(detail)) expect(labelled).toEqual([]);
        else expect(labelled.length).toBeGreaterThan(3);
        const taken = new Set<string>();
        for (const edge of scene.edges) for (const [x, y] of edge.cells) taken.add(`${x},${y}`);
        const nodes = scene.boxes.filter((box) => box.shape !== "frame");
        const placed = new Set<string>();
        for (const edge of labelled) {
          const label = edge.label;
          if (label === undefined) continue;
          for (let x = label.x - 1; x <= label.x + textWidth(label.text); x++) {
            expect(taken.has(`${x},${label.y}`)).toBe(false);
            for (const box of nodes) expect(inside([x, label.y], box)).toBe(false);
          }
          for (let x = label.x; x < label.x + textWidth(label.text); x++) {
            expect(placed.has(`${x},${label.y}`)).toBe(false);
            placed.add(`${x},${label.y}`);
          }
        }
      });

      test(`${name} (${detail}): edges of different nets never run along the same cell, and cross at right angles`, () => {
        const scene = sceneOf(name, detail);
        // The router's nets: an edge's source, or the edge itself when it has a label or
        // cardinality marks. Such an edge is its own net, whether or not its label found room; the
        // parsed graph says which edges are, `edge:<i>` being its i-th edge.
        const source = readSource(SAMPLES[name]);
        const parsed =
          name === "flowchart"
            ? parseFlowchart(source, detail)
            : name === "state"
              ? parseState(source, detail)
              : name === "er"
                ? parseEr(source, detail)
                : parseC4(source, detail);
        const labels = parsed.spec?.edgeLabels !== false;
        const ownNets = new Set(
          (parsed.spec?.edges ?? []).flatMap((e, i) =>
            (e.label === undefined || !labels) && e.ends === undefined ? [] : [`edge:${i}`],
          ),
        );
        if (labels || name === "er") expect(ownNets.size).toBeGreaterThan(3);
        const netOf = (id: string) => {
          const edge = scene.edges.find((e) => e.id === id);
          return ownNets.has(id) ? id : (edge?.from ?? id);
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
    for (const source of ["classDiagram\n  A <|-- B", "gantt\n  title Plan", "", "pie\n"]) {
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

describe("a drawn kind with nothing to draw", () => {
  test("has no scene, and keeps its problems", () => {
    for (const source of [
      "flowchart TD\n  this is not a flowchart line\n  nor is this",
      "sequenceDiagram\n  junk",
      "stateDiagram-v2\n  ???",
      "C4Context\n  nothing here",
    ]) {
      const diagram = diagramOf(source);
      expect(diagram.kind).not.toBeNull();
      expect(diagram.scene).toBeNull();
      expect(diagram.problems.length).toBeGreaterThan(0);
      expect(diagram.problems).toEqual(checkDiagram(source).problems);
    }
  });

  test("a frame alone is nothing to draw; a node in it is", () => {
    expect(diagramOf("flowchart TD\n  subgraph s [Stage]\n  end").scene).toBeNull();
    expect(diagramOf("flowchart TD\n  subgraph s [Stage]\n    a\n  end").scene).not.toBeNull();
  });
});

describe("problem lines", () => {
  const problems = [2, 4, 5, 9].map((line) => ({
    line,
    rule: "syntax" as const,
    message: `problem ${line}`,
  }));

  test("one a problem, at its page line", () => {
    expect(problemLines(problems.slice(0, 3), 80)).toEqual([
      "line 81: problem 2",
      "line 83: problem 4",
      "line 84: problem 5",
    ]);
  });

  test("more than three are one line", () => {
    expect(problemLines(problems, 80)).toEqual(["4 problems, first at line 81: problem 2"]);
  });

  test("without a page line, at their lines in the fence", () => {
    expect(problemLines(problems.slice(0, 1), 0)).toEqual(["diagram line 2: problem 2"]);
    expect(problemLines([], 80)).toEqual([]);
  });
});
