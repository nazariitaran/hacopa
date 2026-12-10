import { HacopaError } from "../errors.ts";
import { foldName, sameName } from "../names.ts";
import { isTicketId } from "../ticket.ts";

// A plan's filter: comparisons of a ticket's fields joined by `and` and `or`, `and` binding tighter,
// with parentheses to group. The text is stored as typed; spans let a rename or a removal rewrite
// one value and keep the rest as the user wrote it.

export const FILTER_FIELDS = ["milestone", "title", "id", "tag", "assignee"] as const;

export type FilterField = (typeof FILTER_FIELDS)[number];

/** A value as written: `start` and `end` are offsets into the filter's text. */
export type FilterValue =
  | { readonly kind: "text"; readonly text: string; readonly start: number; readonly end: number }
  | { readonly kind: "id"; readonly id: number; readonly start: number; readonly end: number }
  | { readonly kind: "none"; readonly start: number; readonly end: number };

/** `=` and `in` hold a ticket whose field matches any of the values; `!=` and `not in` negate it. */
export interface FilterComparison {
  readonly kind: "compare";
  readonly field: FilterField;
  readonly negated: boolean;
  readonly values: readonly FilterValue[];
  readonly start: number;
  readonly end: number;
}

export type FilterNode =
  | FilterComparison
  | { readonly kind: "and" | "or"; readonly items: readonly FilterNode[] };

/** What a filter reads of a ticket. A `TicketRecord` is one. */
export interface FilterTicket {
  readonly id: number;
  readonly title: string;
  readonly milestone: string | null;
  readonly assignee: string | null;
  readonly tags: readonly string[];
}

/** A value a filter names that the project must have: a ticket id, a title or a milestone. */
export type FilterReference =
  | { readonly field: "id"; readonly value: number }
  | { readonly field: "title" | "milestone"; readonly value: string };

type Token =
  | { readonly kind: "word"; readonly word: string; readonly start: number; readonly end: number }
  | { readonly kind: "number"; readonly text: string; readonly start: number; readonly end: number }
  | { readonly kind: "text"; readonly text: string; readonly start: number; readonly end: number }
  | {
      readonly kind: "=" | "!=" | "(" | ")" | "," | "end";
      readonly start: number;
      readonly end: number;
    };

/** Where an offset falls, both counted from 1, the column in characters. */
export function filterPosition(source: string, offset: number): { line: number; column: number } {
  const before = source.slice(0, offset);
  const lineStart = before.lastIndexOf("\n") + 1;
  return {
    line: before.split("\n").length,
    column: Array.from(before.slice(lineStart)).length + 1,
  };
}

function filterError(
  source: string,
  offset: number,
  message: string,
  details: Readonly<Record<string, string | number>> = {},
): HacopaError {
  const { line, column } = filterPosition(source, offset);
  return new HacopaError("validation", `plan filter, line ${line}, column ${column}: ${message}`, {
    rule: "plan-filter",
    line,
    column,
    ...details,
  });
}

const WORD = /[A-Za-z_]/;
const WORD_REST = /[A-Za-z0-9_]/;
const DIGIT = /[0-9]/;
const SPACE = /\s/u;

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  while (at < source.length) {
    const char = source[at] as string;
    if (SPACE.test(char)) {
      at++;
      continue;
    }
    const start = at;
    if (WORD.test(char)) {
      while (at < source.length && WORD_REST.test(source[at] as string)) at++;
      tokens.push({ kind: "word", word: source.slice(start, at).toLowerCase(), start, end: at });
    } else if (DIGIT.test(char)) {
      while (at < source.length && WORD_REST.test(source[at] as string)) at++;
      const text = source.slice(start, at);
      if (!/^[0-9]+$/.test(text)) {
        throw filterError(source, start, 'a number holds only digits; quote a name, as in "v2"');
      }
      tokens.push({ kind: "number", text, start, end: at });
    } else if (char === '"') {
      at++;
      let text = "";
      for (;;) {
        const next = source[at];
        if (next === undefined || next === "\n") {
          throw filterError(source, start, "a quoted value has no closing quote");
        }
        if (next === '"') break;
        if (next === "\\") {
          const escaped = source[at + 1];
          if (escaped !== '"' && escaped !== "\\") {
            throw filterError(source, at, 'a backslash in quotes escapes only " and \\');
          }
          text += escaped;
          at += 2;
          continue;
        }
        text += next;
        at++;
      }
      at++;
      tokens.push({ kind: "text", text, start, end: at });
    } else if (char === "!" && source[at + 1] === "=") {
      at += 2;
      tokens.push({ kind: "!=", start, end: at });
    } else if (char === "=" || char === "(" || char === ")" || char === ",") {
      at++;
      tokens.push({ kind: char, start, end: at });
    } else {
      throw filterError(
        source,
        start,
        "unexpected character; a filter uses =, !=, in, not in, and, or, parentheses and commas",
      );
    }
  }
  tokens.push({ kind: "end", start: source.length, end: source.length });
  return tokens;
}

function describe(token: Token): string {
  switch (token.kind) {
    case "word":
      return (FILTER_FIELDS as readonly string[]).includes(token.word) ||
        ["and", "or", "in", "not", "none"].includes(token.word)
        ? `"${token.word}"`
        : "a word";
    case "number":
      return "a number";
    case "text":
      return "a quoted value";
    case "end":
      return "the end of the filter";
    default:
      return `"${token.kind}"`;
  }
}

function isField(word: string): word is FilterField {
  return (FILTER_FIELDS as readonly string[]).includes(word);
}

const FIELD_LIST = "milestone, title, id, tag or assignee";

class Parser {
  private at = 0;

  constructor(
    private readonly source: string,
    private readonly tokens: readonly Token[],
  ) {}

  parse(): FilterNode {
    const node = this.or();
    const next = this.peek();
    if (next.kind !== "end") {
      throw this.error(
        next,
        `expected "and", "or" or the end of the filter, found ${describe(next)}`,
      );
    }
    return node;
  }

  private peek(): Token {
    return this.tokens[this.at] as Token;
  }

  private take(): Token {
    const token = this.peek();
    if (token.kind !== "end") this.at++;
    return token;
  }

  private isWord(word: string): boolean {
    const token = this.peek();
    return token.kind === "word" && token.word === word;
  }

  private error(token: Token, message: string): HacopaError {
    return filterError(this.source, token.start, message);
  }

  private or(): FilterNode {
    const items = [this.and()];
    while (this.isWord("or")) {
      this.take();
      items.push(this.and());
    }
    return items.length === 1 ? (items[0] as FilterNode) : { kind: "or", items };
  }

  private and(): FilterNode {
    const items = [this.primary()];
    while (this.isWord("and")) {
      this.take();
      items.push(this.primary());
    }
    return items.length === 1 ? (items[0] as FilterNode) : { kind: "and", items };
  }

  private primary(): FilterNode {
    const token = this.take();
    if (token.kind === "(") {
      const node = this.or();
      const close = this.take();
      if (close.kind !== ")") {
        throw this.error(close, `expected ")" to close the "(", found ${describe(close)}`);
      }
      return node;
    }
    if (token.kind === "word" && isField(token.word)) return this.comparison(token.word, token);
    if (token.kind === "word" && !["and", "or", "in", "not", "none"].includes(token.word)) {
      throw this.error(token, `unknown field; a filter compares ${FIELD_LIST}`);
    }
    throw this.error(token, `expected a field (${FIELD_LIST}) or "(", found ${describe(token)}`);
  }

  private comparison(field: FilterField, start: Token): FilterComparison {
    const op = this.take();
    if (op.kind === "=" || op.kind === "!=") {
      const value = this.value(field);
      return {
        kind: "compare",
        field,
        negated: op.kind === "!=",
        values: [value],
        start: start.start,
        end: value.end,
      };
    }
    let negated = false;
    let inWord = op;
    if (op.kind === "word" && op.word === "not") {
      negated = true;
      inWord = this.take();
      if (!(inWord.kind === "word" && inWord.word === "in")) {
        throw this.error(inWord, `expected "in" after "not", found ${describe(inWord)}`);
      }
    } else if (!(op.kind === "word" && op.word === "in")) {
      throw this.error(op, `expected =, !=, in or not in after "${field}", found ${describe(op)}`);
    }
    const open = this.take();
    if (open.kind !== "(") {
      throw this.error(open, `expected "(" to start the list, found ${describe(open)}`);
    }
    const values = [this.value(field)];
    for (;;) {
      const next = this.take();
      if (next.kind === ")") {
        return { kind: "compare", field, negated, values, start: start.start, end: next.end };
      }
      if (next.kind !== ",") {
        throw this.error(next, `expected "," or ")" in the list, found ${describe(next)}`);
      }
      values.push(this.value(field));
    }
  }

  private value(field: FilterField): FilterValue {
    const token = this.take();
    const { start, end } = token;
    if (token.kind === "=") throw this.error(token, "compare with one =, as in id = 12");
    if (field === "id") {
      if (token.kind === "number") {
        const id = Number(token.text);
        if (!isTicketId(id)) throw this.error(token, "a ticket id is a positive whole number");
        return { kind: "id", id, start, end };
      }
      throw this.error(token, `id takes ticket ids, as in id = 12; found ${describe(token)}`);
    }
    if (token.kind === "text") {
      if (token.text.trim() === "") {
        throw this.error(
          token,
          `a quoted value cannot be blank${field === "title" ? "" : "; use none"}`,
        );
      }
      return { kind: "text", text: token.text, start, end };
    }
    if (token.kind === "word" && token.word === "none") {
      if (field === "title")
        throw this.error(token, "every ticket has a title, so title takes no none");
      return { kind: "none", start, end };
    }
    const takes = field === "title" ? "quoted text" : "a quoted name or none";
    throw this.error(
      token,
      `${field} takes ${takes}, as in ${field} = "Beta"; found ${describe(token)}`,
    );
  }
}

/** The filter the text gives, or null when it is blank, which holds every ticket. */
export function parseFilter(source: string): FilterNode | null {
  if (source.trim() === "") return null;
  return new Parser(source, tokenize(source)).parse();
}

/** Blank text is no filter. */
export function storedFilter(source: string | null | undefined): string | null {
  return source === null || source === undefined || source.trim() === "" ? null : source;
}

/** A ticket's fields folded once, so a filter tested on many tickets folds each field once. */
export interface FoldedTicket {
  readonly id: number;
  readonly title: string;
  readonly milestone: string | null;
  readonly assignee: string | null;
  readonly tags: readonly string[];
}

export function foldTicket(ticket: FilterTicket): FoldedTicket {
  return {
    id: ticket.id,
    title: foldName(ticket.title),
    milestone: ticket.milestone === null ? null : foldName(ticket.milestone),
    assignee: ticket.assignee === null ? null : foldName(ticket.assignee),
    tags: ticket.tags.map(foldName),
  };
}

function compiled(node: FilterNode): (ticket: FoldedTicket) => boolean {
  if (node.kind !== "compare") {
    const items = node.items.map(compiled);
    return node.kind === "and"
      ? (ticket) => items.every((item) => item(ticket))
      : (ticket) => items.some((item) => item(ticket));
  }
  const { field, negated } = node;
  const ids = new Set<number>();
  const texts = new Set<string>();
  let none = false;
  for (const value of node.values) {
    if (value.kind === "id") ids.add(value.id);
    else if (value.kind === "text") texts.add(foldName(value.text));
    else none = true;
  }
  let test: (ticket: FoldedTicket) => boolean;
  if (field === "id") test = (ticket) => ids.has(ticket.id);
  else if (field === "tag") {
    test = (ticket) =>
      ticket.tags.length === 0 ? none : ticket.tags.some((tag) => texts.has(tag));
  } else {
    test = (ticket) => {
      const value = ticket[field];
      return value === null ? none : texts.has(value);
    };
  }
  return negated ? (ticket) => !test(ticket) : test;
}

/** Whether the filter holds a folded ticket; no filter holds every one. */
export function foldedFilterMatcher(node: FilterNode | null): (ticket: FoldedTicket) => boolean {
  return node === null ? () => true : compiled(node);
}

/** Whether the filter holds a ticket; no filter holds every one. */
export function filterMatcher(node: FilterNode | null): (ticket: FilterTicket) => boolean {
  if (node === null) return () => true;
  const test = compiled(node);
  return (ticket) => test(foldTicket(ticket));
}

/** Whether a plan whose filter is this text, or none, holds a ticket. */
export function planHolds(filter: string | null): (ticket: FilterTicket) => boolean {
  return filterMatcher(filter === null ? null : parseFilter(filter));
}

function comparisons(node: FilterNode | null): FilterComparison[] {
  if (node === null) return [];
  if (node.kind === "compare") return [node];
  return node.items.flatMap(comparisons);
}

interface PlacedReference {
  readonly reference: FilterReference;
  readonly start: number;
}

function placedReferences(node: FilterNode | null): PlacedReference[] {
  const found: PlacedReference[] = [];
  const seen = new Set<string>();
  for (const comparison of comparisons(node)) {
    const { field } = comparison;
    if (field !== "id" && field !== "title" && field !== "milestone") continue;
    for (const value of comparison.values) {
      let reference: FilterReference;
      if (value.kind === "id") reference = { field: "id", value: value.id };
      else if (value.kind === "text" && field !== "id") {
        reference = { field, value: value.text };
      } else continue;
      const key = referenceKey(reference);
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({ reference, start: value.start });
    }
  }
  return found;
}

function referenceKey(reference: FilterReference): string {
  return reference.field === "id"
    ? `id:${reference.value}`
    : `${reference.field}:${foldName(reference.value)}`;
}

/** The ticket ids, titles and milestones the filter names, each once, in the order written. */
export function filterReferences(node: FilterNode | null): FilterReference[] {
  return placedReferences(node).map((placed) => placed.reference);
}

/** What a project has that a filter can name: titles and milestone names folded. */
export interface FilterTargets {
  readonly ids: ReadonlySet<number>;
  readonly titles: ReadonlySet<string>;
  readonly milestones: ReadonlySet<string>;
}

export function filterTargets(
  tickets: readonly { readonly id: number; readonly title: string }[],
  milestones: readonly { readonly name: string }[],
): FilterTargets {
  return {
    ids: new Set(tickets.map((ticket) => ticket.id)),
    titles: new Set(tickets.map((ticket) => foldName(ticket.title))),
    milestones: new Set(milestones.map((milestone) => foldName(milestone.name))),
  };
}

function exists(reference: FilterReference, targets: FilterTargets): boolean {
  switch (reference.field) {
    case "id":
      return targets.ids.has(reference.value);
    case "title":
      return targets.titles.has(foldName(reference.value));
    case "milestone":
      return targets.milestones.has(foldName(reference.value));
  }
}

/** The references the project lacks, in the order written. */
export function missingReferences(
  node: FilterNode | null,
  targets: FilterTargets,
): FilterReference[] {
  return filterReferences(node).filter((reference) => !exists(reference, targets));
}

/**
 * Refuses a filter that names a ticket id, a title or a milestone the project lacks, unless the
 * filter it replaces named it too: a thing deleted since that filter was saved stays named, and the
 * plan shows it as missing.
 */
export function checkFilterReferences(
  source: string,
  node: FilterNode | null,
  targets: FilterTargets,
  previous: FilterNode | null,
): void {
  const kept = new Set(filterReferences(previous).map(referenceKey));
  for (const { reference, start } of placedReferences(node)) {
    if (exists(reference, targets) || kept.has(referenceKey(reference))) continue;
    // A title is ticket content, so the message does not repeat it.
    const what =
      reference.field === "id"
        ? `ticket ${reference.value} does not exist`
        : reference.field === "title"
          ? "no ticket has this title"
          : `milestone "${reference.value}" does not exist`;
    throw filterError(source, start, what, {
      field: reference.field,
      ...(reference.field === "title" ? {} : { value: reference.value }),
    });
  }
}

function referenceText(reference: FilterReference): string {
  switch (reference.field) {
    case "id":
      return `ticket ${reference.value}`;
    case "title":
      return `a ticket titled ${quoteFilterText(reference.value)}`;
    case "milestone":
      return `milestone ${quoteFilterText(reference.value)}`;
  }
}

/** The references, as in `milestone "Beta", ticket 12`. */
export function referencesText(references: readonly FilterReference[]): string {
  return references.map(referenceText).join(", ");
}

/** What a plan says of the references its filter names that the project lacks; empty for none. */
export function missingText(missing: readonly FilterReference[]): string {
  if (missing.length === 0) return "";
  return `the filter names what does not exist: ${referencesText(missing)}`;
}

/** The text in double quotes, `"` and `\` escaped, as a filter reads it back. */
export function quoteFilterText(text: string): string {
  return `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

function withReplacements(
  source: string,
  replacements: readonly { readonly start: number; readonly end: number; readonly text: string }[],
): string {
  let result = source;
  for (const { start, end, text } of [...replacements].sort((a, b) => b.start - a.start)) {
    result = result.slice(0, start) + text + result.slice(end);
  }
  return result;
}

/**
 * The filter with every quoted value of the field that names `from` naming `to` instead, the rest of
 * the text as it was. Text that does not parse is returned as it is.
 */
export function renamedInFilter(
  source: string,
  field: "milestone" | "tag",
  from: string,
  to: string,
): string {
  let node: FilterNode | null;
  try {
    node = parseFilter(source);
  } catch {
    return source;
  }
  const replacements = comparisons(node)
    .filter((comparison) => comparison.field === field)
    .flatMap((comparison) => comparison.values)
    .filter((value) => value.kind === "text" && sameName(value.text, from))
    .map((value) => ({ start: value.start, end: value.end, text: quoteFilterText(to) }));
  return withReplacements(source, replacements);
}

/**
 * The filter that holds what this one holds but the ticket. A last `id != …` or `id not in (…)` of
 * the filter's top `and` takes the id; otherwise `and id != <id>` is added, the filter in
 * parentheses when it is an `or`.
 */
export function filterWithout(source: string | null, id: number): string {
  const node = source === null ? null : parseFilter(source);
  if (source === null || node === null) return `id != ${id}`;
  const last = node.kind === "and" ? node.items.at(-1) : node;
  if (last?.kind === "compare" && last.field === "id" && last.negated) {
    const ids = [
      ...new Set([...last.values.flatMap((value) => (value.kind === "id" ? [value.id] : [])), id]),
    ];
    const text = ids.length === 1 ? `id != ${ids[0]}` : `id not in (${ids.join(", ")})`;
    return withReplacements(source, [{ start: last.start, end: last.end, text }]);
  }
  const trimmed = source.trim();
  return node.kind === "or" ? `(${trimmed}) and id != ${id}` : `${trimmed} and id != ${id}`;
}
