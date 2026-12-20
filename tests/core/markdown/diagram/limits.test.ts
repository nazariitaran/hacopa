import { describe, expect, test } from "bun:test";
import { parseC4 } from "../../../../src/core/markdown/diagram/c4.ts";
import { checkDiagram } from "../../../../src/core/markdown/diagram/check.ts";
import { diagramOf } from "../../../../src/core/markdown/diagram/diagram.ts";
import { parseEr } from "../../../../src/core/markdown/diagram/er.ts";
import { parseFlowchart } from "../../../../src/core/markdown/diagram/flowchart.ts";
import { parseMindmap } from "../../../../src/core/markdown/diagram/mindmap.ts";
import { parseSequence } from "../../../../src/core/markdown/diagram/sequence.ts";
import { DIAGRAM_LIMITS, readSource } from "../../../../src/core/markdown/diagram/source.ts";
import { parseState } from "../../../../src/core/markdown/diagram/state.ts";
import { fanIn } from "../../../fixtures/diagrams/generated.ts";

const { nodes, edges, groups, participants, events, mindmapNodes } = DIAGRAM_LIMITS;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

function tooLarge(source: string, line: number, message: string) {
  const diagram = diagramOf(source);
  expect(diagram.scene).toBeNull();
  const problems = diagram.problems.filter((p) => p.rule === "too-large");
  expect(problems).toEqual([{ line, rule: "too-large", message }]);
  expect(diagram.problems.filter((p) => p.rule !== "too-large")).toEqual([]);
}

describe("over a limit, no scene and one too-large problem on the line that passes it", () => {
  test("the source's length", () => {
    const source = `flowchart TD\n${"  a --> b\n".repeat(DIAGRAM_LIMITS.sourceLength / 10)}`;
    tooLarge(source, 1, "more than 40000 characters: the diagram is too large to draw");
    expect(checkDiagram(source).problems).toHaveLength(1);
    expect(diagramOf(`classDiagram\n${"x".repeat(DIAGRAM_LIMITS.sourceLength)}`).problems).toEqual(
      [],
    );
  });

  test("flowchart nodes, edges and subgraphs", () => {
    const chain = range(nodes + 1).map((i) => `  n${i}`);
    tooLarge(
      ["flowchart TD", ...chain].join("\n"),
      nodes + 2,
      "more than 120 nodes: the diagram is too large to draw",
    );
    const many = range(edges + 1).map((i) => `  a${i % 10} --> b${i % 7}`);
    tooLarge(
      ["graph TD", ...many].join("\n"),
      edges + 2,
      "more than 200 edges: the diagram is too large to draw",
    );
    const subgraphs = range(groups + 1).flatMap((i) => [`  subgraph s${i}`, `    x${i}`, "  end"]);
    tooLarge(
      ["flowchart TD", ...subgraphs].join("\n"),
      3 * groups + 2,
      "more than 40 subgraphs: the diagram is too large to draw",
    );
    // An & list makes every edge of a line at once.
    const list = (prefix: string) =>
      range(40)
        .map((i) => `${prefix}${i}`)
        .join(" & ");
    tooLarge(
      `flowchart TD\n  ${list("a")} --> ${list("b")}`,
      2,
      "more than 200 edges: the diagram is too large to draw",
    );
  });

  test("states, transitions and composite states", () => {
    const states = range(nodes + 1).map((i) => `  s${i}`);
    tooLarge(
      ["stateDiagram-v2", ...states.map((s) => `state ${s.trim()}`)].join("\n"),
      nodes + 2,
      "more than 120 states: the diagram is too large to draw",
    );
    const transitions = range(edges + 1).map((i) => `  a${i % 10} --> b${i % 7}`);
    tooLarge(
      ["stateDiagram", ...transitions].join("\n"),
      edges + 2,
      "more than 200 transitions: the diagram is too large to draw",
    );
    const composites = range(groups + 1).map((i) => `  state c${i} {\n    [*] --> x${i}\n  }`);
    tooLarge(
      ["stateDiagram", ...composites].join("\n"),
      3 * groups + 2,
      "more than 40 composite states: the diagram is too large to draw",
    );
  });

  test("C4 elements, relationships and boundaries", () => {
    const elements = range(nodes + 1).map((i) => `  System(s${i}, "S")`);
    tooLarge(
      ["C4Context", ...elements].join("\n"),
      nodes + 2,
      "more than 120 elements: the diagram is too large to draw",
    );
    const rels = range(edges + 1).map((i) => `  Rel(a, b, "${i}")`);
    tooLarge(
      ["C4Context", '  System(a, "A")', '  System(b, "B")', ...rels].join("\n"),
      edges + 4,
      "more than 200 relationships: the diagram is too large to draw",
    );
    const boundaries = range(groups + 1).map((i) => `  Boundary(b${i}, "B") {\n  }`);
    tooLarge(
      ["C4Context", ...boundaries].join("\n"),
      2 * groups + 2,
      "more than 40 boundaries: the diagram is too large to draw",
    );
  });

  test("ER entities and relationships", () => {
    const entities = range(nodes + 1).map((i) => `  E${i}`);
    tooLarge(
      ["erDiagram", ...entities].join("\n"),
      nodes + 2,
      "more than 120 entities: the diagram is too large to draw",
    );
    const named = range(nodes + 1).map((i) => `  E0 ||--o{ E${i + 1} : has`);
    tooLarge(
      ["erDiagram", ...named].join("\n"),
      nodes + 1,
      "more than 120 entities: the diagram is too large to draw",
    );
    const relationships = range(edges + 1).map((i) => `  A ||--o{ B : r${i}`);
    tooLarge(
      ["erDiagram", ...relationships].join("\n"),
      edges + 2,
      "more than 200 relationships: the diagram is too large to draw",
    );
  });

  test("sequence participants and events", () => {
    const people = range(participants + 1).map((i) => `  participant p${i}`);
    tooLarge(
      ["sequenceDiagram", ...people].join("\n"),
      participants + 2,
      "more than 40 participants: the diagram is too large to draw",
    );
    const used = range(participants + 1).map((i) => `  p0->>p${i + 1}: hi`);
    tooLarge(
      ["sequenceDiagram", ...used].join("\n"),
      participants + 1,
      "more than 40 participants: the diagram is too large to draw",
    );
    const messages = range(events + 1).map(() => "  a->>b: x");
    tooLarge(
      ["sequenceDiagram", ...messages].join("\n"),
      events + 2,
      "more than 1000 messages, notes and blocks: the diagram is too large to draw",
    );
  });

  test("mind map nodes", () => {
    const leaves = range(mindmapNodes).map((i) => `    n${i}`);
    tooLarge(
      ["mindmap", "  root", ...leaves].join("\n"),
      mindmapNodes + 2,
      "more than 300 nodes: the diagram is too large to draw",
    );
    expect(diagramOf(["mindmap", "  root", ...leaves.slice(1)].join("\n")).problems).toEqual([]);
  });

  test("the laid-out area, found only by laying out", () => {
    const wide = range(nodes - 1).map((i) => `  root --> n${i}[A label wide enough to fill a box]`);
    const source = ["flowchart TD", ...wide].join("\n");
    tooLarge(source, 1, "laid out, the diagram passes 500000 cells: it is too large to draw");
    expect(checkDiagram(source).problems).toEqual([]);
  });
});

describe("a sequence diagram over the cell limit, within every other limit", () => {
  const wide = range(participants - 1).map((i) => `  p${i}->>p${i + 1}: ${"m".repeat(60)}`);

  test("tall notes give no scene", () => {
    const notes = range(events - wide.length).map(
      () => "Note over p0:a\\nb\\nc\\nd\\ne\\nf\\ng\\nh",
    );
    const source = ["sequenceDiagram", ...wide, ...notes].join("\n");
    expect(source.length).toBeLessThan(DIAGRAM_LIMITS.sourceLength);
    tooLarge(source, 1, "laid out, the diagram passes 500000 cells: it is too large to draw");
  });

  test("dividers across every lifeline give no scene, and none of their millions of cells is made", () => {
    const dividers = range(events - wide.length - 3).map(() => "  else y");
    const source = [
      "sequenceDiagram",
      ...wide,
      "  alt x",
      "  p0->>p39: hi",
      ...dividers,
      "  end",
    ].join("\n");
    tooLarge(source, 1, "laid out, the diagram passes 500000 cells: it is too large to draw");
  });
});

describe("routing stops at its step budget", () => {
  test("a fan-in whose blocked routes would each search the whole grid finishes", () => {
    const diagram = diagramOf(fanIn());
    expect(diagram.problems).toEqual([]);
    expect(diagram.scene).not.toBeNull();
    expect(diagram.notes).toEqual(["66 edges have no route"]);
  });
});

describe("hostile lines, far longer than a fence may be, parse in linear time", () => {
  const N = 300_000;
  const spaces = " ".repeat(N);
  const lines = (header: string, bodies: readonly string[]) =>
    bodies.map((body) => readSource(`${header}\n${body}`));

  test("flowchart", () => {
    for (const source of lines("flowchart TD", [
      "a".repeat(N),
      `a--${spaces}`,
      `a -- ${"-x ".repeat(N / 3)}`,
      `a${"[".repeat(N)}`,
      `a["${'"'.repeat(N)}`,
      `a -->${spaces}!`,
      `a -. ${". ".repeat(N / 2)}`,
      `a == ${"= ".repeat(N / 2)}`,
      `a -->|${"|".repeat(N)}`,
      `a[<br${spaces}x]`,
      `a[${"x ".repeat(N / 2)}]`,
      `subgraph x [${spaces}`,
      `subgraph ${"x".repeat(N)}${spaces}[`,
      `direction${spaces}!`,
      `${"a & ".repeat(N / 4)}`,
    ])) {
      expect(parseFlowchart(source).findings.problems.length).toBeGreaterThanOrEqual(0);
    }
  });

  test("state diagram", () => {
    for (const source of lines("stateDiagram-v2", [
      `A${spaces}-->${spaces}!`,
      `[*]${spaces}x`,
      `state "${spaces}`,
      `state A${spaces}x`,
      `state ${"A".repeat(N)}${spaces}<<choice>>${spaces}!`,
      `note left of A${spaces}x`,
      `A${spaces}:${spaces}`,
      `${"A".repeat(N)}-->`,
    ])) {
      expect(parseState(source).findings.problems.length).toBeGreaterThanOrEqual(0);
    }
  });

  test("C4", () => {
    for (const source of lines("C4Context", [
      `Rel(${'",'.repeat(N / 2)})`,
      `X(${") ".repeat(N / 2)}`,
      `System(a, ${'"'.repeat(N)})`,
      `System(${"a,".repeat(N / 2)}) {`,
      `title${spaces}x`,
      `${"A".repeat(N)}(`,
    ])) {
      expect(parseC4(source, "full").findings.problems.length).toBeGreaterThanOrEqual(0);
    }
  });

  test("sequence diagram", () => {
    for (const source of lines("sequenceDiagram", [
      `A->>${spaces}!`,
      `A${spaces}->>${spaces}+${spaces}B${spaces}!`,
      `Note over${spaces}`,
      `Note over A${", A".repeat(N / 3)}: x`,
      `participant A as${spaces}`,
      `participant ${"A".repeat(N)}${spaces}as`,
      `activate${spaces}!`,
      `${"A".repeat(N)}->>${"B".repeat(N)}`,
      `loop${spaces}`,
    ])) {
      expect(parseSequence(source).findings.problems.length).toBeGreaterThanOrEqual(0);
    }
  });

  test("ER diagram", () => {
    const top = lines("erDiagram", [
      "A".repeat(N),
      `A${spaces}||--o{${spaces}B${spaces}:${spaces}`,
      `A ||--o{ B :${spaces}"${spaces}`,
      `A${spaces}${"one or more ".repeat(N / 12)}`,
      `A ${"1 to ".repeat(N / 5)}`,
      `A${"[".repeat(N)}`,
      `A["${'"'.repeat(N)}`,
      `A[${"]".repeat(N)}`,
      `A:::${"a,".repeat(N / 2)}`,
      `"${spaces}`,
      `A${spaces}{${spaces}`,
      `direction${spaces}!`,
      `title${spaces}x`,
      `${"A-".repeat(N / 2)}`,
    ]);
    const attributes = lines("erDiagram\n  A {", [
      `int${spaces}x${spaces}`,
      `int x ${"PK, ".repeat(N / 4)}`,
      `int x ${"PK ".repeat(N / 3)}`,
      `int x "${spaces}`,
      `${"t[]".repeat(N / 3)} ${"n()".repeat(N / 3)}`,
      `int *${"*".repeat(N)}`,
      `int${"?".repeat(N)}`,
    ]);
    for (const source of [...top, ...attributes]) {
      expect(parseEr(source, "full").findings.problems.length).toBeGreaterThanOrEqual(0);
    }
  });

  test("mind map", () => {
    const top = lines("mindmap", [
      "a".repeat(N),
      `${spaces}a`,
      `a${"[".repeat(N)}`,
      `a${"(".repeat(N)}`,
      `a${"))".repeat(N / 2)}`,
      `a${"{".repeat(N)}`,
      `a["${'"'.repeat(N)}`,
      `a["\`${"`".repeat(N)}`,
      `a[x]${"::icon()".repeat(N / 8)}`,
      `a[x]${"::icon(".repeat(N / 7)}`,
      `a[x]${spaces}${":::".repeat(N / 3)}`,
      `${"::icon(".repeat(N / 7)}`,
      `a${"::".repeat(N / 2)}`,
      `a[${"<br>".repeat(N / 4)}]`,
      `a[${"x ".repeat(N / 2)}]`,
    ]);
    const deep = readSource(
      ["mindmap", ...range(N / 100).map((i) => `${" ".repeat(i % 50)}n${i}`)].join("\n"),
    );
    const unclosed = readSource(
      ["mindmap", "root", ...range(N / 10).map(() => '  a["`x')].join("\n"),
    );
    // Each line's string closes on the last line, which then lacks the shape's `]`.
    const closedLate = readSource(
      ["mindmap", "root", ...range(N / 3).map(() => '  a["`x'), '  end`"'].join("\n"),
    );
    for (const source of [...top, deep, unclosed, closedLate]) {
      expect(parseMindmap(source).findings.problems.length).toBeGreaterThanOrEqual(0);
    }
  });

  test("front matter, comments and accessibility lines", () => {
    for (const text of [
      `---\n${"title: x\n".repeat(N / 8)}`,
      "%%".repeat(N),
      `accDescr {${spaces}`,
      `accTitle${spaces}`,
      `flowchart${spaces}TD`,
      `${";".repeat(N)}`,
    ]) {
      expect(readSource(text).lines.length).toBeGreaterThan(0);
    }
  });
});
