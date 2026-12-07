import type { GraphEdge, GraphGroup, GraphNode, GraphSpec } from "./graph-scene.ts";
import type { SceneLine, Shape, Tone } from "./scene.ts";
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
import { fit, oneLine, wrap } from "./text.ts";

/**
 * Mermaid's flowchart: node shapes, labelled links, chains, `&` lists and subgraphs. Styling and
 * click lines are skipped.
 */

export const LABEL_WIDTH = 24;
export const LABEL_LINES = 8;
export const EDGE_LABEL_WIDTH = 32;
export const GROUP_LABEL_WIDTH = 40;

const BREAK = /<br\s*\/?>|\\n/i;

/** A label as lines: quotes off, `<br>` and `\n` break it, wrapped, at most `LABEL_LINES`. */
export function labelLines(text: string, width = LABEL_WIDTH, max = LABEL_LINES): SceneLine[] {
  const parts = unquote(text).split(BREAK);
  const lines = parts.flatMap((part) => wrap(part, width));
  if (lines.length > max) {
    lines.length = max;
    lines[max - 1] = fit(`${lines[max - 1] ?? ""}…`, width);
  }
  return (lines.length === 0 ? [""] : lines).map((line) => ({ text: line }));
}

/** A label on one line, uncut, as details give it. */
export function labelText(text: string): string {
  return oneLine(unquote(text).split(BREAK).join(" "));
}

export function edgeLabel(text: string): string | undefined {
  const label = fit(oneLine(unquote(text)), EDGE_LABEL_WIDTH);
  return label === "" ? undefined : label;
}

interface ShapeSpec {
  readonly open: string;
  readonly close: readonly string[];
  readonly shape: Shape;
  readonly tone: Tone;
}

/** Longest opening first, so `((` is not read as `(`. */
const SHAPES: readonly ShapeSpec[] = [
  { open: "(((", close: [")))"], shape: "round", tone: "node" },
  { open: "([", close: ["])"], shape: "stadium", tone: "terminal" },
  { open: "((", close: ["))"], shape: "round", tone: "node" },
  { open: "(", close: [")"], shape: "round", tone: "node" },
  { open: "[[", close: ["]]"], shape: "rect", tone: "node" },
  { open: "[(", close: [")]"], shape: "cylinder", tone: "store" },
  { open: "[/", close: ["/]", "\\]"], shape: "rect", tone: "node" },
  { open: "[\\", close: ["\\]", "/]"], shape: "rect", tone: "node" },
  { open: "[", close: ["]"], shape: "rect", tone: "node" },
  { open: "{{", close: ["}}"], shape: "rect", tone: "node" },
  { open: "{", close: ["}"], shape: "diamond", tone: "decision" },
  { open: ">", close: ["]"], shape: "rect", tone: "node" },
];

const ID_CHAR = /[\p{L}\p{N}_]/u;
const SKIPPED = /^(classDef|class|style|linkStyle|click)(\s|$)/;

interface NodeRef {
  readonly id: string;
  readonly shape?: ShapeSpec;
  readonly label?: string;
}

interface Link {
  readonly label: string | undefined;
  readonly dashed: boolean;
  readonly arrow: boolean;
}

/** A small scanner over one statement; every step moves forward, so a line costs linear time. */
class Scanner {
  i = 0;
  constructor(readonly s: string) {}

  spaces(): void {
    while (this.i < this.s.length && (this.s[this.i] === " " || this.s[this.i] === "\t")) this.i++;
  }

  done(): boolean {
    this.spaces();
    return this.i >= this.s.length;
  }

  id(): string | null {
    const start = this.i;
    while (this.i < this.s.length) {
      const c = this.s.codePointAt(this.i) ?? 0;
      const char = String.fromCodePoint(c);
      if (!ID_CHAR.test(char)) break;
      this.i += char.length;
    }
    return this.i > start ? this.s.slice(start, this.i) : null;
  }

  /** A node, its shape and label if written; null when it is not one. */
  node(): NodeRef | null {
    const id = this.id();
    if (id === null) return null;
    const spec = SHAPES.find((shape) => this.s.startsWith(shape.open, this.i));
    if (spec === undefined) {
      this.classSuffix();
      return { id };
    }
    const from = this.i + spec.open.length;
    let end = -1;
    let label = "";
    if (this.s[from] === '"') {
      const quote = this.s.indexOf('"', from + 1);
      if (quote < 0) return null;
      const close = spec.close.find((c) => this.s.startsWith(c, quote + 1));
      if (close === undefined) return null;
      label = this.s.slice(from, quote + 1);
      end = quote + 1 + close.length;
    } else {
      let at = -1;
      let length = 0;
      for (const close of spec.close) {
        const k = this.s.indexOf(close, from);
        if (k >= 0 && (at < 0 || k < at)) {
          at = k;
          length = close.length;
        }
      }
      if (at < 0) return null;
      label = this.s.slice(from, at);
      end = at + length;
    }
    this.i = end;
    this.classSuffix();
    return { id, shape: spec, label };
  }

  private classSuffix(): void {
    if (!this.s.startsWith(":::", this.i)) return;
    this.i += 3;
    while (this.i < this.s.length && /[\w-]/.test(this.s[this.i] ?? "")) this.i++;
  }

  /** `a & b & c` */
  nodes(): NodeRef[] | null {
    const list: NodeRef[] = [];
    for (;;) {
      this.spaces();
      const node = this.node();
      if (node === null) return null;
      list.push(node);
      this.spaces();
      if (this.s[this.i] !== "&") return list;
      this.i++;
    }
  }

  /** A link: `-->`, `---`, `-.->`, `==>`, longer forms, text inside or between pipes. */
  link(): Link | null {
    this.spaces();
    const s = this.s;
    if (s[this.i] === "<") this.i++;
    const c = s[this.i];
    if (c !== "-" && c !== "=") return null;
    let label: string | undefined;
    let dashed = false;
    let arrow = false;
    if (c === "-" && s[this.i + 1] === ".") {
      // -.->, -..-, -. text .->
      dashed = true;
      let k = this.i + 1;
      while (s[k] === ".") k++;
      if (s[k] === "-") {
        this.i = k + 1;
        arrow = this.end();
      } else {
        const close = s.indexOf(".-", k);
        if (close < 0) return null;
        label = s.slice(k, close);
        this.i = close + 2;
        arrow = this.end();
      }
    } else {
      let k = this.i;
      while (s[k] === c) k++;
      const run = k - this.i;
      if (run < 2) return null;
      this.i = k;
      if (this.end()) arrow = true;
      else if (run === 2) {
        // -- text -->, == text ==>
        const close = this.closing(c);
        if (close === null) return null;
        label = s.slice(k, close.at);
        this.i = close.after;
        arrow = this.end();
      }
    }
    this.spaces();
    if (s[this.i] === "|") {
      const close = s.indexOf("|", this.i + 1);
      if (close < 0) return null;
      label = s.slice(this.i + 1, close);
      this.i = close + 1;
    }
    return { label, dashed, arrow };
  }

  /** An arrowhead: `>`, or Mermaid's cross and circle ends. */
  /** As Mermaid's lexer reads it, `x` or `o` right after a link ends it: `a---open` links to `pen`. */
  private end(): boolean {
    const c = this.s[this.i];
    if (c === ">" || c === "x" || c === "o") {
      this.i++;
      return true;
    }
    return false;
  }

  /** The closing run of a text link: two or more of `c`, at a space before it. */
  private closing(c: string): { at: number; after: number } | null {
    let k = this.s.indexOf(c + c, this.i);
    while (k >= 0) {
      const before = this.s[k - 1];
      if (before === " " || before === "\t") {
        let after = k;
        while (this.s[after] === c) after++;
        return { at: k, after };
      }
      k = this.s.indexOf(c + c, k + 1);
    }
    return null;
  }
}

export interface ParsedGraph {
  /** Null when the source passes a limit. */
  readonly spec: GraphSpec | null;
  readonly findings: Findings;
  /** A `title` line's text, for the kinds that have one. */
  readonly title?: string | null;
}

export function parseFlowchart(source: SourceLines, detail: Detail = "full"): ParsedGraph {
  const short = detail === "short";
  const findings = new Findings();
  const nodes = new Map<string, GraphNode>();
  const explicit = new Set<string>();
  const groups: GraphGroup[] = [];
  const groupIds = new Set<string>();
  const edges: GraphEdge[] = [];
  const stack: Array<{ id: string; line: number }> = [];
  const { lines, header } = source;
  const inGroup = () => stack[stack.length - 1]?.id;

  const headerWords = (lines[header] ?? "").split(/\s+/);
  const direction = headerWords[1];
  if (headerWords.length > 2 || (direction !== undefined && !isDirection(direction))) {
    findings.syntax(header, "a flowchart's first line is `flowchart` and a direction, such as TD");
  } else if (direction !== undefined && !isTopDown(direction)) {
    findings.note("drawn top to bottom");
  }

  const addNode = (ref: NodeRef, index: number): string => {
    const existing = nodes.get(ref.id);
    if (existing === undefined && nodes.size >= DIAGRAM_LIMITS.nodes) {
      findings.large(index, overLimit("nodes", DIAGRAM_LIMITS.nodes));
      return ref.id;
    }
    const group = existing?.group ?? inGroup();
    if (ref.shape !== undefined) {
      explicit.add(ref.id);
      nodes.set(ref.id, {
        id: ref.id,
        shape: ref.shape.shape,
        tone: ref.shape.tone,
        lines: labelLines(ref.label ?? "", LABEL_WIDTH, short ? 1 : LABEL_LINES),
        ...(short ? { name: labelText(ref.label ?? "") } : {}),
        group,
      });
    } else if (existing === undefined) {
      nodes.set(ref.id, {
        id: ref.id,
        shape: "rect",
        tone: "node",
        lines: [{ text: ref.id }],
        group,
      });
    } else if (existing.group === undefined && group !== undefined) {
      // As in Mermaid, a node mentioned inside a subgraph joins it, wherever it was first written.
      nodes.set(ref.id, { ...existing, group });
    }
    return ref.id;
  };

  for (let index = header + 1; index < lines.length && !findings.tooLarge; index++) {
    const line = lines[index] ?? "";
    if (line === "" || SKIPPED.test(line)) continue;
    if (line === "end") {
      if (stack.pop() === undefined) findings.syntax(index, "`end` closes no subgraph");
      continue;
    }
    if (/^subgraph(\s|$)/.test(line)) {
      if (groups.length >= DIAGRAM_LIMITS.groups) {
        findings.large(index, overLimit("subgraphs", DIAGRAM_LIMITS.groups));
        break;
      }
      const rest = line.slice("subgraph".length).trim();
      const titled = /^([\p{L}\p{N}_]+)\s*\[(.*)\]$/u.exec(rest);
      let id: string;
      let label: string;
      if (titled !== null) {
        id = titled[1] ?? "";
        label = unquote(titled[2] ?? "");
      } else if (/^[\p{L}\p{N}_]+$/u.test(rest)) {
        id = rest;
        label = rest;
      } else {
        id = `subgraph ${groups.length + 1}`;
        label = unquote(rest);
      }
      if (groupIds.has(id)) id = `${id} ${groups.length + 1}`;
      groupIds.add(id);
      groups.push({
        id,
        label: fit(oneLine(label), GROUP_LABEL_WIDTH),
        parent: inGroup(),
        tone: "group",
      });
      stack.push({ id, line: index });
      continue;
    }
    const turned = /^direction\s+(\S+)$/.exec(line);
    if (turned !== null) {
      const word = turned[1] ?? "";
      if (!isDirection(word)) findings.syntax(index, "a direction is TB, TD, BT, LR or RL");
      else if (!isTopDown(word)) findings.note("drawn top to bottom");
      continue;
    }

    const scanner = new Scanner(line);
    const understood = (): boolean => {
      const head = scanner.nodes();
      if (head === null) return false;
      let from = head;
      const pending: Array<{ from: NodeRef[]; to: NodeRef[]; link: Link }> = [];
      while (!scanner.done()) {
        const link = scanner.link();
        if (link === null) return false;
        const to = scanner.nodes();
        if (to === null) return false;
        pending.push({ from, to, link });
        from = to;
      }
      for (const ref of head) addNode(ref, index);
      for (const { from: a, to: b, link } of pending) {
        for (const ref of [...a, ...b]) addNode(ref, index);
        for (const x of a) {
          for (const y of b) {
            if (edges.length >= DIAGRAM_LIMITS.edges) {
              findings.large(index, overLimit("edges", DIAGRAM_LIMITS.edges));
              return true;
            }
            edges.push({
              from: x.id,
              to: y.id,
              label: link.label === undefined ? undefined : edgeLabel(link.label),
              dashed: link.dashed,
              arrow: link.arrow,
            });
          }
        }
      }
      return true;
    };
    if (!understood()) findings.syntax(index, "this line is not flowchart syntax hacopa reads");
  }
  if (findings.tooLarge) return { spec: null, findings };
  for (const open of stack) findings.syntax(open.line, "a subgraph is never closed with `end`");

  // An edge to a subgraph would need a box the subgraph does not have.
  for (const id of groupIds) {
    if (nodes.has(id) && !explicit.has(id)) {
      nodes.delete(id);
      findings.note(`edges to or from the subgraph ${id} are not drawn`);
    }
  }
  const kept = edges.filter((edge) => {
    if (!nodes.has(edge.from) || !nodes.has(edge.to)) return false;
    if (edge.from === edge.to) {
      findings.note(`an edge from ${edge.from} to itself is not drawn`);
      return false;
    }
    return true;
  });
  return {
    spec: {
      nodes: [...nodes.values()],
      groups,
      edges: kept,
      gapX: 6,
      gapY: 3,
      labelsNearSource: true,
      edgeLabels: !short,
    },
    findings,
  };
}
