import type { CliRenderer, KeyEvent } from "@opentui/core";
import { DIAGRAM_COMMANDS } from "../diagrams/diagram-commands.ts";
import { DOCS_COMMANDS } from "../docs/commands.ts";
import { DOC_EDITOR_COMMANDS } from "../docs/editor-commands.ts";
import { PAGE_THREAD_COMMANDS } from "../docs/thread-commands.ts";
import { copySelection, cutSelection, pasteIntoField } from "../editing/clipboard-keys.ts";
import { INBOX_COMMANDS } from "../inbox/commands.ts";
import { MILESTONE_COMMANDS } from "../milestones/commands.ts";
import { PLAN_COMMANDS } from "../plans/commands.ts";
import { PLAN_VIEW_COMMANDS } from "../plans/plan-commands.ts";
import { SETTINGS_COMMANDS } from "../settings/commands.ts";
import { STATUS_COMMANDS } from "../settings/status-commands.ts";
import { openPalette, PALETTE_OPEN, toggleHelp } from "../shell/command-lists.ts";
import { confirm } from "../shell/dialogs.tsx";
import { holdsUnsavedWork } from "../shell/unsaved-work.ts";
import { START_COMMANDS } from "../start/commands.ts";
import type { AppStore, PlainScreenKind } from "../state/app-state.ts";
import { BACKLOG_COMMANDS } from "../tickets/backlog-commands.ts";
import { BOARD_COMMANDS } from "../tickets/board-commands.ts";
import { TICKETS_COMMANDS } from "../tickets/commands.ts";
import { TICKET_COMMENT_COMMANDS } from "../tickets/comment-commands.ts";
import { TICKET_DETAIL_COMMANDS } from "../tickets/detail-commands.ts";
import { TICKET_FORM_COMMANDS } from "../tickets/form-commands.ts";
import { TICKET_TABLE_COMMANDS } from "../tickets/table-commands.ts";
import { TICKET_ACTION_COMMANDS } from "../tickets/ticket-actions.ts";
import { DIALOGS, FORMS, WIDGET_COMMANDS } from "../widgets/commands.ts";
import { BLOCK_COMMANDS } from "../widgets/markdown/block-commands.ts";
import { READER_COMMANDS } from "../widgets/markdown/commands.ts";
import type { CommandContext, CommandSpec } from "./registry.ts";

/**
 * Writes every cell again. A terminal can clear the screen behind the app (Terminal.app's `cmd+k`),
 * and the next frame writes only what changed; a resize to another size and back redraws it all and
 * stays on the alternate screen.
 */
export function repaintAll(renderer: CliRenderer): void {
  const { width, height } = renderer;
  if (width === 0 || height === 0) return;
  renderer.resize(width, height === 1 ? height + 1 : height - 1);
  renderer.resize(width, height);
}

/** Whether a project is open; with none, as on the start page, there is no page to show. */
function hasProject(context: CommandContext): boolean {
  const app = context.app();
  return app !== undefined && app.getState().project !== null;
}

/**
 * Opens a page of the open project, which replaces the whole stack. Each page has a shifted letter,
 * which no layer binds: the board's and the Inbox's digits and the editing keys stay as they are,
 * and the header's tabs say which page is which, so the footer shows none of them. As `q`, the key
 * does nothing in a dialog or a form, and with unsaved work anywhere on the stack it asks first.
 */
function showPage(kind: PlainScreenKind): CommandSpec["run"] {
  return (context, key) => {
    const app = context.app();
    if (app === undefined || !hasProject(context)) return false;
    if (key !== undefined && inDialogOrForm(context)) return;
    if (!holdsUnsavedWork(app)) {
      app.actions.showPage(kind);
      return;
    }
    confirm(app, {
      title: "Leave the changes?",
      body: "Changes that are not saved will be lost.",
      confirmLabel: "Leave",
      cancelLabel: "Keep editing",
    }).then((yes) => {
      if (yes) app.actions.showPage(kind);
    }, app.actions.showError);
  };
}

/** The apps whose quit question is on screen, so a second `ctrl+c` quits. */
const askingToQuit = new WeakSet<AppStore>();

async function confirmQuit(app: AppStore): Promise<boolean> {
  askingToQuit.add(app);
  try {
    return await confirm(app, {
      title: "Quit hacopa?",
      body: "Changes that are not saved will be lost.",
      confirmLabel: "Quit",
      cancelLabel: "Keep editing",
    });
  } finally {
    askingToQuit.delete(app);
  }
}

function inDialogOrForm(context: CommandContext): boolean {
  return (
    context.app()?.getState().screens.at(-1)?.kind === "dialog" ||
    DIALOGS.nearest(context.renderer) !== undefined ||
    FORMS.nearest(context.renderer) !== undefined
  );
}

function isInterrupt(key: KeyEvent | undefined): boolean {
  return key?.ctrl === true && key.name === "c";
}

/**
 * Quits, asking first while a form or an editor holds unsaved work. In a dialog or a form only
 * `ctrl+c` of the keys quits, so a `q` meant for the dialog never ends the app; `ctrl+c` in the quit
 * question quits at once.
 */
function quit(context: CommandContext, key: KeyEvent | undefined): void {
  const app = context.app();
  if (app === undefined) {
    context.quit();
    return;
  }
  const interrupt = isInterrupt(key);
  if (askingToQuit.has(app)) {
    if (interrupt) context.quit();
    return;
  }
  // The palette runs a command with no key: choosing Quit there is meant.
  if (inDialogOrForm(context) && key !== undefined && !interrupt) return;
  if (!holdsUnsavedWork(app)) {
    context.quit();
    return;
  }
  confirmQuit(app).then((yes) => {
    if (yes) context.quit();
  }, app.actions.showError);
}

/** Every command of the app; a later one adds its entry here. */
export const APP_COMMANDS: readonly CommandSpec[] = [
  {
    id: "app.quit",
    title: "Quit",
    layer: "global",
    keys: ["q", "ctrl+c"],
    // In a dialog or a form only ctrl+c quits, and only after asking when there are changes.
    footer: { order: 3, essential: true, when: (context) => !inDialogOrForm(context) },
    run: quit,
  },
  {
    id: "app.refresh",
    title: "Refresh",
    layer: "global",
    keys: ["mod+r"],
    footer: { order: 4 },
    run(context) {
      repaintAll(context.renderer);
      void context.app()?.actions.refresh();
    },
  },
  {
    id: PALETTE_OPEN,
    title: "Commands",
    layer: "global",
    keys: ["mod+k"],
    footer: { order: 2 },
    run: openPalette,
  },
  {
    id: "help.open",
    title: "Help",
    layer: "global",
    keys: ["?"],
    footer: { order: 1, essential: true },
    run: toggleHelp,
  },
  {
    id: "help.syntax",
    title: "Syntax reference",
    layer: "global",
    keys: [],
    run(context) {
      const app = context.app();
      if (app === undefined) return false;
      if (app.getState().screens.at(-1)?.kind === "syntax") return true;
      app.actions.pushScreen("syntax");
    },
  },
  {
    id: "screen.back",
    title: "Back",
    layer: "stack",
    keys: ["escape"],
    run(context) {
      const app = context.app();
      if (app !== undefined && app.getState().screens.length > 1) app.actions.popScreen();
    },
  },
  {
    id: "page.tickets",
    title: "Tickets",
    layer: "global",
    keys: ["shift+t"],
    footer: "hide",
    available: hasProject,
    run: showPage("tickets"),
  },
  {
    id: "page.milestones",
    title: "Milestones",
    layer: "global",
    keys: ["shift+m"],
    footer: "hide",
    available: hasProject,
    run: showPage("milestones"),
  },
  {
    id: "page.plans",
    title: "Plans",
    layer: "global",
    keys: ["shift+p"],
    footer: "hide",
    available: hasProject,
    run: showPage("plans"),
  },
  {
    id: "page.docs",
    title: "Docs",
    layer: "global",
    keys: ["shift+d"],
    footer: "hide",
    available: hasProject,
    run: showPage("docs"),
  },
  {
    id: "page.inbox",
    title: "Inbox",
    layer: "global",
    keys: ["shift+i"],
    footer: "hide",
    available: hasProject,
    run: showPage("inbox"),
  },
  // With a selection on the screen, ctrl+c copies it instead of quitting.
  {
    id: "selection.copy",
    title: "Copy",
    layer: "page:selection",
    keys: ["mod+c"],
    footer: "hide",
    run: copySelection,
  },
  ...(
    [
      ["field.copy", "Copy", "mod+c", copySelection],
      ["field.cut", "Cut", "mod+x", cutSelection],
      ["field.paste", "Paste", "mod+v", pasteIntoField],
    ] as const
  ).map(
    ([id, title, key, run]): CommandSpec => ({
      id,
      title,
      layer: "field:text",
      keys: [key],
      footer: { place: "edit" },
      run,
    }),
  ),
  ...WIDGET_COMMANDS,
  ...READER_COMMANDS,
  ...BLOCK_COMMANDS,
  ...START_COMMANDS,
  ...SETTINGS_COMMANDS,
  ...STATUS_COMMANDS,
  ...TICKETS_COMMANDS,
  ...BOARD_COMMANDS,
  ...TICKET_DETAIL_COMMANDS,
  ...TICKET_COMMENT_COMMANDS,
  ...TICKET_TABLE_COMMANDS,
  ...BACKLOG_COMMANDS,
  ...TICKET_ACTION_COMMANDS,
  ...TICKET_FORM_COMMANDS,
  ...DOCS_COMMANDS,
  ...DOC_EDITOR_COMMANDS,
  ...PAGE_THREAD_COMMANDS,
  ...INBOX_COMMANDS,
  ...MILESTONE_COMMANDS,
  ...PLAN_COMMANDS,
  ...PLAN_VIEW_COMMANDS,
  ...DIAGRAM_COMMANDS,
];
