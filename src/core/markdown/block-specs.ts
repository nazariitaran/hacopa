import { STATUS_CATEGORIES } from "../status.ts";

/**
 * The `:::` and `::` blocks a page may hold, as the reader, the page checker and the syntax
 * reference read them. A block is one entry of `BLOCK_SPECS`; nothing else names it.
 */

export interface AttributeSpec {
  readonly name: string;
  /** How the syntax reference shows its value, such as `yes`, `<n>` or `note|tip`. */
  readonly value: string;
  /** The values it takes; with none, any value `allows` lets through. */
  readonly values?: readonly string[];
  /** Whether a value is allowed; with neither this nor `values`, any text is. */
  readonly allows?: (value: string) => boolean;
  /** A block without it is refused: rule `missing-attribute`. */
  readonly required?: true;
  /** What in the project its value names, ignoring case, which the page checker looks up. */
  readonly refersTo?: ProjectReference;
}

/** What a block's attribute can name in the project. */
export type ProjectReference = "status" | "milestone" | "plan";

export interface BlockSpec {
  readonly name: string;
  /** A `:::` block holds others up to its `:::`; a `::` block is one line. */
  readonly kind: "container" | "one-line";
  readonly attributes: readonly AttributeSpec[];
  /**
   * The blocks it may hold, by name, `markdown` for markdown; with none, any. A one-line block holds
   * nothing.
   */
  readonly holds?: readonly string[];
  /** The blocks it may stand in, by name; with none, anywhere. */
  readonly within?: readonly string[];
}

/** The name `holds` gives markdown between blocks. */
export const MARKDOWN_CONTENT = "markdown";

/** A callout's tones, the first the default. */
export const CALLOUT_TONES = ["note", "tip", "warning", "danger"] as const;
export type CalloutTone = (typeof CALLOUT_TONES)[number];

const POSITIVE_INT = /^[1-9][0-9]*$/;
const isPositiveInt = (value: string): boolean =>
  POSITIVE_INT.test(value) && Number.isSafeInteger(Number(value));

/** A `::ticket-table` block's columns, in the order it draws them when it names none. */
export const TICKET_TABLE_COLUMNS = [
  "id",
  "title",
  "status",
  "milestone",
  "tags",
  "assignee",
  "updated",
] as const;

const isColumnList = (value: string): boolean => {
  const parts = value.split(",");
  return (
    parts.every((part) => (TICKET_TABLE_COLUMNS as readonly string[]).includes(part)) &&
    new Set(parts).size === parts.length
  );
};

const TICKET_FILTER_ATTRIBUTES: readonly AttributeSpec[] = [
  { name: "status", value: "<s>", refersTo: "status" },
  { name: "category", value: STATUS_CATEGORIES.join("|"), values: STATUS_CATEGORIES },
  { name: "tag", value: "<t>" },
  { name: "assignee", value: "<a>" },
  { name: "milestone", value: "<m>", refersTo: "milestone" },
];

const LIMIT_ATTRIBUTE: AttributeSpec = {
  name: "limit",
  value: "<n>",
  allows: isPositiveInt,
};

export const BLOCK_SPECS: readonly BlockSpec[] = [
  { name: "tabs", kind: "container", attributes: [], holds: ["tab"] },
  { name: "tab", kind: "container", attributes: [], within: ["tabs"] },
  {
    name: "details",
    kind: "container",
    attributes: [{ name: "open", value: "yes|no", values: ["yes", "no"] }],
  },
  {
    name: "callout",
    kind: "container",
    attributes: [{ name: "tone", value: CALLOUT_TONES.join("|"), values: CALLOUT_TONES }],
  },
  { name: "columns", kind: "container", attributes: [], holds: ["column"] },
  { name: "column", kind: "container", attributes: [], within: ["columns"] },
  {
    name: "ticket-list",
    kind: "one-line",
    attributes: [...TICKET_FILTER_ATTRIBUTES, LIMIT_ATTRIBUTE],
  },
  {
    name: "ticket-table",
    kind: "one-line",
    attributes: [
      ...TICKET_FILTER_ATTRIBUTES,
      { name: "columns", value: TICKET_TABLE_COLUMNS.join(","), allows: isColumnList },
      { name: "sort", value: "<column>", values: TICKET_TABLE_COLUMNS },
      { name: "desc", value: "yes|no", values: ["yes", "no"] },
      LIMIT_ATTRIBUTE,
    ],
  },
  {
    name: "progress",
    kind: "one-line",
    attributes: [...TICKET_FILTER_ATTRIBUTES],
  },
  {
    name: "plan",
    kind: "one-line",
    attributes: [{ name: "name", value: "<plan>", required: true, refersTo: "plan" }],
  },
];

/** The spec of the block with this name. */
export function blockSpec(name: string): BlockSpec | undefined {
  return BLOCK_SPECS.find((spec) => spec.name === name);
}
