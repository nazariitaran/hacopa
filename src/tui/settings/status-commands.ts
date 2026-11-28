import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";
import type { Step } from "../widgets/commands.ts";
import { type Controls, createControls } from "../widgets/controls.ts";

/** Active while focus is in the status list, below the list's own row keys. */
export const STATUS_LIST_LAYER = "field:statuses" satisfies LayerId;

/** What the status list's commands do to the status under its cursor; false when they do nothing. */
export interface StatusListControl {
  add(): boolean;
  rename(): boolean;
  move(step: Step): boolean;
  remove(): boolean;
  setStarting(): boolean;
}

export const STATUS_LISTS: Controls<StatusListControl> = createControls();

function onList(run: (list: StatusListControl) => boolean) {
  return (context: CommandContext): boolean | undefined => {
    const list = STATUS_LISTS.nearest(context.renderer);
    if (list === undefined) return false;
    return run(list) ? undefined : false;
  };
}

export const STATUS_COMMANDS: readonly CommandSpec[] = [
  {
    id: "statuses.add",
    title: "Add status",
    layer: STATUS_LIST_LAYER,
    keys: ["a"],
    footer: { title: "Add" },
    run: onList((list) => list.add()),
  },
  {
    id: "statuses.rename",
    title: "Rename status",
    layer: STATUS_LIST_LAYER,
    keys: ["r"],
    footer: { title: "Rename" },
    run: onList((list) => list.rename()),
  },
  {
    id: "statuses.move-up",
    title: "Move status up",
    layer: STATUS_LIST_LAYER,
    keys: ["shift+up"],
    footer: { group: "reorder", title: "Reorder" },
    run: onList((list) => list.move(-1)),
  },
  {
    id: "statuses.move-down",
    title: "Move status down",
    layer: STATUS_LIST_LAYER,
    keys: ["shift+down"],
    footer: { group: "reorder", title: "Reorder" },
    run: onList((list) => list.move(1)),
  },
  {
    id: "statuses.remove",
    title: "Remove status",
    layer: STATUS_LIST_LAYER,
    keys: ["delete", "backspace"],
    footer: { title: "Remove" },
    run: onList((list) => list.remove()),
  },
  {
    id: "statuses.set-starting",
    title: "Start new tickets here",
    layer: STATUS_LIST_LAYER,
    keys: ["s"],
    footer: { title: "Start" },
    run: onList((list) => list.setStarting()),
  },
];
