import type { CommandSpec } from "../../commands/registry.ts";
import { readerOf, stopCommand } from "./commands.ts";

const TAB_FOOTER = { group: "reader.tabs", title: "Switch tab", order: 3 } as const;

/** The keys of the blocks' and the task items' stops. */
export const BLOCK_COMMANDS: readonly CommandSpec[] = [
  // Shown only where `enter` does something else, or nothing: else `enter` shows as the toggle.
  stopCommand("reader.toggle", "Toggle", ["space"], "toggle", {
    title: "Toggle",
    order: 3,
    when: (context) => readerOf(context)?.sameAction("act", "toggle") === false,
  }),
  stopCommand("reader.previous-tab", "Previous tab", ["left"], "previous", TAB_FOOTER),
  stopCommand("reader.next-tab", "Next tab", ["right"], "next", TAB_FOOTER),
  stopCommand("reader.sort-next", "Sort", ["o"], "sortNext", { title: "Sort", order: 4 }),
  stopCommand("reader.sort-reverse", "Reverse sort", ["shift+o"], "sortReverse", {
    title: "Reverse",
    order: 5,
  }),
];
