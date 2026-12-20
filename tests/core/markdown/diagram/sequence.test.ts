import { describe, expect, test } from "bun:test";
import { diagramOf } from "../../../../src/core/markdown/diagram/diagram.ts";
import type { Scene } from "../../../../src/core/markdown/diagram/scene.ts";
import {
  parseSequence,
  type SequenceModel,
} from "../../../../src/core/markdown/diagram/sequence.ts";
import { readSource } from "../../../../src/core/markdown/diagram/source.ts";

function model(source: string): SequenceModel {
  const parsed = parseSequence(readSource(source));
  expect(parsed.findings.problems).toEqual([]);
  if (parsed.model === null) throw new Error("no model");
  return parsed.model;
}

function scene(source: string): Scene {
  const diagram = diagramOf(source);
  expect(diagram.problems).toEqual([]);
  if (diagram.scene === null) throw new Error("no scene");
  return diagram.scene;
}

describe("sequence diagram", () => {
  test("participants and actors, declared or first used, with labels", () => {
    const m = model(`sequenceDiagram
      actor U as User
      participant S as "The server"
      U->>S: hi
      S->>D: store
      create participant L
      participant U as Customer`);
    expect(m.participants).toEqual([
      { id: "U", label: "Customer", actor: false },
      { id: "S", label: "The server", actor: false },
      { id: "D", label: "D", actor: false },
      { id: "L", label: "L", actor: false },
    ]);
    const s = scene("sequenceDiagram\n  actor U\n  U->>S: hi");
    expect(s.boxes.map((b) => [b.id, b.shape, b.tone, b.sticky])).toEqual([
      ["U", "person", "person", true],
      ["S", "rect", "node", true],
    ]);
    expect(s.stickyTop).toBe(3);
    expect(s.navigation).toBe("messages");
  });

  test("every arrow form: solid or dashed, with an arrowhead or not", () => {
    const m = model(`sequenceDiagram
      A->B: solid line
      A-->B: dotted line
      A->>B: solid arrow
      A-->>B: dotted arrow
      A-xB: solid cross
      A--xB: dotted cross
      A-)B: solid async
      A--)B: dotted async
      A<<->>B: both ways
      A<<-->>B: both ways dotted
      A->>B`);
    expect(
      m.events.map((e) => (e.kind === "message" ? `${e.text}|${e.dashed}|${e.arrow}` : e.kind)),
    ).toEqual([
      "solid line|false|false",
      "dotted line|true|false",
      "solid arrow|false|true",
      "dotted arrow|true|true",
      "solid cross|false|true",
      "dotted cross|true|true",
      "solid async|false|true",
      "dotted async|true|true",
      "both ways|false|true",
      "both ways dotted|true|true",
      "|false|true",
    ]);
  });

  test("activations by + and -, and by activate and deactivate, become heavy bars", () => {
    const s = scene(`sequenceDiagram
      A->>+B: start
      B-->>-A: done
      activate A
      A->>B: more
      deactivate A
      activate B
      A->>B: open to the end
      activate A`);
    const bars = s.edges.filter((e) => e.id.startsWith("bar:"));
    expect(bars.map((b) => [b.from, b.heavy, b.cells[0]?.[1], b.cells.at(-1)?.[1]])).toEqual([
      ["B", true, 5, 8],
      ["A", true, 10, 12],
      ["B", true, 13, 15],
    ]);
    const lifelines = s.edges.filter((e) => e.id.startsWith("life:"));
    expect(lifelines.map((l) => [l.from, l.dashed, l.tone, l.selectable])).toEqual([
      ["A", true, "line", false],
      ["B", true, "line", false],
    ]);
  });

  test("notes on either side, over one or two participants", () => {
    const s = scene(`sequenceDiagram
      A->>B: hi
      Note left of A: left
      Note right of B: right
      Note over A: one
      Note over A,B: a note over both of them, long enough to wrap onto lines`);
    const notes = s.boxes.filter((b) => b.shape === "note");
    expect(notes.map((n) => n.lines.map((l) => l.text))).toEqual([
      ["left"],
      ["right"],
      ["one"],
      ["a note over both of them, long", "enough to wrap onto lines"],
    ]);
    expect(notes.every((n) => n.tone === "note" && !n.selectable)).toBe(true);
    for (const box of s.boxes) expect(box.x).toBeGreaterThanOrEqual(0);
  });

  test("loop, alt, opt, par and the other blocks are frames; else, and, option divide them", () => {
    const s = scene(`sequenceDiagram
      loop every minute
        A->>B: poll
      end
      alt ok
        B->>A: yes
      else failed
        B->>A: no
      end
      opt maybe
        A->>A: think
      end
      par one
        A->>B: x
      and two
        B->>A: y
      end
      critical connect
        A->>B: open
      option timeout
        A->>A: give up
      end
      break when done
        A->>B: stop
      end
      rect rgb(0, 0, 0)
        A->>B: shaded
      end`);
    const frames = s.boxes.filter((b) => b.shape === "frame").map((b) => b.lines[0]?.text);
    expect(frames).toEqual([
      "loop · every minute",
      "alt · ok",
      "opt · maybe",
      "par · one",
      "critical · connect",
      "break · when done",
      "rect · rgb(0, 0, 0)",
    ]);
    expect(s.texts.map((t) => t.text)).toEqual([" failed ", " two ", " timeout "]);
    expect(s.edges.filter((e) => e.id.startsWith("else:"))).toHaveLength(3);
  });

  test("a block frame holds its own label and its dividers' labels, and the scene holds the frame", () => {
    const s = scene(`sequenceDiagram
      alt x
        A->>A: hi
      else a very long divider label that is wider than the block
        A->>A: bye
      end`);
    const frame = s.boxes.find((b) => b.shape === "frame");
    const [text] = s.texts;
    if (frame === undefined || text === undefined) throw new Error("missing");
    expect(text.text).toBe(" a very long divider label that is wider than the block ");
    expect(text.x + text.text.length).toBeLessThanOrEqual(frame.x + frame.w - 2);
    expect(frame.x + frame.w).toBeLessThanOrEqual(s.width);
    const divider = s.edges.find((e) => e.id.startsWith("else:"));
    expect(divider?.cells.at(-1)?.[0]).toBe(frame.x + frame.w - 2);
    const long = scene(
      "sequenceDiagram\n  loop a loop whose label is longer than the participants\n    A->>A: x\n  end",
    );
    const loop = long.boxes.find((b) => b.shape === "frame");
    expect(loop?.w).toBeGreaterThanOrEqual(
      "loop · a loop whose label is longer than the participants".length + 6,
    );
  });

  test("autonumber numbers the messages; a message's detail names both ends", () => {
    const s = scene(
      "sequenceDiagram\n  autonumber\n  participant A as Alice\n  A->>B: one\n  B-->>A: two",
    );
    const messages = s.edges.filter((e) => e.selectable);
    expect(messages.map((m) => m.label?.text)).toEqual(["1. one", "2. two"]);
    expect(messages.map((m) => m.detail)).toEqual(["Alice → B: one", "B → Alice: two"]);
  });

  test("boxes are read but not drawn", () => {
    const d = diagramOf("sequenceDiagram\n  box Aqua Team\n    participant A\n  end\n  A->>B: hi");
    expect(d.problems).toEqual([]);
    expect(d.notes).toEqual(["participant boxes are not drawn"]);
  });

  test("problems name their line, front matter included", () => {
    const d = diagramOf(`---
title: Broken
---
sequenceDiagram
  A->>B: fine
  A=>B: no
  Note A: where
  deactivate A
  A->>-B: off
  end
  else nothing
  loop open`);
    expect(d.problems).toEqual([
      { line: 6, rule: "syntax", message: "this line is not sequence diagram syntax hacopa reads" },
      { line: 7, rule: "syntax", message: "a note is `Note left of|right of|over A[, B]: text`" },
      { line: 8, rule: "syntax", message: "A is deactivated but not active" },
      { line: 9, rule: "syntax", message: "A is deactivated but not active" },
      { line: 10, rule: "syntax", message: "`end` closes no block" },
      { line: 11, rule: "syntax", message: "`else` is outside a block" },
      { line: 12, rule: "syntax", message: "a block is never closed with `end`" },
    ]);
    expect(d.title).toBe("Broken");
  });

  test("a title line names it", () => {
    expect(diagramOf("sequenceDiagram\n  title: Hello\n  A->>B: x").title).toBe("Hello");
    expect(diagramOf("sequenceDiagram\n  title Hi there\n  A->>B: x").title).toBe("Hi there");
  });
});
