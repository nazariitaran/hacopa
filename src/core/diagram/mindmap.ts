import { labelLines } from "./flowchart.ts";
import type { SceneLine, Shape } from "./scene.ts";
import { DIAGRAM_LIMITS, Findings, overLimit, type SourceLines } from "./source.ts";

/**
 * Mermaid's mind map: one node a line, its depth from its indentation, in any of Mermaid's node
 * shapes, with markdown strings. Icons and classes are read but not drawn.
 */

export interface MindmapNode {
  /** `n<k>`, by the node's place in source order. */
  readonly id: string;
  readonly lines: readonly SceneLine[];
  readonly shape: Shape;
  /** The parent's index in `nodes`; -1 for the root. */
  readonly parent: number;
  readonly children: readonly number[];
  /** 0 for the root. */
  readonly depth: number;
  /** How many nodes are under it, at any depth. */
  readonly descendants: number;
}

export interface Mindmap {
  /** In source order: the root first, and each node before its descendants. */
  readonly nodes: readonly MindmapNode[];
}

export interface ParsedMindmap {
  /** Null with no node, or over a limit. */
  readonly mindmap: Mindmap | null;
  readonly findings: Findings;
}

interface ShapeSpec {
  readonly close: string;
  readonly shape: Shape;
}

/** Mermaid's openers, longest first, each with its closer and the shape it is drawn as. */
const OPENERS: ReadonlyArray<readonly [string, ShapeSpec]> = [
  ["((", { close: "))", shape: "stadium" }],
  ["))", { close: "((", shape: "bang" }],
  ["{{", { close: "}}", shape: "diamond" }],
  ["(", { close: ")", shape: "round" }],
  [")", { close: "(", shape: "cloud" }],
  ["[", { close: "]", shape: "rect" }],
];

/** Where a node's id stops: a shape's opener, or a class or icon after it. */
const ID_END = /[()[{}]|:::|::icon\(/;
const ICON = "::icon(";
const CLASS = ":::";
const MARKDOWN_OPEN = '"`';
const MARKDOWN_CLOSE = '`"';

/** A markdown string's text with its emphasis marks dropped: hacopa draws it plain. */
function markdownText(text: string): string {
  return text.replaceAll("**", "").replaceAll("*", "");
}

interface NodeText {
  readonly text: string;
  readonly shape: Shape;
  /** The last line the node takes: a markdown string can run over several. */
  readonly last: number;
}

/** A line that is no node, and the last line it takes: a markdown string closed further down. */
interface NotNode {
  readonly problem: string;
  readonly last: number;
}

/** Text read from a line, the last line it took, and what follows it there. */
interface Read {
  readonly text: string;
  readonly last: number;
  readonly after: string;
}

export function parseMindmap(source: SourceLines): ParsedMindmap {
  const findings = new Findings();
  const { lines, indents, header } = source;
  const nodes: Array<{
    lines: readonly SceneLine[];
    shape: Shape;
    parent: number;
    depth: number;
    level: number;
  }> = [];
  let tabs = false;
  let spaces = false;
  // Past this line no markdown string closes, so an unclosed one need not look again.
  let noCloseFrom = Number.POSITIVE_INFINITY;

  /** The suffixes after a node: `:::class` takes the rest of the line, `::icon(...)` its brackets. */
  const suffixes = (rest: string, index: number): boolean => {
    // An index, not slices, so a line of many icons costs linear time.
    let at = 0;
    const blanks = () => {
      while (at < rest.length && /\s/.test(rest[at] ?? "")) at++;
    };
    for (blanks(); at < rest.length; blanks()) {
      if (rest.startsWith(CLASS, at)) {
        findings.note("classes are not drawn");
        return true;
      }
      if (!rest.startsWith(ICON, at)) return false;
      const close = rest.indexOf(")", at + ICON.length);
      if (close < 0) {
        findings.syntax(index, "an icon is never closed with `)`");
        return true;
      }
      findings.note("icons are not drawn");
      at = close + 1;
    }
    return true;
  };

  /**
   * A markdown string opening at `from` on line `index`, over as many lines as it takes. Its text is
   * empty when it holds only blanks. Unclosed, it takes only its own line.
   */
  const markdown = (index: number, from: number): Read | NotNode => {
    const body = (lines[index] ?? "").slice(from + MARKDOWN_OPEN.length);
    let close = body.indexOf(MARKDOWN_CLOSE);
    let last = index;
    let after = close < 0 ? "" : body.slice(close + MARKDOWN_CLOSE.length);
    const parts = [close < 0 ? body : body.slice(0, close)];
    for (let next = index + 1; close < 0 && next < lines.length && next < noCloseFrom; next++) {
      const text = lines[next] ?? "";
      close = text.indexOf(MARKDOWN_CLOSE);
      parts.push(close < 0 ? text : text.slice(0, close));
      if (close >= 0) {
        after = text.slice(close + MARKDOWN_CLOSE.length);
        last = next;
      }
    }
    if (close < 0) {
      noCloseFrom = index;
      return { problem: "a markdown string is never closed", last: index };
    }
    const shown = parts.map((part) => markdownText(part).trim());
    const text = shown.every((part) => part === "") ? "" : shown.join("<br>");
    return { text, last, after };
  };

  /** The text between a shape's opener and closer, from `from` on line `index`, and where it ends. */
  const shaped = (index: number, from: number, spec: ShapeSpec): Read | NotNode => {
    const line = lines[index] ?? "";
    const start = line.slice(from).trimStart();
    const unclosed = (last: number): NotNode => ({
      problem: `a node's shape is never closed with \`${spec.close}\``,
      last,
    });
    if (start.startsWith(MARKDOWN_OPEN)) {
      const read = markdown(index, line.length - start.length);
      if ("problem" in read) return read;
      const after = read.after.trimStart();
      if (!after.startsWith(spec.close)) return unclosed(read.last);
      return { ...read, after: after.slice(spec.close.length) };
    }
    if (start.startsWith('"')) {
      const quote = start.indexOf('"', 1);
      const after = quote < 0 ? "" : start.slice(quote + 1).trimStart();
      if (quote < 0 || !after.startsWith(spec.close)) return unclosed(index);
      return { text: start.slice(1, quote), last: index, after: after.slice(spec.close.length) };
    }
    const close = start.indexOf(spec.close);
    if (close < 0) return unclosed(index);
    return {
      text: start.slice(0, close),
      last: index,
      after: start.slice(close + spec.close.length),
    };
  };

  /** The node a line holds, or why it holds none. */
  const nodeOf = (index: number): NodeText | NotNode => {
    const line = lines[index] ?? "";
    const notMindmap = (last: number): NotNode => ({
      problem: "this line is not mind map syntax hacopa reads",
      last,
    });
    if (line.startsWith(MARKDOWN_OPEN)) {
      const read = markdown(index, 0);
      if ("problem" in read) return read;
      if (read.text === "") return { problem: "a node holds no text", last: read.last };
      if (!suffixes(read.after, read.last)) return notMindmap(read.last);
      return { text: read.text, shape: "round", last: read.last };
    }
    const end = ID_END.exec(line);
    const at = end === null ? line.length : end.index;
    const id = line.slice(0, at).trim();
    const rest = line.slice(at);
    const openers = OPENERS.filter(([open]) => rest.startsWith(open));
    if (openers.length === 0) {
      if (rest.startsWith("{") || rest.startsWith("}")) {
        return { problem: "a hexagon is written `{{text}}`", last: index };
      }
      if (!suffixes(rest, index)) return notMindmap(index);
      return { text: id, shape: "round", last: index };
    }
    // Mermaid takes the longest opener, and reads `((a)` as a circle all the same; hacopa reads a
    // longer opener left unclosed as the shorter one it starts with, and reports the longer one.
    let first: NotNode | undefined;
    for (const [open, spec] of openers) {
      const inner = shaped(index, at + open.length, spec);
      if ("problem" in inner) {
        first ??= inner;
        continue;
      }
      if (inner.text.trim() === "")
        return { problem: "a node's shape holds no text", last: inner.last };
      if (!suffixes(inner.after, inner.last)) return notMindmap(inner.last);
      return { text: inner.text, shape: spec.shape, last: inner.last };
    }
    return first ?? notMindmap(index);
  };

  // The nodes that can still be a parent: each one's level above the one before it, so the parent
  // of a line is the nearest node above it with less indentation, as Mermaid has it.
  const open: number[] = [];
  for (let index = header + 1; index < lines.length && !findings.tooLarge; index++) {
    const line = lines[index] ?? "";
    if (line === "") continue;
    if (line.startsWith(ICON) || line.startsWith(CLASS)) {
      if (nodes.length === 0) findings.syntax(index, "an icon or a class follows no node");
      else if (!suffixes(line, index)) {
        findings.syntax(index, "this line is not mind map syntax hacopa reads");
      }
      continue;
    }
    const node = nodeOf(index);
    if ("problem" in node) {
      findings.syntax(index, node.problem);
      index = node.last;
      continue;
    }
    const indent = indents[index] ?? "";
    const level = indent.length;
    if (level > 0) {
      if (indent.includes("\t")) tabs = true;
      if (/[^\t]/.test(indent)) spaces = true;
    }
    const root = nodes[0];
    if (root !== undefined && level <= root.level) {
      findings.syntax(index, "a mind map has one root: indent this node under it");
      index = node.last;
      continue;
    }
    if (nodes.length >= DIAGRAM_LIMITS.mindmapNodes) {
      findings.large(index, overLimit("nodes", DIAGRAM_LIMITS.mindmapNodes));
      break;
    }
    while (open.length > 0 && (nodes[open[open.length - 1] ?? 0]?.level ?? 0) >= level) open.pop();
    const parent = open[open.length - 1] ?? -1;
    const depth = parent < 0 ? 0 : (nodes[parent]?.depth ?? 0) + 1;
    open.push(nodes.length);
    nodes.push({ lines: labelLines(node.text), shape: node.shape, parent, depth, level });
    index = node.last;
  }
  if (tabs && spaces) findings.note("a tab in the indentation counts as one space, as in Mermaid");
  if (findings.tooLarge || nodes.length === 0) return { mindmap: null, findings };

  const children: number[][] = nodes.map(() => []);
  const descendants = nodes.map(() => 0);
  for (let k = nodes.length - 1; k > 0; k--) {
    const parent = nodes[k]?.parent ?? 0;
    descendants[parent] = (descendants[parent] ?? 0) + (descendants[k] ?? 0) + 1;
  }
  nodes.forEach((node, k) => {
    if (node.parent >= 0) children[node.parent]?.push(k);
  });
  return {
    mindmap: {
      nodes: nodes.map((node, k) => ({
        id: `n${k}`,
        lines: node.lines,
        shape: node.shape,
        parent: node.parent,
        children: children[k] ?? [],
        depth: node.depth,
        descendants: descendants[k] ?? 0,
      })),
    },
    findings,
  };
}
