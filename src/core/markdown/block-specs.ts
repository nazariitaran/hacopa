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
}

/** The name `holds` gives markdown between blocks. */
export const MARKDOWN_CONTENT = "markdown";

export const BLOCK_SPECS: readonly BlockSpec[] = [];

/** The spec of the block with this name. */
export function blockSpec(name: string): BlockSpec | undefined {
  return BLOCK_SPECS.find((spec) => spec.name === name);
}
