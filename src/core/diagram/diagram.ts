import { parseC4 } from "./c4.ts";
import { type ParsedGraph, parseFlowchart } from "./flowchart.ts";
import { graphScene } from "./graph-scene.ts";
import type { Scene } from "./scene.ts";
import { parseSequence, sequenceScene } from "./sequence.ts";
import {
  type Detail,
  DIAGRAM_LIMITS,
  type DiagramKind,
  type DiagramProblem,
  readSource,
  type SourceLines,
} from "./source.ts";
import { parseState } from "./state.ts";

export interface DiagramCheck {
  /** Null for a kind that is not drawn. */
  readonly kind: DiagramKind | null;
  /** Problems about the source, in line order. */
  readonly problems: readonly DiagramProblem[];
}

export interface Diagram extends DiagramCheck {
  /** The front matter's title, or a `title` line's. */
  readonly title: string | null;
  /** Null for a kind that is not drawn, or a source over a limit. */
  readonly scene: Scene | null;
  /** About the drawing, not the source: shown under the diagram. */
  readonly notes: readonly string[];
}

const tooLong = (): DiagramProblem => ({
  line: 1,
  rule: "too-large",
  message: `more than ${DIAGRAM_LIMITS.sourceLength} characters: the diagram is too large to draw`,
});

const byLine = (problems: readonly DiagramProblem[]) =>
  [...problems].sort((a, b) => a.line - b.line);

type Parsed =
  | { readonly kind: "graph"; readonly graph: ParsedGraph }
  | { readonly kind: "sequence"; readonly sequence: ReturnType<typeof parseSequence> };

function parse(source: SourceLines, kind: DiagramKind, detail: Detail): Parsed {
  switch (kind) {
    case "flowchart":
      return { kind: "graph", graph: parseFlowchart(source) };
    case "state":
      return { kind: "graph", graph: parseState(source) };
    case "c4":
      return { kind: "graph", graph: parseC4(source, detail) };
    case "sequence":
      return { kind: "sequence", sequence: parseSequence(source) };
  }
}

/** The problems of a fence's source, with no layout or routing: what a page check reports. */
export function checkDiagram(source: string): DiagramCheck {
  if (source.length > DIAGRAM_LIMITS.sourceLength) {
    const kind = readSource(source.slice(0, DIAGRAM_LIMITS.sourceLength)).kind;
    return { kind, problems: kind === null ? [] : [tooLong()] };
  }
  const lines = readSource(source);
  if (lines.kind === null) return { kind: null, problems: [] };
  const parsed = parse(lines, lines.kind, "full");
  const findings = parsed.kind === "graph" ? parsed.graph.findings : parsed.sequence.findings;
  return { kind: lines.kind, problems: byLine(findings.problems) };
}

/**
 * A fence's diagram: its kind, title, scene, problems and notes. The same source and detail give
 * the same scene.
 */
export function diagramOf(source: string, detail: Detail = "full"): Diagram {
  if (source.length > DIAGRAM_LIMITS.sourceLength) {
    const head = readSource(source.slice(0, DIAGRAM_LIMITS.sourceLength));
    return {
      kind: head.kind,
      title: null,
      scene: null,
      problems: head.kind === null ? [] : [tooLong()],
      notes: [],
    };
  }
  const lines = readSource(source);
  const { kind } = lines;
  if (kind === null) return { kind, title: lines.title, scene: null, problems: [], notes: [] };
  const parsed = parse(lines, kind, detail);
  const tooWide = (): DiagramProblem => ({
    line: lines.header + 1,
    rule: "too-large",
    message: `laid out, the diagram passes ${DIAGRAM_LIMITS.cells} cells: it is too large to draw`,
  });
  if (parsed.kind === "sequence") {
    const { model, findings, title } = parsed.sequence;
    const scene = model === null ? null : sequenceScene(model, DIAGRAM_LIMITS.cells);
    const over = model !== null && scene === null ? [tooWide()] : [];
    return {
      kind,
      title: title ?? lines.title,
      scene,
      problems: byLine([...findings.problems, ...over]),
      notes: findings.notes,
    };
  }
  const { spec, findings } = parsed.graph;
  const title = parsed.graph.title ?? lines.title;
  if (spec === null) {
    return { kind, title, scene: null, problems: byLine(findings.problems), notes: findings.notes };
  }
  const drawn = graphScene(spec, DIAGRAM_LIMITS.cells);
  if (drawn === null) {
    return {
      kind,
      title,
      scene: null,
      problems: byLine([...findings.problems, tooWide()]),
      notes: findings.notes,
    };
  }
  return {
    kind,
    title,
    scene: drawn.scene,
    problems: byLine(findings.problems),
    notes: [...findings.notes, ...drawn.notes],
  };
}
