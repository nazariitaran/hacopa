import { byLine, type DiagramCheck, parse, tooLong } from "./check.ts";
import { graphScene } from "./graph-scene.ts";
import type { Scene } from "./scene.ts";
import { sequenceScene } from "./sequence-scene.ts";
import { type Detail, DIAGRAM_LIMITS, type DiagramProblem, readSource } from "./source.ts";

export interface Diagram extends DiagramCheck {
  /** The front matter's title, or a `title` line's. */
  readonly title: string | null;
  /** Null for a kind that is not drawn, or a source over a limit. */
  readonly scene: Scene | null;
  /** About the drawing, not the source: shown under the diagram. */
  readonly notes: readonly string[];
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
