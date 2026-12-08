import {
  buildDocTree,
  type DocSelection,
  type DocTreeRow,
  parentPath,
  sameSelection,
  selectionOf,
} from "../../core/doc-tree.ts";
import { type FolderRecord, PATH_SEPARATOR } from "../../core/folder.ts";
import { queryTerms } from "../../core/match.ts";
import { foldName } from "../../core/names.ts";
import type { PageSummary } from "../../core/page.ts";

// Pure selectors over the open project's folders and pages, which the state holds without bodies.

/** The Docs page's views: the live folders and pages, or the archived ones. */
export const DOCS_VIEWS = ["live", "archived"] as const;
export type DocsView = (typeof DOCS_VIEWS)[number];

export function isDocsView(key: string): key is DocsView {
  return (DOCS_VIEWS as readonly string[]).includes(key);
}

/**
 * The Docs page's view, filter, selection and closed folders; they last while the project stays
 * open.
 */
export interface DocsPageState {
  readonly view: DocsView;
  /** The words every page's path must hold; empty shows every row. */
  readonly query: string;
  /** Always a row the tree shows, or null when it shows none. */
  readonly selected: DocSelection | null;
  /** The other view's selection, where the tree goes back to when that view is shown again. */
  readonly kept: DocSelection | null;
  /** The ids of the closed folders; every other folder is open. While a filter is on, none is. */
  readonly closed: ReadonlySet<number>;
}

export const DOCS_PAGE_START: DocsPageState = {
  view: "live",
  query: "",
  selected: null,
  kept: null,
  closed: new Set(),
};

/** The folders and pages, as the state holds them. */
export interface DocsData {
  readonly folders: readonly FolderRecord[];
  readonly pages: readonly PageSummary[];
}

const NONE: ReadonlySet<number> = new Set();

const views = new WeakMap<
  readonly PageSummary[],
  WeakMap<readonly FolderRecord[], Partial<Record<DocsView, DocsData>>>
>();

/**
 * The folders and pages a view of the Docs page lists: the live ones, or the archived ones with the
 * live folders that hold them, which the tree draws muted.
 */
export function docsView(data: DocsData, view: DocsView): DocsData {
  let byFolders = views.get(data.pages);
  if (byFolders === undefined) {
    byFolders = new WeakMap();
    views.set(data.pages, byFolders);
  }
  let byView = byFolders.get(data.folders);
  if (byView === undefined) {
    byView = {};
    byFolders.set(data.folders, byView);
  }
  const kept = byView[view];
  if (kept !== undefined) return kept;
  let shown: DocsData;
  if (view === "live") {
    shown = {
      folders: data.folders.filter((folder) => !folder.archived),
      pages: data.pages.filter((page) => !page.archived),
    };
  } else {
    const holders = new Set<string>();
    const hold = (path: string) => {
      for (let at = path; at !== "" && !holders.has(at); at = parentPath(at)) holders.add(at);
    };
    const pages = data.pages.filter((page) => page.archived);
    for (const page of pages) hold(page.folder ?? "");
    for (const folder of data.folders) if (folder.archived) hold(parentPath(folder.path));
    shown = {
      folders: data.folders.filter((folder) => folder.archived || holders.has(folder.path)),
      pages,
    };
  }
  byView[view] = shown;
  return shown;
}

/** The open threads the Inbox lists: those on live pages. */
export function liveOpenThreads(project: {
  readonly pages: readonly PageSummary[];
  readonly openThreadCounts: Readonly<Record<number, number>>;
}): number {
  let sum = 0;
  for (const page of project.pages) {
    if (!page.archived) sum += project.openThreadCounts[page.id] ?? 0;
  }
  return sum;
}

/** Whether the row is archived; a row the data lacks is not. */
export function isArchivedRow(data: DocsData, selection: DocSelection): boolean {
  const row =
    selection.kind === "folder" ? folderOf(data, selection.id) : pageOf(data, selection.id);
  return row?.archived === true;
}

/** The folder that holds the row, or none at the top level or for a row the data lacks. */
export function holderOf(data: DocsData, selection: DocSelection): FolderRecord | undefined {
  return ancestorsOf(data, selection).at(-1);
}

/**
 * Whether the row can be unarchived on its own: an archived page, or an archived folder whose own
 * folder is live. A page leaves an archived folder for the top level.
 */
export function canUnarchive(data: DocsData, selection: DocSelection): boolean {
  if (!isArchivedRow(data, selection)) return false;
  return selection.kind === "page" || holderOf(data, selection)?.archived !== true;
}

/** The view `step` away from `now`, wrapping. */
export function stepDocsView(now: DocsView, step: 1 | -1): DocsView {
  const at = DOCS_VIEWS.indexOf(now);
  return DOCS_VIEWS[(at + step + DOCS_VIEWS.length) % DOCS_VIEWS.length] ?? now;
}

/** The view that shows the row: the archived one for an archived row or a folder only it shows. */
export function viewShowing(
  data: DocsData,
  page: DocsPageState,
  selection: DocSelection,
): DocsView {
  if (isArchivedRow(data, selection)) return "archived";
  if (page.view === "archived" && holds(docsView(data, "archived"), selection)) return "archived";
  return "live";
}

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

/** The rows a filter shows: its pages and folders, and every folder above one. */
export interface DocMatches {
  readonly folders: ReadonlySet<number>;
  readonly pages: ReadonlySet<number>;
  /** The folders whose own path matches, not only one below them. */
  readonly matched: ReadonlySet<number>;
}

const matchesOf = new WeakMap<
  readonly PageSummary[],
  WeakMap<readonly FolderRecord[], { readonly query: string; readonly matches: DocMatches }>
>();

/** Whether the query filters the tree: it holds a word. */
export function isFiltering(query: string): boolean {
  return queryTerms(query).length > 0;
}

function pathOf(page: PageSummary): string {
  return page.folder === null ? page.name : `${page.folder}${PATH_SEPARATOR}${page.name}`;
}

/**
 * What the filter shows: each page and folder whose path holds every word of the query, ignoring
 * case, and the folders above them. A folder's path is in its pages' and folders' paths, so a
 * folder that matches shows everything in it. Null when the query has no word.
 */
export function docMatches(data: DocsData, query: string): DocMatches | null {
  const terms = queryTerms(query);
  if (terms.length === 0) return null;
  let byFolders = matchesOf.get(data.pages);
  if (byFolders === undefined) {
    byFolders = new WeakMap();
    matchesOf.set(data.pages, byFolders);
  }
  const kept = byFolders.get(data.folders);
  if (kept !== undefined && kept.query === query) return kept.matches;
  const byPath = new Map(data.folders.map((folder) => [folder.path, folder]));
  const folders = new Set<number>();
  const pages = new Set<number>();
  const matched = new Set<number>();
  const holdsAll = (path: string) => {
    const text = foldName(path);
    return terms.every((term) => text.includes(term));
  };
  const withAncestors = (path: string) => {
    for (let at = path; at !== ""; at = parentPath(at)) {
      const folder = byPath.get(at);
      if (folder !== undefined) {
        if (folders.has(folder.id)) return;
        folders.add(folder.id);
      }
    }
  };
  for (const folder of data.folders) {
    if (!holdsAll(folder.path)) continue;
    matched.add(folder.id);
    withAncestors(folder.path);
  }
  for (const page of data.pages) {
    if (!holdsAll(pathOf(page))) continue;
    pages.add(page.id);
    withAncestors(page.folder ?? "");
  }
  const matches = { folders, pages, matched };
  byFolders.set(data.folders, { query, matches });
  return matches;
}

function shows(matches: DocMatches, selection: DocSelection): boolean {
  return (selection.kind === "folder" ? matches.folders : matches.pages).has(selection.id);
}

/** Whether the tree shows the row under the page's filter; any row the data holds without one. */
export function filterShows(data: DocsData, query: string, selection: DocSelection): boolean {
  const matches = docMatches(data, query);
  return matches === null || shows(matches, selection);
}

/** The tree's rows: those the filter shows, every folder open, else those `closed` leaves. */
export function shownDocRows(
  all: DocsData,
  page: Pick<DocsPageState, "view" | "query" | "closed">,
): readonly DocTreeRow[] {
  const data = docsView(all, page.view);
  const matches = docMatches(data, page.query);
  if (matches === null) return docRows(data, page.closed);
  return filteredRows(docRows(data), matches);
}

/** `shownDocRows()` with the open-thread counts attached. */
export function shownDocRowsWithCounts(
  all: DocsData,
  page: Pick<DocsPageState, "view" | "query" | "closed">,
  openThreadCounts: Readonly<Record<number, number>>,
): readonly DocTreeRow[] {
  const data = docsView(all, page.view);
  const matches = docMatches(data, page.query);
  if (matches === null) return docRowsWithCounts(data, openThreadCounts, page.closed);
  return filteredRows(docRowsWithCounts(data, openThreadCounts), matches);
}

function filteredRows(rows: readonly DocTreeRow[], matches: DocMatches): readonly DocTreeRow[] {
  return rows.filter((row) =>
    row.kind === "folder" ? matches.folders.has(row.folder.id) : matches.pages.has(row.page.id),
  );
}

/** The first page the filter shows, else its first row, else none. */
function firstShown(data: DocsData, matches: DocMatches): DocSelection | null {
  const rows = filteredRows(docRows(data), matches);
  return selectionOf(rows.find((row) => row.kind === "page") ?? rows[0]);
}

/**
 * The Docs page under another query: a selection the filter does not match, itself, gives way to
 * the first page it shows; a folder shown only for what it holds does not keep it. With the filter
 * gone, the folders that hold the selection open, so the tree shows it.
 */
export function docsPageFiltered(all: DocsData, page: DocsPageState, query: string): DocsPageState {
  const data = docsView(all, page.view);
  const matches = docMatches(data, query);
  const { selected } = page;
  if (matches === null) {
    if (selected === null) return { ...page, query, selected: startSelection(data, page.closed) };
    return { ...page, query, selected, closed: revealing(data, page.closed, selected) };
  }
  const own = selected?.kind === "folder" ? matches.matched : matches.pages;
  if (selected !== null && own.has(selected.id)) return { ...page, query };
  return { ...page, query, selected: firstShown(data, matches) };
}

/**
 * The page once a write or a target makes `selection` its row: the view turns to the one that shows
 * it, the filter stays while it shows the row and is cleared otherwise, and the folders that hold
 * the row open.
 */
export function docsPageSelecting(
  all: DocsData,
  page: DocsPageState,
  selection: DocSelection,
): DocsPageState {
  const view = viewShowing(all, page, selection);
  const data = docsView(all, view);
  return {
    view,
    kept: view === page.view ? page.kept : page.selected,
    query: filterShows(data, page.query, selection) ? page.query : "",
    selected: selection,
    closed: revealing(data, page.closed, selection),
  };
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
 * data still holds stay closed. The selection stays on its row while the data holds it and the
 * filter shows it, shown on the folder that hides it when one does. A row that is gone, or that the
 * filter no longer shows, hands the selection to the next row the tree showed that it still shows,
 * else the previous one, else to where the tree starts.
 */
export function docsPageAfter(
  allBefore: DocsData,
  allAfter: DocsData,
  page: DocsPageState,
): DocsPageState {
  const before = docsView(allBefore, page.view);
  const after = docsView(allAfter, page.view);
  const closed = heldClosed(allAfter, page.closed);
  const { selected, query } = page;
  const matches = docMatches(after, query);
  const start = () =>
    matches === null ? startSelection(after, closed) : firstShown(after, matches);
  let next: DocSelection | null;
  if (selected === null) next = start();
  else if (holds(after, selected) && (matches === null || shows(matches, selected))) {
    next = matches === null ? shownRow(after, closed, selected) : selected;
  } else next = handedOn(before, after, page, matches) ?? start();
  if (closed === page.closed && sameSelection(next, selected)) return page;
  return { ...page, selected: sameSelection(next, selected) ? selected : next, closed };
}

/**
 * The page on another view: the tree goes back to where it was on that view, or, the first time,
 * keeps the selection while that view shows it. The selection it leaves is kept for the way back.
 */
export function docsPageOn(data: DocsData, page: DocsPageState, view: DocsView): DocsPageState {
  if (page.view === view) return page;
  const selected = page.kept ?? page.selected;
  const next = docsPageAfter(data, data, { ...page, view, selected });
  return { ...next, kept: page.selected };
}

function handedOn(
  before: DocsData,
  after: DocsData,
  page: DocsPageState,
  matches: DocMatches | null,
): DocSelection | null {
  const { selected, closed } = page;
  if (selected === null) return null;
  let rows = shownDocRows(before, page);
  let at = rows.findIndex((row) => sameSelection(selectionOf(row), selected));
  if (at < 0) {
    rows = docRows(before);
    at = rows.findIndex((row) => sameSelection(selectionOf(row), selected));
  }
  if (at < 0) return null;
  const kept = heldClosed(after, closed);
  const still = (index: number) => {
    const row = selectionOf(rows[index]);
    if (row === null || !holds(after, row)) return null;
    if (matches !== null) return shows(matches, row) ? row : null;
    return shownRow(after, kept, row);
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
