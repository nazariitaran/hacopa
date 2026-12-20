import { fit, oneLine, wrap } from "../../drawing/text.ts";
import {
  edgeLabel,
  LABEL_LINES,
  LABEL_WIDTH,
  labelLines,
  labelText,
  type ParsedGraph,
} from "./flowchart.ts";
import type { GraphEdge, GraphGroup, GraphNode } from "./graph-scene.ts";
import {
  type Detail,
  DIAGRAM_LIMITS,
  Findings,
  isDirection,
  isTopDown,
  overLimit,
  type SourceLines,
  unquote,
} from "./source.ts";

/**
 * Mermaid's state diagram: `[*]` start and end per scope, transitions with events, composite
 * states, descriptions, choices. Notes and concurrent regions are read but not drawn.
 */

const ID = "[\\p{L}\\p{N}_]+";
const STATE = `\\[\\*\\]|${ID}`;
const TRANSITION = new RegExp(`^(${STATE})\\s*-->\\s*(${STATE})\\s*(?::(.*))?$`, "u");
const ALIAS = new RegExp(`^state\\s+"([^"]*)"\\s+as\\s+(${ID})\\s*(\\{)?$`, "u");
const DECLARED = new RegExp(`^state\\s+(${ID})\\s*(?:<<(choice|fork|join)>>\\s*)?(\\{)?$`, "u");
const DESCRIBED = new RegExp(`^(${ID})\\s*:(.*)$`, "u");
const NOTE = new RegExp(`^note\\s+(left|right)\\s+of\\s+${ID}(\\s*:.*)?$`, "u");
const SKIPPED = /^(classDef|class|style)(\s|$)/;
const DESCRIPTION_LINES = 4;
const GROUP_LABEL_WIDTH = 40;

export function parseState(source: SourceLines, detail: Detail = "full"): ParsedGraph {
  const short = detail === "short";
  const findings = new Findings();
  const nodes = new Map<string, GraphNode>();
  const groups: GraphGroup[] = [];
  const groupIds = new Set<string>();
  const edges: Array<GraphEdge & { line: number }> = [];
  const stack: Array<{ id: string; line: number }> = [];
  const { lines, header } = source;
  const scope = () => stack[stack.length - 1]?.id;

  const add = (index: number, node: GraphNode) => {
    if (!nodes.has(node.id) && nodes.size >= DIAGRAM_LIMITS.nodes) {
      findings.large(index, overLimit("states", DIAGRAM_LIMITS.nodes));
      return;
    }
    nodes.set(node.id, node);
  };
  const state = (name: string, side: "from" | "to", index: number): string => {
    if (name === "[*]") {
      const id = `${side === "from" ? "start" : "end"}:${scope() ?? ""}`;
      if (!nodes.has(id)) {
        add(index, {
          id,
          shape: side === "from" ? "start" : "end",
          tone: "marker",
          lines: [],
          group: scope(),
          w: 3,
          h: 1,
        });
      }
      return id;
    }
    if (!nodes.has(name)) {
      add(index, {
        id: name,
        shape: "round",
        tone: "node",
        lines: [{ text: fit(name, LABEL_WIDTH) }],
        group: scope(),
      });
    }
    return name;
  };
  const open = (id: string, label: string, index: number) => {
    if (!groupIds.has(id)) {
      if (groups.length >= DIAGRAM_LIMITS.groups) {
        findings.large(index, overLimit("composite states", DIAGRAM_LIMITS.groups));
        return;
      }
      groupIds.add(id);
      groups.push({
        id,
        label: fit(oneLine(label), GROUP_LABEL_WIDTH),
        parent: scope(),
        tone: "group",
      });
    }
    stack.push({ id, line: index });
  };

  let inNote = -1;
  for (let index = header + 1; index < lines.length && !findings.tooLarge; index++) {
    const line = lines[index] ?? "";
    if (inNote >= 0) {
      if (line === "end note") inNote = -1;
      continue;
    }
    if (line === "" || SKIPPED.test(line)) continue;
    const turned = /^direction\s+(\S+)$/.exec(line);
    if (turned !== null) {
      const word = turned[1] ?? "";
      if (!isDirection(word)) findings.syntax(index, "a direction is TB, TD, BT, LR or RL");
      else if (!isTopDown(word)) findings.note("drawn top to bottom");
      continue;
    }
    if (line === "}") {
      if (stack.pop() === undefined) findings.syntax(index, "`}` closes no composite state");
      continue;
    }
    if (line === "--") {
      findings.note("concurrent regions are drawn as one");
      continue;
    }
    const note = NOTE.exec(line);
    if (note !== null) {
      findings.note("notes are not drawn");
      if (note[2] === undefined) inNote = index;
      continue;
    }
    const transition = TRANSITION.exec(line);
    if (transition !== null) {
      if (edges.length >= DIAGRAM_LIMITS.edges) {
        findings.large(index, overLimit("transitions", DIAGRAM_LIMITS.edges));
        break;
      }
      const from = state(transition[1] ?? "", "from", index);
      const to = state(transition[2] ?? "", "to", index);
      const event = transition[3];
      edges.push({
        from,
        to,
        label: event === undefined ? undefined : edgeLabel(event),
        line: index,
      });
      continue;
    }
    const alias = ALIAS.exec(line);
    if (alias !== null) {
      const id = alias[2] ?? "";
      const label = alias[1] ?? id;
      if (alias[3] !== undefined) open(id, label, index);
      else
        add(index, {
          id,
          shape: "round",
          tone: "node",
          lines: labelLines(label, LABEL_WIDTH, short ? 1 : LABEL_LINES),
          ...(short ? { name: labelText(label) } : {}),
          group: nodes.get(id)?.group ?? scope(),
        });
      continue;
    }
    const declared = DECLARED.exec(line);
    if (declared !== null) {
      const id = declared[1] ?? "";
      if (declared[3] !== undefined) open(id, id, index);
      else if (declared[2] === "choice") {
        add(index, {
          id,
          shape: "diamond",
          tone: "decision",
          lines: [{ text: "" }],
          group: nodes.get(id)?.group ?? scope(),
          w: 5,
          h: 3,
        });
      } else state(id, "from", index);
      continue;
    }
    const described = DESCRIBED.exec(line);
    if (described !== null) {
      const id = state(described[1] ?? "", "from", index);
      const node = nodes.get(id);
      const text = unquote(described[2] ?? "");
      if (node !== undefined && text !== "" && !short) {
        const extra = wrap(text, LABEL_WIDTH).map((t) => ({ text: t, style: "meta" as const }));
        const lines = [...node.lines, ...extra].slice(0, 1 + DESCRIPTION_LINES);
        nodes.set(id, { ...node, lines });
      }
      continue;
    }
    findings.syntax(index, "this line is not state diagram syntax hacopa reads");
  }
  if (findings.tooLarge) return { spec: null, findings };
  if (inNote >= 0) findings.syntax(inNote, "a note is never closed with `end note`");
  for (const open of stack)
    findings.syntax(open.line, "a composite state is never closed with `}`");

  // A transition to a composite state goes to its start, one from it leaves from its end.
  const kept: GraphEdge[] = [];
  for (const edge of edges) {
    let { from, to } = edge;
    if (groupIds.has(to)) {
      if (!nodes.has(`start:${to}`)) {
        findings.note(`a transition into ${to} is not drawn: it has no [*] start`);
        continue;
      }
      to = `start:${to}`;
    }
    if (groupIds.has(from)) {
      if (!nodes.has(`end:${from}`)) {
        findings.note(`a transition out of ${from} is not drawn: it has no [*] end`);
        continue;
      }
      from = `end:${from}`;
    }
    if (from === to) {
      findings.note(`a transition from ${from} to itself is not drawn`);
      continue;
    }
    kept.push({ from, to, label: edge.label });
  }
  for (const id of groupIds) nodes.delete(id);

  return {
    spec: {
      nodes: [...nodes.values()],
      groups,
      edges: kept,
      gapX: 6,
      gapY: 3,
      labelsNearSource: false,
      edgeLabels: !short,
    },
    findings,
  };
}
