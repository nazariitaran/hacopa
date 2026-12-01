import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";
import type { Step } from "../widgets/commands.ts";
import { type Controls, createControls } from "../widgets/controls.ts";

export const START_LAYER = "page:start" satisfies LayerId;

/** What the start page's commands do. */
export interface StartControl {
  /** Moves focus on: the create form, the project list, the link button, and round again. */
  next(): void;
  /** Moves focus by `step` in that order, stopping at the ends; false there. */
  step(step: Step): boolean;
  canStep(step: Step): boolean;
  /** Links the folder to the project under the list's cursor; false unless the list has focus. */
  link(): boolean;
}

/** Tied to the page's box, which holds focus itself while none of its parts has it. */
export const START_PAGES: Controls<StartControl> = createControls();

/** An arrow comes here only when the focused part had no use for it, as past a list's last row. */
function stepPart(step: Step) {
  return (context: CommandContext): boolean | undefined => {
    return START_PAGES.nearest(context.renderer)?.step(step) ? undefined : false;
  };
}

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
    id: "start.up",
    title: "Previous part",
    layer: START_LAYER,
    keys: ["up"],
    footer: "hide",
    available: (context) => START_PAGES.nearest(context.renderer)?.canStep(-1) === true,
    run: stepPart(-1),
  },
  {
    id: "start.down",
    title: "Next part",
    layer: START_LAYER,
    keys: ["down"],
    footer: "hide",
    available: (context) => START_PAGES.nearest(context.renderer)?.canStep(1) === true,
    run: stepPart(1),
  },
  {
    id: "start.link",
    title: "Link",
    layer: START_LAYER,
    keys: ["return"],
    run: (context) => START_PAGES.nearest(context.renderer)?.link() ?? false,
  },
];
