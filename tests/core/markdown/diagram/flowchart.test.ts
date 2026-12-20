import { describe, expect, test } from "bun:test";
import { diagramOf } from "../../../../src/core/markdown/diagram/diagram.ts";
import type { Scene } from "../../../../src/core/markdown/diagram/scene.ts";

function scene(source: string): Scene {
  const diagram = diagramOf(source);
  expect(diagram.problems).toEqual([]);
  if (diagram.scene === null) throw new Error("no scene");
  return diagram.scene;
}

const box = (s: Scene, id: string) => s.boxes.find((b) => b.id === id);
const shapes = (s: Scene, ids: readonly string[]) => ids.map((id) => box(s, id)?.shape);
const links = (s: Scene) =>
  s.edges.map(
    (e) =>
      `${e.from}>${e.to}:${e.label?.text ?? ""}${e.dashed ? ":dashed" : ""}${e.arrowEnd ? "" : ":open"}`,
  );

describe("flowchart", () => {
  test("shapes, each with its tone", () => {
    const s = scene(`flowchart TD
      a([Start]) --> b{Ok?}
      b --> c[Done]
      c --> d[(Store)]
      d --> e((Circle))
      e --> f(Round)
      f --> g[[Sub]]
      g --> h{{Hex}}
      h --> i[/Lean/]
      i --> j>Flag]
      j --> k(((Double)))`);
    expect(shapes(s, ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k"])).toEqual([
      "stadium",
      "diamond",
      "rect",
      "cylinder",
      "round",
      "round",
      "rect",
      "rect",
      "rect",
      "rect",
      "round",
    ]);
    expect(["a", "b", "c", "d"].map((id) => box(s, id)?.tone)).toEqual([
      "terminal",
      "decision",
      "node",
      "store",
    ]);
    expect(box(s, "k")?.lines).toEqual([{ text: "Double" }]);
  });

  test("labels: quoted, with brackets inside, broken by <br>, wrapped; a bare node shows its id", () => {
    const s = scene(`graph TD
      a["Say (hi) [now]"] --> b[One<br/>Two]
      b --> c[A label far too long to sit on one line in a box]
      c --> d`);
    expect(box(s, "a")?.lines).toEqual([{ text: "Say (hi) [now]" }]);
    expect(box(s, "b")?.lines).toEqual([{ text: "One" }, { text: "Two" }]);
    expect(box(s, "c")?.lines).toEqual([
      { text: "A label far too long to" },
      { text: "sit on one line in a box" },
    ]);
    expect(box(s, "d")?.lines).toEqual([{ text: "d" }]);
  });

  test("labelled links, every line form, chains and & lists", () => {
    const s = scene(`flowchart TD
      a -- yes --> b -->|no| c
      c --- d
      d -.-> e
      e -. maybe .-> f
      f ==> g
      g == sure ==> h
      h === i
      i --x j
      j --o k
      k <--> l
      l ----> m
      m & n --> o & p`);
    expect(links(s)).toEqual([
      "a>b:yes",
      "b>c:no",
      "c>d::open",
      "d>e::dashed",
      "e>f:maybe:dashed",
      "f>g:",
      "g>h:sure",
      "h>i::open",
      "i>j:",
      "j>k:",
      "k>l:",
      "l>m:",
      "m>o:",
      "m>p:",
      "n>o:",
      "n>p:",
    ]);
  });

  test("an x or o right after a link is its cross or circle end, as Mermaid's lexer reads it", () => {
    const s = scene(`flowchart TD
      a---open
      b===order
      c-.-x1
      d--xe
      f--o g
      h -.-x i`);
    expect(links(s)).toEqual(["a>pen:", "b>rder:", "c>1::dashed", "d>e:", "f>g:", "h>i::dashed"]);
  });

  test("a node mentioned inside a subgraph joins it, wherever it was first written", () => {
    const s = scene(`flowchart TD
      a --> b
      subgraph s [Group]
        b
        c --> d
      end
      subgraph "Quoted title"
        e
      end
      subgraph plain
        f
      end`);
    const group = box(s, "group:s");
    const b = box(s, "b");
    if (group === undefined || b === undefined) throw new Error("missing");
    expect(group.lines).toEqual([{ text: "Group" }]);
    expect(
      b.x > group.x &&
        b.x + b.w < group.x + group.w &&
        b.y > group.y &&
        b.y + b.h < group.y + group.h,
    ).toBe(true);
    expect(s.boxes.filter((x) => x.shape === "frame").map((x) => x.lines[0]?.text)).toEqual([
      "Group",
      "Quoted title",
      "plain",
    ]);
  });

  test("style, class, click lines, :::class suffixes, comments and semicolons are skipped", () => {
    const s = scene(`%%{init: {"theme": "dark"}}%%
      flowchart TD;
      a:::hot --> b; %% a comment
      classDef hot fill:#f00
      class a hot
      style b fill:#0f0
      linkStyle 0 stroke:#00f
      click a "https://example.com"
      accTitle: Access
      accDescr {
        a long
        description
      }`);
    expect(links(s)).toEqual(["a>b:"]);
  });

  test("a direction other than top to bottom is a note; a bad one is a problem", () => {
    expect(diagramOf("flowchart LR\n  a --> b").notes).toEqual(["drawn top to bottom"]);
    expect(diagramOf("graph TB\n  a --> b").notes).toEqual([]);
    expect(diagramOf("flowchart TD\n  subgraph s\n    direction RL\n    a\n  end").notes).toEqual([
      "drawn top to bottom",
    ]);
    expect(diagramOf("flowchart XY\n  a --> b").problems).toEqual([
      {
        line: 1,
        rule: "syntax",
        message: "a flowchart's first line is `flowchart` and a direction, such as TD",
      },
    ]);
  });

  test("an edge to itself, or to a subgraph, is a note", () => {
    const d = diagramOf("flowchart TD\n  a --> a\n  subgraph s\n    b\n  end\n  b --> s");
    expect(d.problems).toEqual([]);
    expect(d.notes).toEqual([
      "edges to or from the subgraph s are not drawn",
      "an edge from a to itself is not drawn",
    ]);
    expect(d.scene?.edges).toEqual([]);
  });

  test("problems name their line, front matter included", () => {
    const d = diagramOf(`---
title: Broken
---
flowchart TD
  a --> b
  a -->
  title Not here
  b[unclosed
  end
  subgraph open
  c`);
    expect(d.problems).toEqual([
      { line: 6, rule: "syntax", message: "this line is not flowchart syntax hacopa reads" },
      { line: 7, rule: "syntax", message: "this line is not flowchart syntax hacopa reads" },
      { line: 8, rule: "syntax", message: "this line is not flowchart syntax hacopa reads" },
      { line: 9, rule: "syntax", message: "`end` closes no subgraph" },
      { line: 10, rule: "syntax", message: "a subgraph is never closed with `end`" },
    ]);
    expect(d.title).toBe("Broken");
    expect(d.scene).not.toBeNull();
  });

  test("control characters, wide graphemes and emoji in labels break nothing", () => {
    const s = scene(
      "flowchart TD\n  a[日本語のラベル 🚀🚀] --> b[\x1b[31mred\x07 \u0000]\n  b -->|é 👍🏽| c[\t tab]",
    );
    expect(box(s, "a")?.w).toBe(23);
    expect(box(s, "b")?.lines).toEqual([{ text: "\x1b[31mred\x07 \u0000" }]);
    expect(s.edges.map((e) => e.label?.text)).toEqual([undefined, "é 👍🏽"]);
    expect(box(s, "c")?.lines).toEqual([{ text: "tab" }]);
  });
});

describe("the short level", () => {
  const LONG = `flowchart TD
  a["Receive the order from the web shop and check it"] -->|order is valid and paid| b["Reserve every item"]
  a -->|missing something| c[Ask the customer]`;

  test("cuts each node's label to one line and draws no edge label, so the diagram is shorter", () => {
    const full = scene(LONG);
    const short = diagramOf(LONG, "short").scene;
    expect(box(full, "a")?.lines.map((l) => l.text)).toEqual([
      "Receive the order from",
      "the web shop and check",
      "it",
    ]);
    expect(box(short ?? full, "a")?.lines).toEqual([{ text: "Receive the order from…" }]);
    expect(box(short ?? full, "c")?.lines).toEqual([{ text: "Ask the customer" }]);
    expect(short?.edges.map((e) => e.label)).toEqual([undefined, undefined]);
    expect(short?.height ?? 0).toBeLessThan(full.height);
  });

  test("details keep the whole labels", () => {
    const short = diagramOf(LONG, "short").scene;
    expect(short?.edges.map((e) => e.detail)).toEqual([
      "Receive the order from the web shop and check it → Reserve every item: order is valid and paid",
      "Receive the order from the web shop and check it → Ask the customer: missing something",
    ]);
    expect(box(short ?? scene(LONG), "a")?.detail).toBe(
      "Receive the order from the web shop and check it · to order is valid and paid: Reserve every item, missing something: Ask the customer",
    );
  });

  test("a blank label leaves the node named by its id, and a <br> is a space", () => {
    const short = diagramOf('flowchart TD\n  a[" "] --> b["Two<br>lines"]', "short").scene;
    expect(short?.edges[0]?.detail).toBe("a → Two lines");
  });
});
