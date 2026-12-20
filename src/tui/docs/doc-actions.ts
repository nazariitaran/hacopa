import { isWithin, parentPath } from "../../core/doc-path.ts";
import type { DocSelection } from "../../core/doc-tree.ts";
import type { FolderRecord } from "../../core/entities/folder.ts";
import { askForm, choose, confirm } from "../shell/dialogs.tsx";
import type { AppStore } from "../state/app-state.ts";
import { docRows, docsView, folderAt, folderOf, holderOf, pageOf } from "../state/docs.ts";
import { cut, oneLine } from "../widgets/cut.ts";
import { DIALOG_WIDTH } from "../widgets/dialog.tsx";
import type { FormField } from "../widgets/form.tsx";

/** The cells of a dialog's body line: the dialog less its border and padding. */
const BODY_WIDTH = DIALOG_WIDTH - 4;

const NAME_FIELD: FormField = { kind: "text", key: "name", label: "Name" };

/** The value `choose()` gives the top level. */
const TOP_LEVEL = "";

/** A refusal of the name, shown under its field. */
function nameRefused(message: string | undefined): Record<string, string> | undefined {
  return message === undefined ? undefined : { name: message };
}

function placeLine(folder: FolderRecord | null): string {
  return folder === null ? "At the top level" : cut(`In ${oneLine(folder.path)}`, BODY_WIDTH);
}

/** `1 page`, `2 pages`. */
export function count(n: number, one: string): string {
  return `${n} ${n === 1 ? one : `${one}s`}`;
}

/** `What "Name"?`, the name cut so the line fits the dialog. */
function question(what: string, name: string): string {
  const room = BODY_WIDTH - Bun.stringWidth(`${what} ""?`);
  return `${what} "${cut(oneLine(name), room)}"?`;
}

/**
 * Asks for a name and creates a page in the selected folder, or beside the selected page, then
 * opens the new page in the editor over the screen it was asked from, if that screen is still on
 * top of the same project.
 */
export async function newPage(app: AppStore): Promise<void> {
  const { project, docsPage, screens } = app.getState();
  if (project === null) return;
  const from = screens.at(-1)?.id;
  const folder = folderAt(project, docsPage.selected);
  let created: number | undefined;
  const submitted = await askForm(app, {
    title: "New page",
    body: placeLine(folder),
    fields: [NAME_FIELD],
    values: { name: "" },
    submitLabel: "Create",
    submit: async (values) => {
      const result = await app.actions.createPage(String(values.name), folder?.id ?? null);
      if ("refused" in result) return nameRefused(result.refused);
      created = result.created.id;
      return undefined;
    },
  });
  if (submitted === undefined || created === undefined) return;
  const now = app.getState();
  const still =
    now.project?.handle === project.handle &&
    now.screens.at(-1)?.id === from &&
    pageOf(now.project, created) !== undefined;
  if (still) app.actions.pushDocEditor(created);
}

/** Asks for a name and creates a folder in the selected folder, or beside the selected page. */
export async function newFolder(app: AppStore): Promise<void> {
  const { project, docsPage } = app.getState();
  if (project === null) return;
  const folder = folderAt(project, docsPage.selected);
  await askForm(app, {
    title: "New folder",
    body: placeLine(folder),
    fields: [NAME_FIELD],
    values: { name: "" },
    submitLabel: "Create",
    submit: async (values) =>
      nameRefused(await app.actions.createFolder(String(values.name), folder?.id ?? null)),
  });
}

export async function rename(app: AppStore, row: DocSelection): Promise<void> {
  const project = app.getState().project;
  if (project === null) return;
  const name =
    row.kind === "page" ? pageOf(project, row.id)?.name : folderOf(project, row.id)?.name;
  if (name === undefined) return;
  await askForm(app, {
    title: row.kind === "page" ? "Rename page" : "Rename folder",
    fields: [NAME_FIELD],
    values: { name },
    submitLabel: "Rename",
    submit: async (values) => {
      const next = String(values.name);
      if (next === name) return undefined;
      const refused =
        row.kind === "page"
          ? await app.actions.renamePage(row.id, next)
          : await app.actions.renameFolder(row.id, next);
      return nameRefused(refused);
    },
  });
}

/**
 * Asks for the folder to move the row to: the top level first, then every live folder in tree
 * order, the one that holds it marked. A folder cannot move into itself or below it, so its own
 * subtree is left out.
 */
export async function moveToFolder(app: AppStore, row: DocSelection): Promise<void> {
  const project = app.getState().project;
  if (project === null) return;
  const moving = row.kind === "folder" ? folderOf(project, row.id) : undefined;
  const page = row.kind === "page" ? pageOf(project, row.id) : undefined;
  if (moving === undefined && page === undefined) return;
  const name = moving?.name ?? page?.name ?? "";
  const currentPath = moving === undefined ? (page?.folder ?? "") : parentPath(moving.path);
  const current =
    project.folders.find((folder) => folder.path === currentPath)?.id.toString() ?? TOP_LEVEL;
  const mark = (value: string, label: string) => (value === current ? `${label} (current)` : label);
  const folders = project.folders.filter(
    (folder) => !folder.archived && (moving === undefined || !isWithin(folder.path, moving.path)),
  );
  const chosen = await choose(app, {
    title: row.kind === "page" ? "Move page" : "Move folder",
    body: cut(`Move "${oneLine(name)}" to:`, BODY_WIDTH),
    options: [
      { value: TOP_LEVEL, label: mark(TOP_LEVEL, "Top level") },
      ...folders.map((folder) => ({
        value: folder.id.toString(),
        label: mark(folder.id.toString(), folder.path),
      })),
    ],
    initial: current,
    confirmLabel: "Move",
  });
  if (chosen === undefined || chosen === current) return;
  const target = chosen === TOP_LEVEL ? null : Number(chosen);
  if (row.kind === "page") await app.actions.movePage(row.id, target);
  else await app.actions.moveFolder(row.id, target);
}

/** What the delete dialog says; a folder's says how many folders and pages go with it. */
export function deleteQuestion(app: AppStore, row: DocSelection): string | undefined {
  const project = app.getState().project;
  if (project === null) return undefined;
  if (row.kind === "page") {
    const page = pageOf(project, row.id);
    return page === undefined ? undefined : question("Delete page", page.name);
  }
  const found = docRows(project).find(
    (each) => each.kind === "folder" && each.folder.id === row.id,
  );
  if (found?.kind !== "folder") return undefined;
  const asked = question("Delete folder", found.folder.name);
  if (found.folderCount === 0 && found.pageCount === 0) return `${asked}\n\nIt is empty.`;
  const inside = `${count(found.folderCount, "folder")} and ${count(found.pageCount, "page")}`;
  return `${asked}\n\nThe ${inside} in it are deleted with it.`;
}

/** Asks to delete the row, and deletes it on yes. */
export async function deleteWithConfirm(app: AppStore, row: DocSelection): Promise<void> {
  const body = deleteQuestion(app, row);
  if (body === undefined) return;
  const sure = await confirm(app, {
    title: row.kind === "page" ? "Delete page" : "Delete folder",
    body,
    confirmLabel: "Delete",
  });
  if (!sure) return;
  if (row.kind === "page") await app.actions.deletePage(row.id);
  else await app.actions.deleteFolder(row.id);
}

/**
 * What the archive or unarchive dialog says: an archived page is read-only, a page unarchived out
 * of an archived folder moves to the top level, and a folder's dialog counts the folders and pages
 * that change along with it.
 */
export function archiveQuestion(
  app: AppStore,
  row: DocSelection,
  archived: boolean,
): string | undefined {
  const project = app.getState().project;
  if (project === null) return undefined;
  const verb = archived ? "Archive" : "Unarchive";
  const readOnly = archived ? "\n\nIt can then be read and deleted, and nothing else." : "";
  if (row.kind === "page") {
    const page = pageOf(project, row.id);
    if (page === undefined) return undefined;
    const asked = question(`${verb} page`, page.name);
    const holder = holderOf(project, row);
    if (!archived && holder?.archived === true) {
      return `${asked}\n\nIt moves to the top level, as its folder "${holder.path}" stays archived.`;
    }
    return `${asked}${readOnly}`;
  }
  // Only the rows that change are counted: an archived row in a live folder stays as it is.
  const found = docRows(docsView(project, archived ? "live" : "archived")).find(
    (each) => each.kind === "folder" && each.folder.id === row.id,
  );
  if (found?.kind !== "folder") return undefined;
  const asked = question(`${verb} folder`, found.folder.name);
  if (found.folderCount === 0 && found.pageCount === 0) return `${asked}${readOnly}`;
  const inside = `${count(found.folderCount, "folder")} and ${count(found.pageCount, "page")}`;
  const along = `The ${inside} in it are ${archived ? "archived" : "unarchived"} with it.`;
  return `${asked}\n\n${along}${readOnly}`;
}

/** Asks to archive the row or bring it back, and does it on yes. */
export async function setArchived(
  app: AppStore,
  row: DocSelection,
  archived: boolean,
): Promise<void> {
  const body = archiveQuestion(app, row, archived);
  if (body === undefined) return;
  const verb = archived ? "Archive" : "Unarchive";
  const sure = await confirm(app, { title: `${verb} ${row.kind}`, body, confirmLabel: verb });
  if (sure) await app.actions.setDocArchived(row, archived);
}
