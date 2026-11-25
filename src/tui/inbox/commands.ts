import type { ThreadStatusFilter } from "../../core/comment.ts";
import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";
import type { AppStore } from "../state/app-state.ts";
import { stepFilter } from "../state/inbox.ts";
import { type Controls, createControls } from "../widgets/controls.ts";

export const INBOX_LAYER = "page:inbox" satisfies LayerId;

export interface InboxControl {
  /** The thread under the cursor as the state holds it now, or none. */
  cursorThread():
    | { readonly id: number; readonly pageId: number; readonly index: number }
    | undefined;
}

export const INBOXES: Controls<InboxControl> = createControls();

function withProject(context: CommandContext): AppStore | undefined {
  const app = context.app();
  return app === undefined || app.getState().project === null ? undefined : app;
}

function showFilter(filter: (now: ThreadStatusFilter) => ThreadStatusFilter) {
  return (context: CommandContext): boolean => {
    const app = withProject(context);
    if (app === undefined) return false;
    app.actions.filterInbox(filter(app.getState().inboxPage.filter));
    return true;
  };
}

export const INBOX_COMMANDS: readonly CommandSpec[] = [
  {
    id: "inbox.next-filter",
    title: "Next filter",
    layer: INBOX_LAYER,
    keys: ["]"],
    footer: { place: "view", group: "step", title: "Filter", order: 2 },
    run: showFilter((now) => stepFilter(now, 1)),
  },
  {
    id: "inbox.previous-filter",
    title: "Previous filter",
    layer: INBOX_LAYER,
    keys: ["["],
    footer: { place: "view", group: "step", title: "Filter", order: 1 },
    run: showFilter((now) => stepFilter(now, -1)),
  },
  {
    id: "inbox.filter-open",
    title: "Open threads",
    layer: INBOX_LAYER,
    keys: ["1"],
    footer: { place: "view", title: "Open", order: 3 },
    run: showFilter(() => "open"),
  },
  {
    id: "inbox.filter-resolved",
    title: "Resolved threads",
    layer: INBOX_LAYER,
    keys: ["2"],
    footer: { place: "view", title: "Resolved", order: 4 },
    run: showFilter(() => "resolved"),
  },
  {
    id: "inbox.filter-all",
    title: "All threads",
    layer: INBOX_LAYER,
    keys: ["3"],
    footer: { place: "view", title: "All", order: 5 },
    run: showFilter(() => "all"),
  },
  {
    id: "inbox.open",
    title: "Go to thread",
    layer: INBOX_LAYER,
    keys: ["return"],
    footer: { title: "Go to", order: 5 },
    available: (context) => INBOXES.nearest(context.renderer)?.cursorThread() !== undefined,
    run(context) {
      const app = withProject(context);
      const thread = INBOXES.nearest(context.renderer)?.cursorThread();
      if (app === undefined || thread === undefined) return false;
      app.actions.selectInboxThread(thread.id, thread.index);
      app.actions.pushDoc(thread.pageId, { threadId: thread.id });
    },
  },
];
