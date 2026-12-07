import { parseC4 } from "./c4.ts";
import { parseEr } from "./er.ts";
import { type ParsedGraph, parseFlowchart } from "./flowchart.ts";
import { type ParsedMindmap, parseMindmap } from "./mindmap.ts";
import { parseSequence } from "./sequence.ts";
import {
  type Detail,
  DIAGRAM_LIMITS,
  type DiagramKind,
  type DiagramProblem,
  readSource,
  type SourceLines,
} from "./source.ts";
import { parseState } from "./state.ts";

/**
 * Parsing with no layout or routing, in a module of its own so that `page check` loads only the
 * parsers.
 */

export interface DiagramCheck {
  /** Null for a kind that is not drawn. */
  readonly kind: DiagramKind | null;
  /** Problems about the source, in line order. */
  readonly problems: readonly DiagramProblem[];
}

export const tooLong = (): DiagramProblem => ({
  line: 1,
  rule: "too-large",
  message: `more than ${DIAGRAM_LIMITS.sourceLength} characters: the diagram is too large to draw`,
});

export const byLine = (problems: readonly DiagramProblem[]) =>
  [...problems].sort((a, b) => a.line - b.line);

type Parsed =
  | { readonly kind: "graph"; readonly graph: ParsedGraph }
  | { readonly kind: "sequence"; readonly sequence: ReturnType<typeof parseSequence> }
  | { readonly kind: "mindmap"; readonly mindmap: ParsedMindmap };

export function parse(source: SourceLines, kind: DiagramKind, detail: Detail): Parsed {
  switch (kind) {
    case "flowchart":
      return { kind: "graph", graph: parseFlowchart(source, detail) };
    case "state":
      return { kind: "graph", graph: parseState(source, detail) };
    case "c4":
      return { kind: "graph", graph: parseC4(source, detail) };
    case "sequence":
      return { kind: "sequence", sequence: parseSequence(source) };
    case "er":
      return { kind: "graph", graph: parseEr(source, detail) };
    case "mindmap":
      return { kind: "mindmap", mindmap: parseMindmap(source) };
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
  const findings =
    parsed.kind === "graph"
      ? parsed.graph.findings
      : parsed.kind === "sequence"
        ? parsed.sequence.findings
        : parsed.mindmap.findings;
  return { kind: lines.kind, problems: byLine(findings.problems) };
}
