import type { InboxAbout, InboxStatusFilter } from "../../core/entities/inbox.ts";
import {
  type FilterControl,
  filterCommandNames,
  filterCommands,
} from "../commands/filter-commands.ts";
import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";
import type { AppStore } from "../state/app-state.ts";
import { stepFilter } from "../state/inbox.ts";
import { type Controls, createControls } from "../widgets/controls.ts";

export const INBOX_LAYER = "page:inbox" satisfies LayerId;
/** Active while focus is in the Inbox's table, below the table's own row keys. */
export const INBOX_TABLE_LAYER = "field:inbox-table" satisfies LayerId;
/** Active while focus is in the Inbox's filter field, over the field's own keys. */
export const INBOX_FILTER_LAYER = "field:inbox-filter" satisfies LayerId;

/** What the Inbox's commands do; false when there was nothing to do. */
export interface InboxControl extends FilterControl {
  /** The item under the cursor as the state holds it now, or none. */
  cursorItem():
    | {
        readonly id: number;
        readonly about: InboxAbout;
        readonly read: boolean;
        readonly index: number;
      }
    | undefined;
  nextSort(): boolean;
  reverseSort(): boolean;
  hasSort(): boolean;
}

export const INBOXES: Controls<InboxControl> = createControls();

function withProject(context: CommandContext): AppStore | undefined {
  const app = context.app();
  return app === undefined || app.getState().project === null ? undefined : app;
}

function showFilter(filter: (now: InboxStatusFilter) => InboxStatusFilter) {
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
  ...filterCommands({
    names: filterCommandNames("inbox", ["item", "items"]),
    listLayer: INBOX_TABLE_LAYER,
    filterLayer: INBOX_FILTER_LAYER,
    controls: INBOXES,
  }),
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
    id: "inbox.next-filter",
    title: "Next view",
    layer: INBOX_LAYER,
    keys: ["]"],
    footer: { place: "view", group: "step", title: "View", order: 2 },
    run: showFilter((now) => stepFilter(now, 1)),
  },
  {
    id: "inbox.previous-filter",
    title: "Previous view",
    layer: INBOX_LAYER,
    keys: ["["],
    footer: { place: "view", group: "step", title: "View", order: 1 },
    run: showFilter((now) => stepFilter(now, -1)),
  },
  {
    id: "inbox.open",
    title: "Open comment",
    layer: INBOX_LAYER,
    keys: ["return"],
    footer: { title: "Open", order: 5 },
    available: (context) => INBOXES.nearest(context.renderer)?.cursorItem() !== undefined,
    run(context) {
      const app = withProject(context);
      const item = INBOXES.nearest(context.renderer)?.cursorItem();
      if (app === undefined || item === undefined) return false;
      app.actions.selectInboxItem(item.id, item.index);
      if (holds(app, item.about)) {
        openAbout(app, item.about);
        return;
      }
      // An agent may have flagged a comment on a ticket or page made since the state was read.
      void app.actions.refresh().then(() => {
        if (holds(app, item.about)) openAbout(app, item.about);
        else app.actions.showNotice(`${aboutName(item.about)} no longer exists`, "error");
      });
    },
  },
  {
    id: "inbox.mark-read",
    title: "Mark read",
    layer: INBOX_TABLE_LAYER,
    keys: ["r"],
    footer: { title: "Read" },
    available: (context) => INBOXES.nearest(context.renderer)?.cursorItem()?.read === false,
    run: markCursor(true),
  },
  {
    id: "inbox.mark-unread",
    title: "Mark unread",
    layer: INBOX_TABLE_LAYER,
    keys: ["u"],
    footer: { title: "Unread" },
    available: (context) => INBOXES.nearest(context.renderer)?.cursorItem()?.read === true,
    run: markCursor(false),
  },
];

function holds(app: AppStore, about: InboxAbout): boolean {
  const project = app.getState().project;
  if (project === null) return false;
  return about.kind === "page-thread"
    ? project.pages.some((page) => page.id === about.pageId)
    : project.tickets.some((ticket) => ticket.id === about.ticketId);
}

function aboutName(about: InboxAbout): string {
  return about.kind === "page-thread" ? `page "${about.pageName}"` : `#${about.ticketId}`;
}

function openAbout(app: AppStore, about: InboxAbout): void {
  if (about.kind === "page-thread") app.actions.pushDoc(about.pageId, { threadId: about.threadId });
  else app.actions.pushTicket(about.ticketId);
}

function markCursor(read: boolean) {
  return (context: CommandContext): boolean | undefined => {
    const app = withProject(context);
    const item = INBOXES.nearest(context.renderer)?.cursorItem();
    if (app === undefined || item === undefined || item.read === read) return false;
    app.actions.selectInboxItem(item.id, item.index);
    void app.actions.markInbox({ item: item.id }, read);
    return undefined;
  };
}
