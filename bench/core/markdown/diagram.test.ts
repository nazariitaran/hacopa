import { describe, expect, test } from "bun:test";
import { diagramOf } from "../../../src/core/markdown/diagram/diagram.ts";
import { mindmapScene } from "../../../src/core/markdown/diagram/mindmap-scene.ts";
import { diagramPicture } from "../../../src/core/markdown/diagram/picture.ts";
import { highlightOf, type Scene } from "../../../src/core/markdown/diagram/scene.ts";
import {
  fanIn,
  flowchartAtLimits,
  mindmapAtLimits,
  sequenceAtLimits,
} from "../../../tests/fixtures/diagrams/generated.ts";
import { ER_SAAS, SAMPLE_NAMES, SAMPLES } from "../../../tests/fixtures/diagrams/samples.ts";
import { expectWithinBudgets, timesOf } from "../../budget.ts";

const SLOW = { timeout: 60_000 };

describe("parsing, laying out and routing", () => {
  test("each sample, at full detail", () => {
    const budgets = { flowchart: 6, state: 5, c4: 15, sequence: 1, er: 12, mindmap: 1 } as const;
    expectWithinBudgets(
      SAMPLE_NAMES.map((name) => ({
        what: `the ${name} sample`,
        times: timesOf(() => diagramOf(SAMPLES[name]), 31, 5),
        budgetMs: budgets[name],
      })),
    );
  });

  test(
    "a flowchart at the node, edge and subgraph limits",
    () => {
      const source = flowchartAtLimits();
      expect(diagramOf(source).problems).toEqual([]);
      expectWithinBudgets([
        {
          what: "a flowchart at the limits",
          times: timesOf(() => diagramOf(source), 9, 1),
          budgetMs: 800,
        },
      ]);
    },
    SLOW,
  );

  test(
    "an ER diagram of a 26-table schema, every relationship routed",
    () => {
      expect(diagramOf(ER_SAAS).notes).toEqual([
        "a relationship of TEAM to itself is not drawn",
        "a relationship of TASK to itself is not drawn",
        "a relationship of COMMENT to itself is not drawn",
      ]);
      expectWithinBudgets([
        {
          what: "the SaaS schema",
          times: timesOf(() => diagramOf(ER_SAAS), 9, 1),
          budgetMs: 1000,
        },
      ]);
    },
    SLOW,
  );

  test("a sequence diagram at the event limit, and one at the participant limit", () => {
    const events = sequenceAtLimits("events");
    const participants = sequenceAtLimits("participants");
    for (const source of [events, participants]) expect(diagramOf(source).problems).toEqual([]);
    expectWithinBudgets([
      {
        what: "a sequence diagram at the event limit",
        times: timesOf(() => diagramOf(events), 31, 3),
        budgetMs: 6,
      },
      {
        what: "a sequence diagram at the participant limit",
        times: timesOf(() => diagramOf(participants), 31, 3),
        budgetMs: 3,
      },
    ]);
  });

  test("a mind map at the node limit, and laid out again with branches collapsed", () => {
    const source = mindmapAtLimits();
    const diagram = diagramOf(source);
    expect(diagram.problems).toEqual([]);
    const { mindmap } = diagram;
    if (mindmap === undefined) throw new Error("no mind map");
    const collapsed = new Set(["n1", "n37", "n73"]);
    expectWithinBudgets([
      {
        what: "a mind map at the node limit",
        times: timesOf(() => diagramOf(source), 31, 3),
        budgetMs: 4,
      },
      {
        what: "the same map with three branches collapsed",
        times: timesOf(() => mindmapScene(mindmap, collapsed, Number.POSITIVE_INFINITY), 31, 3),
        budgetMs: 3,
      },
    ]);
  });

  test(
    "a fan-in whose routing runs to the step budget",
    () => {
      const source = fanIn();
      expect(diagramOf(source).notes).toEqual(["66 edges have no route"]);
      expectWithinBudgets([
        {
          what: "a fan-in at the step budget",
          times: timesOf(() => diagramOf(source), 9, 1),
          budgetMs: 1000,
        },
      ]);
    },
    SLOW,
  );
});

function sceneOf(source: string): Scene {
  const scene = diagramOf(source).scene;
  if (scene === null) throw new Error("no scene");
  return scene;
}

/** A 200 by 50 window in the middle of the scene, as the full-screen view draws it. */
function drawWindow(scene: Scene, focused: boolean): () => unknown {
  const box = scene.boxes.find((b) => b.selectable);
  const highlight = highlightOf(scene, focused && box !== undefined ? { box: box.id } : null);
  const left = Math.max(0, Math.floor((scene.width - 200) / 2));
  const top = Math.max(0, Math.floor((scene.height - 50) / 2));
  return () => diagramPicture({ scene, highlight, left, top, width: 200, height: 50 });
}

describe("drawing a 200 by 50 window", () => {
  test("of the largest sample, and of diagrams at the limits", () => {
    const scenes = SAMPLE_NAMES.map((name) => ({ name, scene: sceneOf(SAMPLES[name]) }));
    const area = ({ scene }: { scene: Scene }) => scene.width * scene.height;
    const { name, scene: largest } = scenes.reduce((a, b) => (area(b) > area(a) ? b : a));
    const flowchart = sceneOf(flowchartAtLimits());
    const sequence = sceneOf(sequenceAtLimits("events"));
    const mindmap = sceneOf(mindmapAtLimits());
    expectWithinBudgets([
      {
        what: `a window of the ${name} sample, the largest`,
        times: timesOf(drawWindow(largest, false), 51, 5),
        budgetMs: 2,
      },
      {
        what: `a window of the ${name} sample, a box focused`,
        times: timesOf(drawWindow(largest, true), 51, 5),
        budgetMs: 2,
      },
      {
        what: "a window of a flowchart at the limits",
        times: timesOf(drawWindow(flowchart, false), 51, 5),
        budgetMs: 2,
      },
      {
        what: "a window of a sequence diagram at the event limit",
        times: timesOf(drawWindow(sequence, false), 51, 5),
        budgetMs: 4,
      },
      {
        what: "a window of a mind map at the node limit",
        times: timesOf(drawWindow(mindmap, false), 51, 5),
        budgetMs: 2,
      },
    ]);
  });
});
