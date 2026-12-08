import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";
import { arrowInField, type Step } from "../widgets/commands.ts";
import { type Controls, createControls } from "../widgets/controls.ts";

/** Active while focus is inside `PageView` (reader or thread panel) and no composer is open. */
export const PAGE_THREADS_LAYER = "field:page-threads" satisfies LayerId;
/** Active while the thread panel box itself has focus. */
export const THREAD_PANEL_LAYER = "field:thread-panel" satisfies LayerId;
/** Active while focus is inside the inline new-thread or reply composer. */
export const THREAD_COMPOSER_LAYER = "field:thread-composer" satisfies LayerId;

export interface PageThreadsControl {
  hasThreads(): boolean;
  hasActiveThread(): boolean;
  /** A thread on an archived page can be read, and nothing else. */
  canWrite(): boolean;
  walkThread(step: Step): boolean;
  openReplyComposer(): boolean;
  toggleResolved(): boolean;
  deleteActiveThread(): boolean;
  closeActiveThread(): boolean;
  canSwitchPart(step: Step): boolean;
  switchPart(step: Step): boolean;
  /**
   * From the page to the panel (1) or back (-1), by the arrows along `axis`: `right` and `left` while
   * the panel is beside the page, `down` and `up` while it is under it.
   */
  canSide(step: Step, axis: "row" | "column"): boolean;
  side(step: Step, axis: "row" | "column"): boolean;
}

export interface ThreadPanelControl {
  canScroll(): boolean;
  scrollBy(delta: number): void;
}

export interface ThreadComposerControl {
  submit(): void;
  cancel(): void;
}

export const PAGE_THREADS: Controls<PageThreadsControl> = createControls();
export const THREAD_PANELS: Controls<ThreadPanelControl> = createControls();
export const THREAD_COMPOSERS: Controls<ThreadComposerControl> = createControls();

function pageThreadsOf(context: CommandContext): PageThreadsControl | undefined {
  return PAGE_THREADS.nearest(context.renderer);
}

function canWriteThread(context: CommandContext): boolean {
  const threads = pageThreadsOf(context);
  return threads?.hasActiveThread() === true && threads.canWrite();
}

/** An arrow comes here only when the reader or the panel had no use for it, as at its edge. */
function sideCommand(
  id: string,
  title: string,
  key: string,
  step: Step,
  axis: "row" | "column",
): CommandSpec {
  return {
    id,
    title,
    layer: PAGE_THREADS_LAYER,
    keys: [key],
    footer: "hide",
    available: (context) => pageThreadsOf(context)?.canSide(step, axis) === true,
    run(context, key) {
      const threads = pageThreadsOf(context);
      if (threads === undefined || arrowInField(context, key) || !threads.side(step, axis)) {
        return false;
      }
    },
  };
}

function threadPanelOf(context: CommandContext): ThreadPanelControl | undefined {
  return THREAD_PANELS.nearest(context.renderer);
}

function composerOf(context: CommandContext): ThreadComposerControl | undefined {
  return THREAD_COMPOSERS.nearest(context.renderer);
}

/** Commands for navigating, replying to, resolving, and deleting page comment threads. */
export const PAGE_THREAD_COMMANDS: readonly CommandSpec[] = [
  {
    id: "page-thread.next",
    title: "Next thread",
    layer: PAGE_THREADS_LAYER,
    keys: ["]"],
    footer: { title: "Next thread", order: 8 },
    available: (context) => pageThreadsOf(context)?.hasThreads() === true,
    run(context) {
      const threads = pageThreadsOf(context);
      if (threads === undefined || !threads.walkThread(1)) return false;
    },
  },
  {
    id: "page-thread.previous",
    title: "Previous thread",
    layer: PAGE_THREADS_LAYER,
    keys: ["["],
    footer: "hide",
    available: (context) => pageThreadsOf(context)?.hasThreads() === true,
    run(context) {
      const threads = pageThreadsOf(context);
      if (threads === undefined || !threads.walkThread(-1)) return false;
    },
  },
  {
    id: "page-thread.reply",
    title: "Reply to thread",
    layer: PAGE_THREADS_LAYER,
    keys: ["r"],
    footer: { title: "Reply", order: 3 },
    available: (context) => canWriteThread(context),
    run(context) {
      const threads = pageThreadsOf(context);
      if (threads === undefined || !threads.openReplyComposer()) return false;
    },
  },
  {
    id: "page-thread.toggle-resolved",
    title: "Resolve or reopen thread",
    layer: PAGE_THREADS_LAYER,
    keys: ["x"],
    footer: { title: "Resolve", order: 4 },
    available: (context) => canWriteThread(context),
    run(context) {
      const threads = pageThreadsOf(context);
      if (threads === undefined || !threads.toggleResolved()) return false;
    },
  },
  {
    id: "page-thread.delete",
    title: "Delete thread",
    layer: PAGE_THREADS_LAYER,
    // The delete key of a Mac keyboard sends backspace.
    keys: ["delete", "backspace"],
    footer: { title: "Delete thread", order: 5 },
    available: (context) => canWriteThread(context),
    run(context) {
      const threads = pageThreadsOf(context);
      if (threads === undefined || !threads.deleteActiveThread()) return false;
    },
  },
  {
    id: "page-thread.close",
    title: "Close thread",
    layer: PAGE_THREADS_LAYER,
    keys: ["escape"],
    footer: { title: "Close", order: 9 },
    available: (context) => pageThreadsOf(context)?.hasActiveThread() === true,
    run(context) {
      const threads = pageThreadsOf(context);
      if (threads === undefined || !threads.closeActiveThread()) return false;
    },
  },
  {
    id: "page-thread.switch-part",
    title: "Switch between page and thread panel",
    layer: PAGE_THREADS_LAYER,
    keys: ["tab", "shift+tab"],
    footer: "hide",
    available: (context) => {
      const threads = pageThreadsOf(context);
      return threads !== undefined && (threads.canSwitchPart(1) || threads.canSwitchPart(-1));
    },
    run(context, key) {
      const threads = pageThreadsOf(context);
      const step: Step = key?.shift === true ? -1 : 1;
      if (threads === undefined || !threads.switchPart(step)) return false;
    },
  },
  sideCommand("page-thread.right", "Thread panel", "right", 1, "row"),
  sideCommand("page-thread.left", "Page", "left", -1, "row"),
  sideCommand("page-thread.down", "Thread panel", "down", 1, "column"),
  sideCommand("page-thread.up", "Page", "up", -1, "column"),
  {
    id: "page-thread.scroll-up",
    title: "Scroll thread up",
    layer: THREAD_PANEL_LAYER,
    keys: ["k"],
    footer: "hide",
    available: (context) => threadPanelOf(context)?.canScroll() === true,
    run(context) {
      const panel = threadPanelOf(context);
      if (panel === undefined || !panel.canScroll()) return false;
      panel.scrollBy(-1);
    },
  },
  {
    id: "page-thread.scroll-down",
    title: "Scroll thread down",
    layer: THREAD_PANEL_LAYER,
    keys: ["j"],
    footer: "hide",
    available: (context) => threadPanelOf(context)?.canScroll() === true,
    run(context) {
      const panel = threadPanelOf(context);
      if (panel === undefined || !panel.canScroll()) return false;
      panel.scrollBy(1);
    },
  },
  {
    id: "page-thread.submit",
    title: "Post comment",
    layer: THREAD_COMPOSER_LAYER,
    keys: ["mod+s"],
    footer: { title: "Post", order: 1 },
    run(context) {
      const composer = composerOf(context);
      if (composer === undefined) return false;
      composer.submit();
    },
  },
  {
    id: "page-thread.cancel",
    title: "Cancel comment",
    layer: THREAD_COMPOSER_LAYER,
    keys: ["escape"],
    footer: { title: "Cancel", order: 2 },
    run(context) {
      const composer = composerOf(context);
      if (composer === undefined) return false;
      composer.cancel();
    },
  },
];
