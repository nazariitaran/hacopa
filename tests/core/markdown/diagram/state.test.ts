import { describe, expect, test } from "bun:test";
import { diagramOf } from "../../../../src/core/markdown/diagram/diagram.ts";
import type { Scene } from "../../../../src/core/markdown/diagram/scene.ts";

function scene(source: string): Scene {
  const diagram = diagramOf(source);
  expect(diagram.problems).toEqual([]);
  if (diagram.scene === null) throw new Error("no scene");
  return diagram.scene;
}

const links = (s: Scene) =>
  s.edges.map((e) => `${e.from}>${e.to}${e.label === undefined ? "" : `:${e.label.text}`}`);

describe("state diagram", () => {
  test("[*] is a start and an end per scope, and a composite state is a frame its transitions reach", () => {
    const s = scene(`stateDiagram-v2
      [*] --> A
      A --> B : go
      state B {
        [*] --> B1
        B1 --> [*]
      }
      B --> [*]`);
    const ids = s.boxes.map((box) => box.id);
    expect(ids).toEqual(["group:B", "start:", "A", "start:B", "B1", "end:B", "end:"]);
    expect(links(s)).toEqual(["start:>A", "A>start:B:go", "start:B>B1", "B1>end:B", "end:B>end:"]);
    expect(s.boxes.find((box) => box.id === "start:")?.shape).toBe("start");
    expect(s.boxes.find((box) => box.id === "end:")?.shape).toBe("end");
    expect(s.boxes.find((box) => box.id === "group:B")?.shape).toBe("frame");
  });

  test("descriptions, aliases, choices and labelled composites", () => {
    const s = scene(`stateDiagram
      state "Waiting for payment" as W
      W : the customer has 15 minutes
      W : then it expires
      state C <<choice>>
      W --> C
      state "Shipping" as S {
        [*] --> Packed
      }
      C --> S: paid`);
    const w = s.boxes.find((box) => box.id === "W");
    expect(w?.lines).toEqual([
      { text: "Waiting for payment" },
      { text: "the customer has 15", style: "meta" },
      { text: "minutes", style: "meta" },
      { text: "then it expires", style: "meta" },
    ]);
    const choice = s.boxes.find((box) => box.id === "C");
    expect([choice?.shape, choice?.tone, choice?.w, choice?.h]).toEqual([
      "diamond",
      "decision",
      5,
      3,
    ]);
    expect(s.boxes.find((box) => box.id === "group:S")?.lines).toEqual([{ text: "Shipping" }]);
  });

  test("notes, concurrent regions, directions and transitions that cannot be drawn are notes", () => {
    const d = diagramOf(`stateDiagram-v2
      direction LR
      note right of A : a note
      note left of A
        a longer note
      end note
      state P {
        [*] --> X
        --
        [*] --> Y
      }
      A --> A
      A --> Q
      state Q {
        Z --> Z2
      }
      Q --> A
      classDef busy fill:#f00
      class A busy`);
    expect(d.problems).toEqual([]);
    expect(d.notes).toEqual([
      "drawn top to bottom",
      "notes are not drawn",
      "concurrent regions are drawn as one",
      "a transition from A to itself is not drawn",
      "a transition into Q is not drawn: it has no [*] start",
      "a transition out of Q is not drawn: it has no [*] end",
    ]);
  });

  test("problems name their line, front matter included", () => {
    const d = diagramOf(`---
title: Broken
---
stateDiagram-v2
  [*] --> A
  A -> B
  title Not here
  }
  state Open {
  note right of A
  A --> B`);
    expect(d.problems).toEqual([
      { line: 6, rule: "syntax", message: "this line is not state diagram syntax hacopa reads" },
      { line: 7, rule: "syntax", message: "this line is not state diagram syntax hacopa reads" },
      { line: 8, rule: "syntax", message: "`}` closes no composite state" },
      { line: 9, rule: "syntax", message: "a composite state is never closed with `}`" },
      { line: 10, rule: "syntax", message: "a note is never closed with `end note`" },
    ]);
    expect(d.title).toBe("Broken");
  });
});

describe("the short level", () => {
  const SOURCE = `stateDiagram
    state "Waiting for the customer to pay the invoice" as W
    W : the customer has 15 minutes
    [*] --> W
    W --> Paid : payment arrives`;

  test("draws a state's name on one line, no description and no transition label", () => {
    const s = diagramOf(SOURCE, "short").scene;
    expect(s?.boxes.find((box) => box.id === "W")?.lines).toEqual([
      { text: "Waiting for the custome…" },
    ]);
    expect(s?.edges.map((e) => e.label)).toEqual([undefined, undefined]);
    expect(s?.edges[1]?.detail).toBe(
      "Waiting for the customer to pay the invoice → Paid: payment arrives",
    );
  });

  test("a <br> in a state's label is a space in details", () => {
    const s = diagramOf(
      'stateDiagram\n  state "Waiting<br>for payment" as W\n  W --> Paid',
      "short",
    );
    expect(s.scene?.edges[0]?.detail).toBe("Waiting for payment → Paid");
  });
});
