import type { CommandSpec, LayerId } from "../commands/registry.ts";
import type { AppStore } from "../state/app-state.ts";
import { pageOf } from "../state/docs.ts";
import { DOCS_LAYER, selectedRow } from "./commands.ts";

/** The layer of the page editor's page; it binds no key, so every letter types into its text. */
export const DOC_EDITOR_LAYER = "page:doc-editor" satisfies LayerId;

/** The layer of a page's view on a page of its own. */
const DOC_LAYER = "page:doc" satisfies LayerId;

/** The page, unless the project lacks it or it is archived, which leaves it read-only. */
function editable(app: AppStore, id: number): number | undefined {
  const project = app.getState().project;
  const page = project === null ? undefined : pageOf(project, id);
  return page === undefined || page.archived ? undefined : id;
}

/** The page the tree has selected. */
function selectedPage(app: AppStore): number | undefined {
  const row = selectedRow(app);
  return row?.kind === "page" ? editable(app, row.id) : undefined;
}

/** The page the view on top shows, while the project holds it. */
function viewedPage(app: AppStore): number | undefined {
  const top = app.getState().screens.at(-1);
  if (top?.kind !== "doc" || top.pageId === undefined) return undefined;
  return editable(app, top.pageId);
}

function editCommand(
  id: string,
  layer: LayerId,
  pageOn: (app: AppStore) => number | undefined,
): CommandSpec {
  return {
    id,
    title: "Edit page",
    layer,
    keys: ["e"],
    footer: { title: "Edit", order: 0 },
    available(context) {
      const app = context.app();
      return app !== undefined && pageOn(app) !== undefined;
    },
    run(context) {
      const app = context.app();
      const page = app === undefined ? undefined : pageOn(app);
      if (app === undefined || page === undefined) return false;
      app.actions.pushDocEditor(page);
    },
  };
}

/** The commands that open the editor: on the tree's selected page, and on a page's own view. */
export const DOC_EDITOR_COMMANDS: readonly CommandSpec[] = [
  editCommand("docs.edit", DOCS_LAYER, selectedPage),
  editCommand("doc.edit", DOC_LAYER, viewedPage),
];
