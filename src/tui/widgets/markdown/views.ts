import type { BlockViews, MarkdownStops } from "./runs.ts";

/**
 * How each `:::` and `::` block draws, by name, one entry a block. A block with no entry draws its
 * children, or its line as written in `mutedText`.
 */
export const BLOCK_VIEWS: BlockViews = {};

/** The stops on the markdown the layout draws itself, one hook a kind; with none, no stop. */
export const MARKDOWN_STOPS: MarkdownStops = {};
