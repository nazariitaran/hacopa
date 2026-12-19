import type { CommandSpec, FooterSpec } from "../../commands/registry.ts";
import { READERS, stopCommand } from "./commands.ts";

const TAB_FOOTER: FooterSpec = {
  group: "reader.tabs",
  title: (context) =>
    READERS.nearest(context.renderer)?.canAct("scrollFastLeft") === true ? "Scroll" : "Switch tab",
  order: 3,
};

/** The keys of the blocks' and the task items' stops. */
export const BLOCK_COMMANDS: readonly CommandSpec[] = [
  // `enter` already shows as the stop's action.
  stopCommand("reader.toggle", "Toggle", ["space"], "toggle", "hide"),
  stopCommand(
    "reader.previous-tab",
    "Previous tab or scroll left",
    ["left"],
    "previous",
    TAB_FOOTER,
  ),
  stopCommand("reader.next-tab", "Next tab or scroll right", ["right"], "next", TAB_FOOTER),
  stopCommand(
    "reader.scroll-fast-left",
    "Scroll code left faster",
    ["shift+left"],
    "scrollFastLeft",
    "hide",
  ),
  stopCommand(
    "reader.scroll-fast-right",
    "Scroll code right faster",
    ["shift+right"],
    "scrollFastRight",
    "hide",
  ),
  stopCommand("reader.sort-next", "Sort", ["o"], "sortNext", { title: "Sort", order: 4 }),
  stopCommand("reader.sort-reverse", "Reverse sort", ["shift+o"], "sortReverse", {
    title: "Reverse",
    order: 5,
  }),
];
