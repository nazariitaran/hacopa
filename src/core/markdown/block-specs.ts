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
}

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
];

/** The spec of the block with this name. */
export function blockSpec(name: string): BlockSpec | undefined {
  return BLOCK_SPECS.find((spec) => spec.name === name);
}
