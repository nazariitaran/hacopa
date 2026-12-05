import { describe, expect, test } from "bun:test";
import { graphScene } from "../../../src/core/diagram/graph-scene.ts";
import { layoutLayered, soundGroups } from "../../../src/core/diagram/layered.ts";

const PAD = { x: 1, top: 1, bottom: 1 };
const group = (id: string, parent?: string) => ({ id, parent, pad: PAD, minW: 4 });

describe("layered layout", () => {
  test("groups that do not nest as a tree still lay out every node, once", () => {
    const nodes = ["a", "b", "c", "d", "e"].map((id, i) => ({
      id,
      w: 5,
      h: 3,
      group: ["self", "loop1", "loop2", "twice", "unknown"][i],
    }));
    const groups = [
      group("self", "self"),
      group("loop1", "loop2"),
      group("loop2", "loop1"),
      group("twice"),
      group("twice", "self"),
    ];
    const result = layoutLayered(nodes, groups, [{ from: "a", to: "e" }], { gapX: 2, gapY: 2 });
    expect([...result.nodes.keys()].sort()).toEqual(["a", "b", "c", "d", "e"]);
    expect([...result.groups.keys()].sort()).toEqual(["loop1", "loop2", "self", "twice"]);
  });

  test("sound groups keep the first of a repeated id and cut every cycle", () => {
    const sound = soundGroups([
      group("a", "b"),
      group("b", "a"),
      group("c", "c"),
      group("c"),
      group("d", "x"),
    ]);
    expect(sound.map((g) => [g.id, g.parent])).toEqual([
      ["a", undefined],
      ["b", "a"],
      ["c", undefined],
      ["d", undefined],
    ]);
  });

  test("a repeated group is one frame", () => {
    const drawn = graphScene(
      {
        nodes: [{ id: "x", shape: "rect", tone: "node", lines: [{ text: "x" }], group: "g" }],
        groups: [
          { id: "g", label: "G", tone: "group" },
          { id: "g", label: "G again", parent: "g", tone: "group" },
        ],
        edges: [],
        gapX: 6,
        gapY: 3,
        labelsNearSource: true,
      },
      100_000,
    );
    expect(drawn?.scene.boxes.map((b) => [b.id, b.lines[0]?.text])).toEqual([
      ["group:g", "G"],
      ["x", "x"],
    ]);
  });
});
