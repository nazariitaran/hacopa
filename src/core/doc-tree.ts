import { type FolderRecord, PATH_SEPARATOR } from "./folder.ts";
import { compareNames } from "./names.ts";
import type { PageSummary } from "./page.ts";

/** The path of the folder that holds `path`, or `""` at the top level. */
export function parentPath(path: string): string {
  const index = path.lastIndexOf(PATH_SEPARATOR);
  return index === -1 ? "" : path.slice(0, index);
}

/** The last name of a folder path. */
export function leafName(path: string): string {
  return path.slice(path.lastIndexOf(PATH_SEPARATOR) + 1);
}

export interface DocFolderRow {
  readonly kind: "folder";
  readonly folder: FolderRecord;
  /** 0 at the top level. */
  readonly depth: number;
  readonly open: boolean;
  /** The folders below it, at any depth. */
  readonly folderCount: number;
  /** The pages in it and in the folders below it. */
  readonly pageCount: number;
  /** Open page comment threads across all pages in it and in folders below it. */
  readonly openThreadCount: number;
}

export interface DocPageRow {
  readonly kind: "page";
  readonly page: PageSummary;
  readonly depth: number;
  /** Open page comment threads on this page. */
  readonly openThreadCount: number;
}

export type DocTreeRow = DocFolderRow | DocPageRow;

/** What the docs tree has selected: a page or a folder, by id. */
export interface DocSelection {
  readonly kind: "folder" | "page";
  readonly id: number;
}

/** The closest folder of `path` or above it that `byPath` holds, or `""` for none. */
function placeOf(path: string, byPath: ReadonlyMap<string, FolderRecord>): string {
  let at = path;
  while (at !== "" && !byPath.has(at)) at = parentPath(at);
  return at;
}

/**
 * The rows of the docs tree. At each level the folders come first, then the pages, each sorted by
 * name ignoring case. A closed folder hides everything below it; an empty folder is listed. A page
 * or a folder whose folder the list lacks goes in the closest folder above it that the list holds,
 * so the tree never loses one.
 */
export function buildDocTree(
  folders: readonly FolderRecord[],
  pages: readonly PageSummary[],
  closed: ReadonlySet<number> = new Set(),
  openThreadCounts: Readonly<Record<number, number>> = {},
): DocTreeRow[] {
  const byPath = new Map(folders.map((folder) => [folder.path, folder]));
  const childFolders = new Map<string, FolderRecord[]>();
  for (const folder of folders) {
    const parent = placeOf(parentPath(folder.path), byPath);
    const siblings = childFolders.get(parent);
    if (siblings === undefined) childFolders.set(parent, [folder]);
    else siblings.push(folder);
  }
  const childPages = new Map<string, PageSummary[]>();
  for (const page of pages) {
    const place = placeOf(page.folder ?? "", byPath);
    const siblings = childPages.get(place);
    if (siblings === undefined) childPages.set(place, [page]);
    else siblings.push(page);
  }
  for (const siblings of childFolders.values()) {
    siblings.sort((a, b) => compareNames(a.name, b.name) || a.id - b.id);
  }
  for (const siblings of childPages.values()) {
    siblings.sort((a, b) => compareNames(a.name, b.name) || a.id - b.id);
  }

  const counts = new Map<string, { folders: number; pages: number; threads: number }>();
  const count = (path: string): { folders: number; pages: number; threads: number } => {
    const known = counts.get(path);
    if (known !== undefined) return known;
    const directPages = childPages.get(path) ?? [];
    let threads = 0;
    for (const page of directPages) threads += openThreadCounts[page.id] ?? 0;
    const total = { folders: 0, pages: directPages.length, threads };
    for (const child of childFolders.get(path) ?? []) {
      const below = count(child.path);
      total.folders += 1 + below.folders;
      total.pages += below.pages;
      total.threads += below.threads;
    }
    counts.set(path, total);
    return total;
  };

  const rows: DocTreeRow[] = [];
  const visit = (path: string, depth: number): void => {
    for (const folder of childFolders.get(path) ?? []) {
      const open = !closed.has(folder.id);
      const below = count(folder.path);
      rows.push({
        kind: "folder",
        folder,
        depth,
        open,
        folderCount: below.folders,
        pageCount: below.pages,
        openThreadCount: below.threads,
      });
      if (open) visit(folder.path, depth + 1);
    }
    for (const page of childPages.get(path) ?? []) {
      rows.push({
        kind: "page",
        page,
        depth,
        openThreadCount: openThreadCounts[page.id] ?? 0,
      });
    }
  };
  visit("", 0);
  return rows;
}

export function selectionOf(row: DocTreeRow | undefined): DocSelection | null {
  if (row === undefined) return null;
  return row.kind === "folder"
    ? { kind: "folder", id: row.folder.id }
    : { kind: "page", id: row.page.id };
}

export function sameSelection(a: DocSelection | null, b: DocSelection | null): boolean {
  return a === b || (a !== null && b !== null && a.kind === b.kind && a.id === b.id);
}

/** The row's index, or -1 when no row is the selection. */
export function rowIndex(rows: readonly DocTreeRow[], selection: DocSelection | null): number {
  if (selection === null) return -1;
  return rows.findIndex((row) => sameSelection(selectionOf(row), selection));
}

/** True when `path` is the folder `folder` itself or anything inside it. */
export function isWithin(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}${PATH_SEPARATOR}`);
}
