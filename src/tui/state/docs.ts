import {
  buildDocTree,
  type DocSelection,
  type DocTreeRow,
  parentPath,
  sameSelection,
  selectionOf,
} from "../../core/doc-tree.ts";
import type { FolderRecord } from "../../core/folder.ts";
import type { PageSummary } from "../../core/page.ts";

// Pure selectors over the open project's folders and pages, which the state holds without bodies.

/** The Docs page's selection and closed folders; they last while the project stays open. */
export interface DocsPageState {
  /** Always a row the tree shows, or null when it shows none. */
  readonly selected: DocSelection | null;
  /** The ids of the closed folders; every other folder is open. */
  readonly closed: ReadonlySet<number>;
}

export const DOCS_PAGE_START: DocsPageState = { selected: null, closed: new Set() };

/** The folders and pages, as the state holds them. */
export interface DocsData {
  readonly folders: readonly FolderRecord[];
  readonly pages: readonly PageSummary[];
}

const NONE: ReadonlySet<number> = new Set();

// The state replaces the arrays and the set on every change, so a result kept by them stays right.
const trees = new WeakMap<
  readonly PageSummary[],
  WeakMap<readonly FolderRecord[], WeakMap<ReadonlySet<number>, DocTreeRow[]>>
>();

/** The tree's rows with `closed` closed; every row when none is given. */
export function docRows(data: DocsData, closed: ReadonlySet<number> = NONE): readonly DocTreeRow[] {
  let byFolders = trees.get(data.pages);
  if (byFolders === undefined) {
    byFolders = new WeakMap();
    trees.set(data.pages, byFolders);
  }
  let byClosed = byFolders.get(data.folders);
  if (byClosed === undefined) {
    byClosed = new WeakMap();
    byFolders.set(data.folders, byClosed);
  }
  let rows = byClosed.get(closed);
  if (rows === undefined) {
    rows = buildDocTree(data.folders, data.pages, closed);
    byClosed.set(closed, rows);
  }
  return rows;
}

/** The tree's rows with `closed` closed and open-thread counts attached. */
export function docRowsWithCounts(
  data: DocsData,
  openThreadCounts: Readonly<Record<number, number>>,
  closed: ReadonlySet<number> = NONE,
): readonly DocTreeRow[] {
  return buildDocTree(data.folders, data.pages, closed, openThreadCounts);
}

export function rowKey(selection: DocSelection): string {
  return `${selection.kind === "folder" ? "f" : "p"}${selection.id}`;
}

export function folderOf(data: DocsData, id: number): FolderRecord | undefined {
  return data.folders.find((folder) => folder.id === id);
}

export function pageOf(data: DocsData, id: number): PageSummary | undefined {
  return data.pages.find((page) => page.id === id);
}

/** Whether the data still holds the selected folder or page. */
export function holds(data: DocsData, selection: DocSelection): boolean {
  return selection.kind === "folder"
    ? folderOf(data, selection.id) !== undefined
    : pageOf(data, selection.id) !== undefined;
}

/** The folder a new page or folder goes to: the selected folder, the selected page's, else none. */
export function folderAt(data: DocsData, selection: DocSelection | null): FolderRecord | null {
  if (selection === null) return null;
  if (selection.kind === "folder") return folderOf(data, selection.id) ?? null;
  const path = pageOf(data, selection.id)?.folder ?? null;
  return path === null ? null : (data.folders.find((folder) => folder.path === path) ?? null);
}

/** The folders that hold the row, the top level first. */
export function ancestorsOf(data: DocsData, selection: DocSelection): FolderRecord[] {
  let path =
    selection.kind === "folder"
      ? parentPath(folderOf(data, selection.id)?.path ?? "")
      : (pageOf(data, selection.id)?.folder ?? "");
  const byPath = new Map(data.folders.map((folder) => [folder.path, folder]));
  const found: FolderRecord[] = [];
  while (path !== "") {
    const folder = byPath.get(path);
    if (folder !== undefined) found.unshift(folder);
    path = parentPath(path);
  }
  return found;
}

/** The closed set with the folders that hold the row opened, so the tree shows it. */
export function revealing(
  data: DocsData,
  closed: ReadonlySet<number>,
  selection: DocSelection,
): ReadonlySet<number> {
  const hiding = ancestorsOf(data, selection).filter((folder) => closed.has(folder.id));
  if (hiding.length === 0) return closed;
  const next = new Set(closed);
  for (const folder of hiding) next.delete(folder.id);
  return next;
}

/**
 * The row the tree shows for a selection the data holds: the selection itself, or the outermost
 * closed folder that hides it.
 */
export function shownRow(
  data: DocsData,
  closed: ReadonlySet<number>,
  selection: DocSelection,
): DocSelection {
  const hiding = ancestorsOf(data, selection).find((folder) => closed.has(folder.id));
  return hiding === undefined ? selection : { kind: "folder", id: hiding.id };
}

/** Where the tree starts: the first page in tree order, else the first row, else none. */
export function startSelection(data: DocsData, closed: ReadonlySet<number>): DocSelection | null {
  const all = docRows(data);
  const first = selectionOf(all.find((row) => row.kind === "page") ?? all[0]);
  return first === null ? null : shownRow(data, closed, first);
}

/** The closed folders the data still holds. */
export function heldClosed(data: DocsData, closed: ReadonlySet<number>): ReadonlySet<number> {
  if (closed.size === 0) return closed;
  const ids = new Set(data.folders.map((folder) => folder.id));
  const kept = [...closed].filter((id) => ids.has(id));
  return kept.length === closed.size ? closed : new Set(kept);
}

/**
 * The Docs page once the folders and pages change from `before` to `after`: the closed folders the
 * data still holds stay closed. The selection stays on its row while the data holds it, shown on
 * the folder that hides it when one does. A row that is gone hands the selection to the next row the
 * tree showed that is still there, else the previous one, else to where the tree starts.
 */
export function docsPageAfter(
  before: DocsData,
  after: DocsData,
  page: DocsPageState,
): DocsPageState {
  const closed = heldClosed(after, page.closed);
  const { selected } = page;
  let next: DocSelection | null;
  if (selected === null) next = startSelection(after, closed);
  else if (holds(after, selected)) next = shownRow(after, closed, selected);
  else next = handedOn(before, after, page) ?? startSelection(after, closed);
  if (closed === page.closed && sameSelection(next, selected)) return page;
  return { selected: sameSelection(next, selected) ? selected : next, closed };
}

function handedOn(before: DocsData, after: DocsData, page: DocsPageState): DocSelection | null {
  const { selected, closed } = page;
  if (selected === null) return null;
  let rows = docRows(before, closed);
  let at = rows.findIndex((row) => sameSelection(selectionOf(row), selected));
  if (at < 0) {
    rows = docRows(before);
    at = rows.findIndex((row) => sameSelection(selectionOf(row), selected));
  }
  if (at < 0) return null;
  const kept = heldClosed(after, closed);
  const still = (index: number) => {
    const row = selectionOf(rows[index]);
    return row !== null && holds(after, row) ? shownRow(after, kept, row) : null;
  };
  for (let index = at + 1; index < rows.length; index++) {
    const found = still(index);
    if (found !== null) return found;
  }
  for (let index = at - 1; index >= 0; index--) {
    const found = still(index);
    if (found !== null) return found;
  }
  return null;
}
