import { DIAGRAM_VIEW } from "./diagram-block.ts";
import { LAYOUT_VIEWS } from "./layout-blocks.ts";
import { linkLook } from "./links.ts";
import { PLAN_VIEWS } from "./plan-block.ts";
import type { BlockViews, FenceViews, MarkdownStops } from "./runs.ts";
import { taskStop } from "./tasks.ts";
import { TICKET_VIEWS } from "./ticket-blocks.ts";

/**
 * How each `:::` and `::` block draws, by name, one entry a block. A block with no entry draws its
 * children, or its line as written in `mutedText`.
 */
export const BLOCK_VIEWS: BlockViews = { ...LAYOUT_VIEWS, ...TICKET_VIEWS, ...PLAN_VIEWS };

/** The stops on the markdown the layout draws itself, one hook a kind; with none, no stop. */
export const MARKDOWN_STOPS: MarkdownStops = { task: taskStop, link: linkLook };

/**
 * How a fenced code block draws, by its language in lower case, before the layout draws it as code.
 * A view that declines leaves it to draw as code.
 */
export const FENCE_VIEWS: FenceViews = { mermaid: DIAGRAM_VIEW };
