import type { ThreadStatusFilter } from "../../core/comment.ts";
import {
  type CommandContext,
  type CommandSpec,
  FOOTER_MOVE,
  type LayerId,
} from "../commands/registry.ts";
import type { AppStore } from "../state/app-state.ts";
import { stepFilter } from "../state/inbox.ts";
import type { Step } from "../widgets/commands.ts";
import { type Controls, createControls } from "../widgets/controls.ts";

export const INBOX_LAYER = "page:inbox" satisfies LayerId;
/** Active while focus is in the Inbox's table, below the table's own row keys. */
export const INBOX_TABLE_LAYER = "field:inbox-table" satisfies LayerId;
/** Active while focus is in the Inbox's filter field, over the field's own keys. */
export const INBOX_FILTER_LAYER = "field:inbox-filter" satisfies LayerId;

/** What the Inbox's commands do; false when there was nothing to do. */
export interface InboxControl {
  /** The thread under the cursor as the state holds it now, or none. */
  cursorThread():
    | { readonly id: number; readonly pageId: number; readonly index: number }
    | undefined;
  focusFilter(): boolean;
  leaveFilter(): boolean;
  clearFilter(): boolean;
  hasFilter(): boolean;
  /** Whether the filters leave any row to move over. */
  hasRows(): boolean;
  /** Moves the table's cursor while the filter field has focus. */
  move(step: Step): boolean;
  nextSort(): boolean;
  reverseSort(): boolean;
  hasSort(): boolean;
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

function on(run: (control: InboxControl) => boolean) {
  return (context: CommandContext): boolean | undefined => {
    const control = INBOXES.nearest(context.renderer);
    if (control === undefined) return false;
    return run(control) ? undefined : false;
  };
}

function has(check: (control: InboxControl) => boolean) {
  return (context: CommandContext): boolean => {
    const control = INBOXES.nearest(context.renderer);
    return control !== undefined && check(control);
  };
}

export const INBOX_COMMANDS: readonly CommandSpec[] = [
  {
    id: "inbox.filter",
    title: "Filter threads",
    layer: INBOX_TABLE_LAYER,
    keys: ["/"],
    footer: { title: "Filter" },
    run: on((inbox) => inbox.focusFilter()),
  },
  {
    id: "inbox.clear-filter",
    title: "Clear filter",
    layer: INBOX_TABLE_LAYER,
    keys: ["escape"],
    available: has((inbox) => inbox.hasFilter()),
    run: on((inbox) => inbox.clearFilter()),
  },
  {
    id: "inbox.next-sort",
    title: "Sort by next column",
    layer: INBOX_TABLE_LAYER,
    keys: ["o"],
    footer: { title: "Sort" },
    run: on((inbox) => inbox.nextSort()),
  },
  {
    id: "inbox.reverse-sort",
    title: "Reverse sort",
    layer: INBOX_TABLE_LAYER,
    keys: ["shift+o"],
    footer: { title: "Reverse" },
    available: has((inbox) => inbox.hasSort()),
    run: on((inbox) => inbox.reverseSort()),
  },
  {
    id: "inbox.leave-filter",
    title: "Leave filter",
    layer: INBOX_FILTER_LAYER,
    keys: ["escape"],
    run: on((inbox) => inbox.leaveFilter()),
  },
  {
    id: "inbox.filter-up",
    title: "Previous thread",
    layer: INBOX_FILTER_LAYER,
    keys: ["up"],
    footer: FOOTER_MOVE,
    available: has((inbox) => inbox.hasRows()),
    run: on((inbox) => inbox.move(-1)),
  },
  {
    id: "inbox.filter-down",
    title: "Next thread",
    layer: INBOX_FILTER_LAYER,
    keys: ["down"],
    footer: FOOTER_MOVE,
    available: has((inbox) => inbox.hasRows()),
    run: on((inbox) => inbox.move(1)),
  },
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
    title: "Open thread",
    layer: INBOX_LAYER,
    keys: ["return"],
    footer: { title: "Open", order: 5 },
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
