import { byLine, type DiagramCheck, parse, tooLong } from "./check.ts";
import { graphScene, NOTES_EACH } from "./graph-scene.ts";
import type { Mindmap } from "./mindmap.ts";
import { mindmapScene } from "./mindmap-scene.ts";
import type { Scene } from "./scene.ts";
import { sequenceScene } from "./sequence-scene.ts";
import { type Detail, DIAGRAM_LIMITS, type DiagramProblem, readSource } from "./source.ts";

export interface Diagram extends DiagramCheck {
  /** The front matter's title, or a `title` line's. */
  readonly title: string | null;
  /** Null for a kind that is not drawn, a source over a limit, or one with no box but frames. */
  readonly scene: Scene | null;
  /** About the drawing, not the source: shown under the diagram. */
  readonly notes: readonly string[];
  /** A mind map's tree, which the full-screen view lays out again as it collapses nodes. */
  readonly mindmap?: Mindmap;
}

const NOTHING_COLLAPSED: ReadonlySet<string> = new Set();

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
      scene: withBoxes(scene),
      problems: byLine([...findings.problems, ...over]),
      notes: findings.notes,
    };
  }
  if (parsed.kind === "mindmap") {
    const { mindmap, findings } = parsed.mindmap;
    const scene =
      mindmap === null ? null : mindmapScene(mindmap, NOTHING_COLLAPSED, DIAGRAM_LIMITS.cells);
    const over = mindmap !== null && scene === null ? [tooWide()] : [];
    return {
      kind,
      title: lines.title,
      scene,
      problems: byLine([...findings.problems, ...over]),
      notes: findings.notes,
      ...(mindmap === null || scene === null ? {} : { mindmap }),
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
    scene: withBoxes(drawn.scene),
    problems: byLine(findings.problems),
    notes: [...findings.notes, ...drawn.notes],
  };
}

/** A scene with no box but frames draws as its source, as a fence with no scene does. */
function withBoxes(scene: Scene | null): Scene | null {
  return scene === null || scene.boxes.every((box) => box.shape === "frame") ? null : scene;
}

/**
 * The fence's problems as lines to show with its diagram, at their page lines given the page line
 * of the fence's first content line, or at their lines in the fence given 0; more than a few are
 * one line.
 */
export function problemLines(problems: readonly DiagramProblem[], fenceLine: number): string[] {
  const at = (problem: DiagramProblem) =>
    fenceLine > 0 ? `line ${fenceLine + problem.line - 1}` : `diagram line ${problem.line}`;
  const first = problems[0];
  if (first === undefined) return [];
  if (problems.length > NOTES_EACH) {
    return [`${problems.length} problems, first at ${at(first)}: ${first.message}`];
  }
  return problems.map((problem) => `${at(problem)}: ${problem.message}`);
}
