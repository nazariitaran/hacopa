import type { CommandSpec } from "../../commands/registry.ts";
import { stopCommand } from "./commands.ts";

const TAB_FOOTER = { group: "reader.tabs", title: "Switch tab", order: 3 } as const;

/** The keys of the blocks' and the task items' stops. */
export const BLOCK_COMMANDS: readonly CommandSpec[] = [
  // `enter` already shows as the stop's action.
  stopCommand("reader.toggle", "Toggle", ["space"], "toggle", "hide"),
  stopCommand("reader.previous-tab", "Previous tab", ["left"], "previous", TAB_FOOTER),
  stopCommand("reader.next-tab", "Next tab", ["right"], "next", TAB_FOOTER),
  stopCommand("reader.sort-next", "Sort", ["o"], "sortNext", { title: "Sort", order: 4 }),
  stopCommand("reader.sort-reverse", "Reverse sort", ["shift+o"], "sortReverse", {
    title: "Reverse",
    order: 5,
  }),
];
