import type { DocSelection } from "../../core/doc-tree.ts";
import {
  type FilterControl,
  filterCommandNames,
  filterCommands,
} from "../commands/filter-commands.ts";
import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";
import type { AppStore } from "../state/app-state.ts";
import { docRows, holds, isFiltering } from "../state/docs.ts";
import type { Step } from "../widgets/commands.ts";
import { type Controls, createControls } from "../widgets/controls.ts";
import { deleteWithConfirm, moveToFolder, newFolder, newPage, rename } from "./doc-actions.ts";

export const DOCS_LAYER = "page:docs" satisfies LayerId;
/** Active while focus is in the Docs page's tree, below the tree's own row keys. */
export const DOCS_TREE_LAYER = "field:docs-tree" satisfies LayerId;
/** Active while focus is in the Docs page's filter field, over the field's own keys. */
export const DOCS_FILTER_LAYER = "field:docs-filter" satisfies LayerId;

export const DOCS_FILTERS: Controls<FilterControl> = createControls();

/** What the Docs page's own commands do, tied to its box. */
export interface DocsPageControl {
  /** Below 72 columns the tree fills the page and a page opens on a screen of its own. */
  narrow(): boolean;
  /** Whether the page beside the tree has focus. */
  pageFocused(): boolean;
  /**
   * Moves focus between the tree and the page beside it; focus that `tab` (1) or `shift+tab` (-1)
   * brings to the page lands on its first or last stop on screen.
   */
  switchPart(step?: Step): void;
}

function canSide(context: CommandContext, to: "page" | "tree"): boolean {
  const page = docsPageOf(context);
  return page !== undefined && !page.narrow() && page.pageFocused() !== (to === "page");
}

/** `right` from the tree to the page, `left` back; only a key the focused part had no use for. */
function side(id: string, title: string, key: string, to: "page" | "tree"): CommandSpec {
  return {
    id,
    title,
    layer: DOCS_LAYER,
    keys: [key],
    footer: "hide",
    available: (context) => canSide(context, to),
    run(context) {
      if (!canSide(context, to)) return false;
      docsPageOf(context)?.switchPart();
    },
  };
}

export const DOCS_PAGES: Controls<DocsPageControl> = createControls();

function docsPageOf(context: CommandContext): DocsPageControl | undefined {
  return DOCS_PAGES.nearest(context.renderer);
}

/** The tree's selected row, while the project holds it. */
export function selectedRow(app: AppStore): DocSelection | undefined {
  const { project, docsPage } = app.getState();
  const selected = docsPage.selected;
  return project === null || selected === null || !holds(project, selected) ? undefined : selected;
}

function withProject(context: CommandContext): AppStore | undefined {
  const app = context.app();
  return app === undefined || app.getState().project === null ? undefined : app;
}

/** A command on the selected row, which it hands to `act`. */
function onRow(
  act: (app: AppStore, row: DocSelection) => Promise<void>,
): Pick<CommandSpec, "available" | "run"> {
  const found = (context: CommandContext) => {
    const app = context.app();
    const row = app === undefined ? undefined : selectedRow(app);
    return app === undefined || row === undefined ? undefined : { app, row };
  };
  return {
    available: (context) => found(context) !== undefined,
    run(context) {
      const target = found(context);
      if (target === undefined) return false;
      void act(target.app, target.row);
    },
  };
}

/** A folder with nothing in it has nothing to open or close. */
function folderHolds(app: AppStore, id: number): boolean {
  const project = app.getState().project;
  if (project === null) return false;
  const row = docRows(project).find((each) => each.kind === "folder" && each.folder.id === id);
  return row?.kind === "folder" && row.folderCount + row.pageCount > 0;
}

/**
 * What `enter` does on the selected row: a page opens on a screen of its own on a narrow page and
 * takes focus beside the tree on a wide one; a folder opens or closes.
 */
function openAction(context: CommandContext): (() => void) | undefined {
  const app = context.app();
  const row = app === undefined ? undefined : selectedRow(app);
  const page = docsPageOf(context);
  if (app === undefined || row === undefined || page === undefined) return undefined;
  if (row.kind === "folder") {
    // While a filter is on, the tree keeps every folder it shows open.
    if (!folderHolds(app, row.id) || isFiltering(app.getState().docsPage.query)) return undefined;
    const closed = app.getState().docsPage.closed.has(row.id);
    return () => app.actions.setFolderOpen(row.id, closed);
  }
  if (page.narrow()) return () => app.actions.pushDoc(row.id);
  return page.pageFocused() ? undefined : () => page.switchPart();
}

export const DOCS_COMMANDS: readonly CommandSpec[] = [
  ...filterCommands({
    // A move in the tree can land on a folder as well as a page.
    names: {
      ...filterCommandNames("docs", ["page", "pages"]),
      up: { id: "docs.filter-up", title: "Previous row" },
      down: { id: "docs.filter-down", title: "Next row" },
    },
    listLayer: DOCS_TREE_LAYER,
    filterLayer: DOCS_FILTER_LAYER,
    controls: DOCS_FILTERS,
  }),
  {
    id: "docs.new-page",
    title: "New page",
    layer: DOCS_LAYER,
    keys: ["n"],
    footer: { title: "New", order: 1 },
    available: (context) => withProject(context) !== undefined,
    run(context) {
      const app = withProject(context);
      if (app === undefined) return false;
      void newPage(app);
    },
  },
  {
    id: "docs.new-folder",
    title: "New folder",
    layer: DOCS_LAYER,
    keys: ["shift+n"],
    footer: { title: "Folder", order: 2 },
    available: (context) => withProject(context) !== undefined,
    run(context) {
      const app = withProject(context);
      if (app === undefined) return false;
      void newFolder(app);
    },
  },
  {
    id: "docs.rename",
    title: "Rename",
    layer: DOCS_LAYER,
    keys: ["r"],
    footer: { title: "Rename", order: 3 },
    ...onRow(rename),
  },
  {
    id: "docs.move",
    title: "Move to a folder",
    layer: DOCS_LAYER,
    keys: ["m"],
    footer: { title: "Move", order: 4 },
    ...onRow(moveToFolder),
  },
  {
    id: "docs.delete",
    title: "Delete",
    layer: DOCS_LAYER,
    // The delete key of a Mac keyboard sends backspace.
    keys: ["delete", "backspace"],
    footer: { title: "Delete", order: 5 },
    ...onRow(deleteWithConfirm),
  },
  {
    id: "docs.open",
    title: "Open",
    layer: DOCS_LAYER,
    keys: ["return"],
    footer: { title: "Open" },
    available: (context) => openAction(context) !== undefined,
    run(context) {
      const act = openAction(context);
      if (act === undefined) return false;
      act();
    },
  },
  {
    id: "docs.switch-part",
    title: "Switch between the tree and the page",
    layer: DOCS_LAYER,
    keys: ["tab", "shift+tab"],
    footer: { title: "Next", order: 7 },
    available: (context) => docsPageOf(context)?.narrow() === false,
    run(context, key) {
      const page = docsPageOf(context);
      if (page === undefined || page.narrow()) return false;
      page.switchPart(key?.shift === true ? -1 : 1);
    },
  },
  side("docs.right", "Page", "right", "page"),
  side("docs.left", "Tree", "left", "tree"),
  {
    id: "docs.focus-tree",
    title: "Return to tree",
    layer: DOCS_LAYER,
    keys: ["escape"],
    footer: "hide",
    available: (context) => docsPageOf(context)?.pageFocused() === true,
    run(context) {
      const page = docsPageOf(context);
      if (page === undefined || !page.pageFocused()) return false;
      page.switchPart();
    },
  },
];
