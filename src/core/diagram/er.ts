import { EDGE_LABEL_WIDTH, type ParsedGraph } from "./flowchart.ts";
import type { GraphEdge, GraphNode } from "./graph-scene.ts";
import { CARDINALITY_WORDS, type Cardinality } from "./marks.ts";
import type { SceneTable } from "./scene.ts";
import {
  type Detail,
  DIAGRAM_LIMITS,
  Findings,
  isDirection,
  isTopDown,
  overLimit,
  type SourceLines,
} from "./source.ts";
import { fit, oneLine, textWidth } from "./text.ts";

/**
 * Mermaid's entity relationship diagram: entities with attribute blocks and aliases, and
 * relationships with a cardinality at each end, in symbols or words. Style lines and class
 * suffixes are skipped.
 */

const TITLE_WIDTH = 40;
const GAPS = { gapX: 8, gapY: 5 } as const;
/** With no attributes or labels to make room for, boxes can sit closer. */
const NAMES_GAPS = { gapX: 4, gapY: 3 } as const;
const TYPE_WIDTH = 24;
const NAME_WIDTH = 32;
const COMMENT_WIDTH = 32;
const SKIPPED = /^(classDef|class|style)(\s|$)/;
const NAME_START = /[\p{L}_]/u;
const NAME_CHAR = /[\p{L}\p{N}_-]/u;
/** An attribute's type: letters, digits, `_`, `-`, brackets and parentheses. */
const TYPE_CHAR = /[\p{L}\p{N}_\-[\]()]/u;
const KEYS = new Set(["PK", "FK", "UK"]);
const PLAIN_ID = /^[\w.-]{1,40}$/;

/** Each end in either orientation, as Mermaid reads it on either side. */
const SYMBOLS: ReadonlyMap<string, Cardinality> = new Map([
  ["|o", "zero-or-one"],
  ["o|", "zero-or-one"],
  ["||", "one"],
  ["}o", "zero-or-more"],
  ["o{", "zero-or-more"],
  ["}|", "one-or-more"],
  ["|{", "one-or-more"],
]);
/** Longest first, so `1+` is not read as `1`. */
const WORDS: ReadonlyArray<readonly [string, Cardinality]> = [
  ["one or zero", "zero-or-one"],
  ["zero or one", "zero-or-one"],
  ["one or more", "one-or-more"],
  ["one or many", "one-or-more"],
  ["zero or more", "zero-or-more"],
  ["zero or many", "zero-or-more"],
  ["only one", "one"],
  ["many(1)", "one-or-more"],
  ["many(0)", "zero-or-more"],
  ["1+", "one-or-more"],
  ["0+", "zero-or-more"],
  ["1", "one"],
];

interface EntityRef {
  readonly id: string;
  readonly alias?: string;
}

interface Relationship {
  readonly from: string;
  readonly to: string;
  readonly left: Cardinality;
  readonly right: Cardinality;
  readonly identifying: boolean;
  readonly label: string;
}

interface Attribute {
  readonly type: string;
  readonly name: string;
  readonly keys: string;
  readonly comment: string;
}

/** A scanner over one statement; every step moves forward, so a line costs linear time. */
class Scanner {
  i = 0;
  constructor(readonly s: string) {}

  spaces(): boolean {
    const start = this.i;
    while (this.i < this.s.length && (this.s[this.i] === " " || this.s[this.i] === "\t")) this.i++;
    return this.i > start;
  }

  done(): boolean {
    this.spaces();
    return this.i >= this.s.length;
  }

  private char(): string {
    const c = this.s.codePointAt(this.i);
    return c === undefined ? "" : String.fromCodePoint(c);
  }

  /** A run of characters matching `test`, its first matching `first`. */
  private run(first: RegExp, test: RegExp): string | null {
    const start = this.i;
    if (!first.test(this.char())) return null;
    while (this.i < this.s.length) {
      const char = this.char();
      if (char === "" || !test.test(char)) break;
      this.i += char.length;
    }
    return this.s.slice(start, this.i);
  }

  /** `"text"`, quotes off, or null. */
  quoted(): string | null {
    if (this.s[this.i] !== '"') return null;
    const close = this.s.indexOf('"', this.i + 1);
    if (close < 0) return null;
    const text = this.s.slice(this.i + 1, close);
    this.i = close + 1;
    return text;
  }

  /** An entity's name, bare or quoted. */
  name(): string | null {
    return this.s[this.i] === '"' ? this.quoted() : this.run(NAME_START, NAME_CHAR);
  }

  /** `:::class` or `:::a,b`, skipped. */
  classSuffix(): void {
    if (!this.s.startsWith(":::", this.i)) return;
    this.i += 3;
    while (this.i < this.s.length && /[\w,-]/.test(this.s[this.i] ?? "")) this.i++;
  }

  /** An entity, with an alias in brackets when `aliased` allows one. */
  entity(aliased: boolean): EntityRef | null {
    const id = this.name();
    if (id === null || id === "") return null;
    if (aliased && this.s[this.i] === "[") {
      this.i++;
      let alias: string;
      if (this.s[this.i] === '"') {
        const text = this.quoted();
        if (text === null) return null;
        alias = text;
      } else {
        const close = this.s.indexOf("]", this.i);
        if (close < 0) return null;
        alias = this.s.slice(this.i, close);
        this.i = close;
      }
      if (this.s[this.i] !== "]" || oneLine(alias) === "") return null;
      this.i++;
      this.classSuffix();
      return { id, alias };
    }
    this.classSuffix();
    return { id };
  }

  /** A cardinality in words, followed by a blank. */
  private words(): Cardinality | null {
    for (const [text, cardinality] of WORDS) {
      const after = this.s[this.i + text.length];
      if (this.s.startsWith(text, this.i) && (after === " " || after === "\t")) {
        this.i += text.length;
        return cardinality;
      }
    }
    return null;
  }

  /** `<left><line><right>`, or `<words> to|optionally to <words>`, with the blanks around it. */
  relation(): { left: Cardinality; right: Cardinality; identifying: boolean } | null {
    this.spaces();
    const left = SYMBOLS.get(this.s.slice(this.i, this.i + 2));
    if (left !== undefined) {
      const line = this.s.slice(this.i + 2, this.i + 4);
      const right = SYMBOLS.get(this.s.slice(this.i + 4, this.i + 6));
      if ((line !== "--" && line !== "..") || right === undefined) return null;
      this.i += 6;
      this.spaces();
      return { left, right, identifying: line === "--" };
    }
    const before = this.i;
    const worded = this.words();
    if (worded === null) return null;
    this.spaces();
    let identifying: boolean;
    if (this.s.startsWith("optionally to", this.i)) {
      this.i += "optionally to".length;
      identifying = false;
    } else if (this.s.startsWith("to", this.i)) {
      this.i += 2;
      identifying = true;
    } else {
      this.i = before;
      return null;
    }
    if (!this.spaces()) return null;
    const right = this.words();
    if (right === null) return null;
    this.spaces();
    return { left: worded, right, identifying };
  }

  /** A relationship's label after its `:`: a quoted string or one word. */
  label(): string | null {
    this.spaces();
    if (this.s[this.i] !== ":") return null;
    this.i++;
    this.spaces();
    const text = this.s[this.i] === '"' ? this.quoted() : this.run(NAME_START, NAME_CHAR);
    if (text === null) return null;
    return this.done() ? text : null;
  }

  /** `type[?] [*]name [PK, FK, UK] ["comment"]` */
  attribute(): Attribute | null {
    let type = this.run(NAME_START, TYPE_CHAR);
    if (type === null) return null;
    if (this.s[this.i] === "?") {
      type += "?";
      this.i++;
    }
    if (!this.spaces()) return null;
    const star = this.s[this.i] === "*" ? "*" : "";
    this.i += star.length;
    const word = this.run(NAME_START, NAME_CHAR);
    if (word === null) return null;
    const name = star + word;
    const keys: string[] = [];
    const keyAt = () =>
      KEYS.has(this.s.slice(this.i, this.i + 2)) && !TYPE_CHAR.test(this.s[this.i + 2] ?? "");
    let blank = this.spaces();
    if (blank && keyAt()) {
      for (;;) {
        keys.push(this.s.slice(this.i, this.i + 2));
        this.i += 2;
        blank = this.spaces();
        if (this.s[this.i] !== ",") break;
        this.i++;
        this.spaces();
        if (!keyAt()) return null;
      }
    }
    let comment = "";
    if (this.s[this.i] === '"') {
      if (!blank) return null;
      const text = this.quoted();
      if (text === null) return null;
      comment = text;
    }
    if (!this.done()) return null;
    return { type, name, keys: keys.join(", "), comment };
  }
}

const quoted = (id: string) => (PLAIN_ID.test(id) ? ` "${id}"` : "");

export function parseEr(source: SourceLines, detail: Detail): ParsedGraph {
  const findings = new Findings();
  const { lines, header } = source;
  const order: string[] = [];
  const aliases = new Map<string, string>();
  const attributes = new Map<string, Attribute[]>();
  const relationships: Relationship[] = [];
  // Held in an object: the line's closure opens a block.
  const open: { block: { id: string; line: number } | null } = { block: null };

  const entity = (ref: EntityRef, index: number): boolean => {
    if (!attributes.has(ref.id)) {
      if (order.length >= DIAGRAM_LIMITS.nodes) {
        findings.large(index, overLimit("entities", DIAGRAM_LIMITS.nodes));
        return false;
      }
      order.push(ref.id);
      attributes.set(ref.id, []);
    }
    if (ref.alias !== undefined) aliases.set(ref.id, ref.alias);
    return true;
  };

  for (let index = header + 1; index < lines.length && !findings.tooLarge; index++) {
    const line = lines[index] ?? "";
    if (line === "") continue;
    const block = open.block;
    if (block !== null) {
      if (line === "}") {
        open.block = null;
        continue;
      }
      const attribute = new Scanner(line).attribute();
      if (attribute === null) findings.syntax(index, "this line is not an attribute hacopa reads");
      else attributes.get(block.id)?.push(attribute);
      continue;
    }
    if (SKIPPED.test(line)) continue;
    if (line === "}") {
      findings.syntax(index, "`}` closes no entity");
      continue;
    }
    const turned = /^direction\s+(\S+)$/.exec(line);
    if (turned !== null) {
      const word = turned[1] ?? "";
      if (!isDirection(word)) findings.syntax(index, "a direction is TB, TD, BT, LR or RL");
      else if (!isTopDown(word)) findings.note("drawn top to bottom");
      continue;
    }
    if (/^title(\s|$)/.test(line)) {
      findings.syntax(index, "an ER diagram takes its title from front matter, not a `title` line");
      continue;
    }

    const scanner = new Scanner(line);
    const understood = (): boolean => {
      const first = scanner.entity(true);
      if (first === null) return false;
      if (scanner.done()) {
        entity(first, index);
        return true;
      }
      if (scanner.s[scanner.i] === "{") {
        scanner.i++;
        scanner.spaces();
        const closed = scanner.s[scanner.i] === "}";
        if (closed) scanner.i++;
        if (!scanner.done()) return false;
        if (entity(first, index) && !closed) open.block = { id: first.id, line: index };
        return true;
      }
      if (first.alias !== undefined) return false;
      const relation = scanner.relation();
      if (relation === null) return false;
      const second = scanner.entity(false);
      if (second === null) return false;
      const label = scanner.label();
      if (label === null) return false;
      if (!entity(first, index) || !entity(second, index)) return true;
      if (relationships.length >= DIAGRAM_LIMITS.edges) {
        findings.large(index, overLimit("relationships", DIAGRAM_LIMITS.edges));
        return true;
      }
      relationships.push({ from: first.id, to: second.id, ...relation, label });
      return true;
    };
    if (!understood()) findings.syntax(index, "this line is not ER diagram syntax hacopa reads");
  }
  if (findings.tooLarge) return { spec: null, findings };
  if (open.block !== null) {
    const { id, line } = open.block;
    findings.syntax(line, `the entity${quoted(id)} is never closed with \`}\``);
  }

  const nameOf = (id: string) => oneLine(aliases.get(id) ?? id);
  const nodes: GraphNode[] = order.map((id) => {
    const rows = attributes.get(id) ?? [];
    const shown = rowsShown(rows, detail);
    const name = fit(nameOf(id), TITLE_WIDTH);
    const count = `${rows.length} ${rows.length === 1 ? "attribute" : "attributes"}`;
    return {
      id,
      shape: "rect",
      tone: "node",
      lines: [{ text: name }],
      detail: `${nameOf(id)}: ${count}`,
      ...(shown.length === 0 ? {} : { table: tableOf(shown, detail) }),
    };
  });

  const edges: GraphEdge[] = [];
  for (const { from, to, left, right, identifying, label } of relationships) {
    if (from === to) {
      findings.note(`a relationship of ${nameOf(from)} to itself is not drawn`);
      continue;
    }
    const text = oneLine(label);
    const verb = text === "" ? "and" : text;
    edges.push({
      from,
      to,
      label: text === "" ? undefined : fit(text, EDGE_LABEL_WIDTH),
      dashed: !identifying,
      arrow: false,
      ends: { from: left, to: right },
      detail: `${nameOf(from)} ${verb} ${nameOf(to)}: ${CARDINALITY_WORDS[left]} to ${CARDINALITY_WORDS[right]}`,
    });
  }
  return {
    spec: {
      nodes,
      groups: [],
      edges,
      ...(detail === "names" ? NAMES_GAPS : GAPS),
      labelsNearSource: false,
      edgeLabels: detail !== "names",
    },
    findings,
  };
}

/** The attributes an entity shows at that detail: those with keys at `keys`, none at `names`. */
function rowsShown(rows: readonly Attribute[], detail: Detail): readonly Attribute[] {
  if (detail === "names") return [];
  return detail === "keys" ? rows.filter((row) => row.keys !== "") : rows;
}

/**
 * Attributes in columns: type, name, keys and comment. Any detail but full leaves out the types and
 * comments, keeping what identifies a row and how it joins others.
 */
function tableOf(attributes: readonly Attribute[], detail: Detail): SceneTable {
  const full = detail === "full";
  const rows = attributes.map((a) => [
    full ? fit(oneLine(a.type), TYPE_WIDTH) : "",
    fit(oneLine(a.name), NAME_WIDTH),
    a.keys,
    full ? fit(oneLine(a.comment), COMMENT_WIDTH) : "",
  ]);
  const widest = (c: number) =>
    rows.reduce((most, row) => Math.max(most, textWidth(row[c] ?? "")), 0);
  return {
    columns: [
      { width: widest(0), style: "body" },
      { width: widest(1), style: "body" },
      { width: widest(2), style: "meta" },
      { width: widest(3), style: "meta" },
    ],
    rows,
  };
}
