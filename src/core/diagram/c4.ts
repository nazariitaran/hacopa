import { EDGE_LABEL_WIDTH, LABEL_WIDTH, type ParsedGraph } from "./flowchart.ts";
import type { GraphEdge, GraphGroup, GraphNode } from "./graph-scene.ts";
import type { SceneLine, Shape, Tone } from "./scene.ts";
import {
  type Detail,
  DIAGRAM_LIMITS,
  Findings,
  overLimit,
  type SourceLines,
  unquote,
} from "./source.ts";
import { fit, oneLine, wrap } from "./text.ts";

/**
 * Mermaid's C4 syntax: people, systems, containers and components (with their `Db`, `Queue` and
 * `_Ext` forms), boundaries and relationships. Style and layout calls are skipped.
 */

interface ElementKind {
  readonly shape: Shape;
  readonly tone: Tone;
  readonly type: string;
  /** Its third argument is a technology, before the description. */
  readonly technology: boolean;
}

const ELEMENTS = new Map<string, ElementKind>();
function element(
  name: string,
  shape: Shape,
  tone: Tone,
  type: string,
  technology: boolean,
  external: string,
) {
  ELEMENTS.set(name, { shape, tone, type, technology });
  ELEMENTS.set(`${name}_Ext`, { shape, tone: "external", type: external, technology });
}
element("Person", "person", "person", "Person", false, "External person");
element("System", "round", "node", "Software system", false, "External system");
element("SystemDb", "cylinder", "store", "Database", false, "External database");
element("SystemQueue", "rect", "store", "Queue", false, "External queue");
for (const level of ["Container", "Component"]) {
  element(
    level,
    level === "Container" ? "round" : "rect",
    "node",
    level,
    true,
    `External ${level.toLowerCase()}`,
  );
  element(`${level}Db`, "cylinder", "store", "Database", true, "External database");
  element(`${level}Queue`, "rect", "store", "Queue", true, "External queue");
}

/** A boundary and the kind its label names, if any. */
const BOUNDARIES = new Map<string, string>([
  ["Boundary", ""],
  ["Enterprise_Boundary", "Enterprise"],
  ["System_Boundary", "System"],
  ["Container_Boundary", "Container"],
  ["Deployment_Node", ""],
  ["Node", ""],
  ["Node_L", ""],
  ["Node_R", ""],
]);

const RELATIONSHIPS = new Set([
  "Rel",
  "BiRel",
  "Rel_U",
  "Rel_Up",
  "Rel_D",
  "Rel_Down",
  "Rel_L",
  "Rel_Left",
  "Rel_R",
  "Rel_Right",
  "Rel_Back",
  "RelIndex",
]);

const SKIPPED = /^(Update\w*|Add\w*Tag|Lay_\w+)$/;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const PLAIN_ID = /^[\w.-]{1,40}$/;
const DESCRIPTION_WIDTH = 26;
const DESCRIPTION_LINES = 4;
const LABEL_LINES = 3;
const GROUP_LABEL_WIDTH = 40;
const GAPS = { gapX: 8, gapY: 5 } as const;
/** With no labels or types to make room for, boxes can sit closer. */
const NAMES_GAPS = { gapX: 4, gapY: 3 } as const;

/** The arguments of `Name(a, "b, c", d)`; commas inside quotes do not split; `$name=` ones are left out. */
function args(text: string): string[] {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  for (const char of text) {
    if (char === '"') {
      quoted = !quoted;
      current += char;
    } else if (char === "," && !quoted) {
      out.push(current);
      current = "";
    } else current += char;
  }
  out.push(current);
  return out
    .map((arg) => arg.trim())
    .filter((arg) => !arg.startsWith("$"))
    .map(unquote);
}

/** `Name(…)` with an optional `{` after it, or null. */
function call(line: string): { name: string; body: string; opens: boolean } | null {
  let text = line;
  const opens = text.endsWith("{");
  if (opens) text = text.slice(0, -1).trimEnd();
  const paren = text.indexOf("(");
  if (paren < 0 || !text.endsWith(")")) return null;
  const name = text.slice(0, paren).trim();
  if (!NAME.test(name)) return null;
  return { name, body: text.slice(paren + 1, -1), opens };
}

const quoted = (id: string) => (PLAIN_ID.test(id) ? ` "${id}"` : "");

export function parseC4(source: SourceLines, detail: Detail): ParsedGraph {
  const findings = new Findings();
  const nodes = new Map<string, GraphNode>();
  const groups: GraphGroup[] = [];
  const relations: Array<{
    from: string;
    to: string;
    label: string;
    technology: string;
    line: number;
  }> = [];
  const stack: Array<{ id: string | undefined; line: number }> = [];
  const boundaryIds = new Set<string>();
  const { lines, header } = source;
  const scope = () => stack[stack.length - 1]?.id;
  let title: string | null = null;

  for (let index = header + 1; index < lines.length && !findings.tooLarge; index++) {
    const line = lines[index] ?? "";
    if (line === "") continue;
    if (line === "}") {
      if (stack.pop() === undefined) findings.syntax(index, "`}` closes no boundary");
      continue;
    }
    if (/^title(\s|$)/.test(line)) {
      const text = line.slice("title".length).trim();
      title = text === "" ? null : text;
      continue;
    }
    const parsed = call(line);
    if (parsed === null) {
      findings.syntax(index, "this line is not C4 syntax hacopa reads");
      continue;
    }
    const { name, body, opens } = parsed;
    if (SKIPPED.test(name)) continue;
    const a = args(body);
    if (RELATIONSHIPS.has(name)) {
      const [from = "", to = "", label = "", technology = ""] =
        name === "RelIndex" ? a.slice(1) : a;
      if (from === "" || to === "") {
        findings.syntax(index, "a relationship names the elements it joins first");
        continue;
      }
      if (relations.length >= DIAGRAM_LIMITS.edges) {
        findings.large(index, overLimit("relationships", DIAGRAM_LIMITS.edges));
        break;
      }
      relations.push({ from, to, label, technology, line: index });
      continue;
    }
    const id = a[0] ?? "";
    const boundary = BOUNDARIES.get(name);
    if (boundary !== undefined) {
      if (id === "") {
        findings.syntax(index, "a boundary's first argument is its alias");
        continue;
      }
      if (boundaryIds.has(id)) {
        // What it holds stays in the boundary around it, so `}` still closes the right one.
        findings.syntax(index, `the alias${quoted(id)} is already a boundary's`);
        if (opens) stack.push({ id: scope(), line: index });
        continue;
      }
      if (groups.length >= DIAGRAM_LIMITS.groups) {
        findings.large(index, overLimit("boundaries", DIAGRAM_LIMITS.groups));
        break;
      }
      const kind = a[2] ?? boundary;
      const label = `${a[1] || id}${kind === "" ? "" : ` [${kind}]`}`;
      groups.push({
        id,
        label: fit(oneLine(label), GROUP_LABEL_WIDTH),
        parent: scope(),
        tone: "group",
      });
      boundaryIds.add(id);
      if (opens) stack.push({ id, line: index });
      continue;
    }
    const kind = ELEMENTS.get(name);
    if (kind === undefined) {
      findings.syntax(index, `"${name}" is no C4 element hacopa reads`);
      continue;
    }
    if (id === "") {
      findings.syntax(index, "an element's first argument is its alias");
      continue;
    }
    if (!nodes.has(id) && nodes.size >= DIAGRAM_LIMITS.nodes) {
      findings.large(index, overLimit("elements", DIAGRAM_LIMITS.nodes));
      break;
    }
    const label = oneLine(a[1] || id);
    const technology = kind.technology ? oneLine(a[2] ?? "") : "";
    const description = oneLine((kind.technology ? a[3] : a[2]) ?? "");
    const type = `[${kind.type}${technology === "" ? "" : `: ${technology}`}]`;
    const sceneLines: SceneLine[] = wrap(label, LABEL_WIDTH)
      .slice(0, LABEL_LINES)
      .map((text) => ({ text }));
    if (detail !== "names")
      sceneLines.push({ text: fit(type, DESCRIPTION_WIDTH + 4), style: "meta" });
    if (detail === "full" && description !== "") {
      const body = wrap(description, DESCRIPTION_WIDTH);
      if (body.length > DESCRIPTION_LINES) {
        body.length = DESCRIPTION_LINES;
        body[DESCRIPTION_LINES - 1] = fit(
          `${body[DESCRIPTION_LINES - 1] ?? ""}…`,
          DESCRIPTION_WIDTH,
        );
      }
      sceneLines.push(...body.map((text) => ({ text, style: "body" as const })));
    }
    nodes.set(id, {
      id,
      shape: kind.shape,
      tone: kind.tone,
      lines: sceneLines,
      group: scope(),
      detail: `${label} ${type}${description === "" ? "" : ` — ${description}`}`,
    });
  }
  if (findings.tooLarge) return { spec: null, findings, title };
  for (const open of stack) findings.syntax(open.line, "a boundary is never closed with `}`");

  const nameOf = (id: string) => oneLine(nodes.get(id)?.lines[0]?.text ?? id);
  const edges: GraphEdge[] = [];
  for (const { from, to, label, technology, line } of relations) {
    const missing = [from, to].find((id) => !nodes.has(id));
    if (missing !== undefined) {
      findings.syntax(line, `the relationship names${quoted(missing)}, which is no element`);
      continue;
    }
    if (from === to) {
      findings.note(`a relationship from ${nameOf(from)} to itself is not drawn`);
      continue;
    }
    const text = oneLine(label);
    const tech = oneLine(technology);
    const shown = detail === "full" && tech !== "" && text !== "" ? `${text} [${tech}]` : text;
    edges.push({
      from,
      to,
      label: shown === "" ? undefined : fit(shown, EDGE_LABEL_WIDTH),
      dashed: true,
      detail: `${nameOf(from)} → ${nameOf(to)}${text === "" ? "" : `: ${text}`}${tech === "" ? "" : ` [${tech}]`}`,
    });
  }
  return {
    spec: {
      nodes: [...nodes.values()],
      groups,
      edges,
      ...(detail === "names" ? NAMES_GAPS : GAPS),
      labelsNearSource: false,
      edgeLabels: detail !== "names",
    },
    findings,
    title,
  };
}
