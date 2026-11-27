import type { CommandSpec, LayerId } from "../commands/registry.ts";
import { type Controls, createControls } from "../widgets/controls.ts";

export const START_LAYER = "page:start" satisfies LayerId;

/** What the start page's commands do. */
export interface StartControl {
  /** Moves focus on: the create form, the project list, the link button, and round again. */
  next(): void;
  /** Links the folder to the project under the list's cursor; false unless the list has focus. */
  link(): boolean;
}

/** Tied to the page's box, which holds focus itself while none of its parts has it. */
export const START_PAGES: Controls<StartControl> = createControls();

export const START_COMMANDS: readonly CommandSpec[] = [
  {
    id: "start.next-part",
    title: "Next part",
    layer: START_LAYER,
    footer: { title: "Next" },
    keys: ["tab"],
    run(context) {
      const page = START_PAGES.nearest(context.renderer);
      if (page === undefined) return false;
      page.next();
    },
  },
  {
    id: "start.link",
    title: "Link",
    layer: START_LAYER,
    keys: ["return"],
    run: (context) => START_PAGES.nearest(context.renderer)?.link() ?? false,
  },
];
