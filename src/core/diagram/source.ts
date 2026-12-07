/**
 * What every Mermaid parser shares: the kinds drawn, the front matter, comments, the problems and
 * notes a parser reports, and the limits.
 */

export type DiagramKind = "flowchart" | "state" | "c4" | "sequence" | "er" | "mindmap";

export const DIAGRAM_KIND_NAMES: { readonly [K in DiagramKind]: string } = {
  flowchart: "Flowchart",
  state: "State diagram",
  c4: "C4 diagram",
  sequence: "Sequence diagram",
  er: "ER diagram",
  mindmap: "Mind map",
};

/**
 * How much of a diagram is drawn. `compact` leaves out C4 descriptions and technologies on
 * relationships, and the types and comments of ER attributes. `keys` keeps an ER entity's keyed
 * attributes only, by name and keys. `names` draws C4 elements and ER entities by name alone, with
 * no relationship labels. `short` cuts flowchart and state labels to one line, with no edge labels.
 */
export type Detail = "full" | "compact" | "keys" | "names" | "short";

/** The full-screen view's zoom levels of each kind, outermost last. */
export const ZOOM_LEVELS: { readonly [K in DiagramKind]: readonly Detail[] } = {
  flowchart: ["full", "short"],
  state: ["full", "short"],
  c4: ["full", "compact", "names"],
  sequence: ["full"],
  er: ["full", "keys", "names"],
  mindmap: ["full"],
};

export const DETAIL_NAMES: { readonly [K in Detail]: string } = {
  full: "full",
  compact: "compact",
  keys: "keys only",
  names: "names only",
  short: "short labels",
};

/** `syntax`: a line the parser does not understand; `too-large`: the input passes a limit. */
export type DiagramRule = "syntax" | "too-large";

export interface DiagramProblem {
  /** 1-based, within the fence's content; front matter counts. */
  readonly line: number;
  readonly rule: DiagramRule;
  readonly message: string;
}

/**
 * How much a diagram may hold, so a hostile or huge fence cannot hang the TUI. The router's cost
 * grows with the laid-out area times the edges, so the area is capped as well as the counts.
 */
export const DIAGRAM_LIMITS = {
  /** Characters of source. */
  sourceLength: 40_000,
  /** Flowchart nodes, states, C4 elements or ER entities. */
  nodes: 120,
  /** Flowchart edges, transitions, C4 or ER relationships. */
  edges: 200,
  /** Subgraphs, composite states or C4 boundaries. */
  groups: 40,
  /** Cells of a laid-out diagram, before any route or line is made. */
  cells: 500_000,
  participants: 40,
  /** Sequence messages, notes and block lines. */
  events: 1_000,
  /** Mind map nodes, the root included. */
  mindmapNodes: 300,
} as const;

export interface SourceLines {
  readonly kind: DiagramKind | null;
  /** Each line trimmed, with comments, front matter and accessibility lines blanked. */
  readonly lines: readonly string[];
  /** Each line's leading whitespace as written, which gives a mind map node its depth. */
  readonly indents: readonly string[];
  /** The index of the line naming the kind, or -1. */
  readonly header: number;
  /** The front matter's title. */
  readonly title: string | null;
}

/** A parser's findings: problems about the source, and notes about the drawing. */
export class Findings {
  readonly problems: DiagramProblem[] = [];
  readonly notes: string[] = [];
  /** Set once a limit is passed; the parser stops there. */
  tooLarge = false;

  syntax(index: number, message: string): void {
    this.problems.push({ line: index + 1, rule: "syntax", message });
  }

  large(index: number, message: string): void {
    if (this.tooLarge) return;
    this.tooLarge = true;
    this.problems.push({ line: index + 1, rule: "too-large", message });
  }

  /** A note said once, however often it comes up. */
  note(message: string): void {
    if (!this.notes.includes(message)) this.notes.push(message);
  }
}

/** The message of a count over its limit. */
export function overLimit(what: string, limit: number): string {
  return `more than ${limit} ${what}: the diagram is too large to draw`;
}

const DIRECTION_WORDS = new Set(["TB", "TD", "BT", "LR", "RL"]);
export const isDirection = (word: string): boolean => DIRECTION_WORDS.has(word);
export const isTopDown = (word: string): boolean => word === "TB" || word === "TD";

const C4_HEADERS = new Set([
  "C4Context",
  "C4Container",
  "C4Component",
  "C4Dynamic",
  "C4Deployment",
]);

function kindOf(line: string): DiagramKind | null {
  const word = line.split(/\s/, 1)[0] ?? "";
  if (word === "flowchart" || word === "graph") return "flowchart";
  if (line === "stateDiagram" || line === "stateDiagram-v2") return "state";
  if (C4_HEADERS.has(line)) return "c4";
  if (line === "sequenceDiagram") return "sequence";
  if (line === "erDiagram") return "er";
  if (line === "mindmap") return "mindmap";
  return null;
}

/** A statement ends at a `;`, which Mermaid allows at the end of a line. */
function clean(line: string): string {
  const comment = line.indexOf("%%");
  let text = (comment < 0 ? line : line.slice(0, comment)).trim();
  while (text.endsWith(";")) text = text.slice(0, -1).trimEnd();
  return text;
}

export function unquote(text: string): string {
  const t = text.trim();
  return t.length >= 2 && t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1) : t;
}

/** Splits a fence's source into lines and finds its kind, its header and its front matter's title. */
export function readSource(source: string): SourceLines {
  const raw = source.split(/\r\n|\r|\n/);
  const lines = raw.map(clean);
  const indents = raw.map((line) => line.slice(0, line.length - line.trimStart().length));
  let title: string | null = null;
  let start = 0;
  while (start < raw.length && (raw[start] ?? "").trim() === "") start++;
  if ((raw[start] ?? "").trim() === "---") {
    let close = start + 1;
    while (close < raw.length && (raw[close] ?? "").trim() !== "---") close++;
    for (let i = start; i <= close && i < raw.length; i++) {
      const text = (raw[i] ?? "").trim();
      if (i > start && i < close && text.startsWith("title:")) {
        const value = unquote(text.slice("title:".length));
        title = value === "" ? null : value;
      }
      lines[i] = "";
    }
  }
  // Accessibility lines say nothing a drawing shows.
  let inDescription = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (inDescription) {
      if (line.includes("}")) inDescription = false;
      lines[i] = "";
    } else if (/^acc(Title|Descr)\s*:/.test(line)) lines[i] = "";
    else if (/^accDescr\s*\{/.test(line)) {
      inDescription = !line.includes("}");
      lines[i] = "";
    }
  }
  const header = lines.findIndex((line) => line !== "");
  const kind = header < 0 ? null : kindOf(lines[header] ?? "");
  return { kind, lines, indents, header, title };
}
