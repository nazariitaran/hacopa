import { HacopaError } from "./errors.ts";
import { compareNames, sameName } from "./names.ts";
import { checkPageLikeName } from "./page.ts";

/** A folder as services and front ends see it. */
export interface FolderRecord {
  readonly id: number;
  readonly name: string;
  /** The folder names from the top level down, separated by `/`. */
  readonly path: string;
  /** The number of pages directly in the folder, among those the listing includes. */
  readonly pages: number;
  /** An archived folder holds only archived folders and pages, and only its deletion is allowed. */
  readonly archived: boolean;
}

/** What deleting a folder did: the paths of the folders and the names of the pages it took along. */
export interface FolderDeletion {
  readonly deleted: FolderRecord;
  readonly folders: readonly string[];
  readonly pages: readonly string[];
}

/** What archiving or unarchiving a folder wrote: the folder, and what it took along. */
export interface FolderArchive {
  readonly folder: FolderRecord;
  readonly folders: readonly string[];
  readonly pages: readonly string[];
}

/** A folder's row: its parent is null at the top level. */
export interface FolderNode {
  readonly id: number;
  readonly parentId: number | null;
  readonly name: string;
  readonly archived: boolean;
}

/** A folder's id, or its path with each name compared ignoring case. */
export type FolderAddress = number | string;

/** A folder's id or path, where `""` is the top level. */
export type FolderTarget = number | string;

export const PATH_SEPARATOR = "/";

export function checkFolderName(name: string): void {
  checkPageLikeName(name, "folder name", "folder-name");
}

/** The names of a path, top level first; `""` is the top level and has none. */
export function parseFolderPath(path: string): string[] {
  if (path === "") return [];
  const names = path.split(PATH_SEPARATOR);
  for (const name of names) checkFolderName(name);
  return names;
}

export function isFolderId(id: number): boolean {
  return Number.isSafeInteger(id) && id > 0;
}

export function folderNotFound(folder: FolderAddress): HacopaError {
  return typeof folder === "number"
    ? new HacopaError("not-found", `folder ${folder} does not exist`, { id: folder })
    : new HacopaError("not-found", `no folder has the path "${folder}"`, { path: folder });
}

/** A folder named as the place for a page or a folder, which does not exist. */
export function unknownFolder(folder: FolderTarget): HacopaError {
  return typeof folder === "number"
    ? new HacopaError("validation", `folder ${folder} does not exist`, {
        rule: "unknown-folder",
        id: folder,
      })
    : new HacopaError("validation", `no folder has the path "${folder}"`, {
        rule: "unknown-folder",
        path: folder,
      });
}

/** An archived holder is named as such: the Docs page's live tab does not show it. */
export function folderNameTaken(path: string, archived = false): HacopaError {
  return archived
    ? new HacopaError("name-taken", `an archived folder already has the path "${path}"`, {
        path,
        archived,
      })
    : new HacopaError("name-taken", `a folder already has the path "${path}"`, { path });
}

/** A write to an archived folder, or into one, other than its deletion. */
export function folderArchived(id: number, path: string): HacopaError {
  return new HacopaError("archived", `folder "${path}" is archived`, { id, path });
}

/** Unarchiving a page or a folder whose folder is archived: the folder is unarchived instead. */
export function inArchivedFolder(what: string, folderId: number, path: string): HacopaError {
  return new HacopaError(
    "archived",
    `${what} is in the archived folder "${path}"; unarchive that folder instead`,
    { folderId, path },
  );
}

export function folderCycle(): HacopaError {
  return new HacopaError("validation", "a folder cannot move into itself or a folder below it", {
    rule: "folder-cycle",
  });
}

/**
 * Every folder of a project, read at one moment. The tree lists each folder's folders first and
 * then its pages, each sorted by name ignoring case.
 */
export class FolderTree {
  readonly #nodes = new Map<number, FolderNode>();
  readonly #children = new Map<number | null, FolderNode[]>();

  constructor(nodes: readonly FolderNode[]) {
    for (const node of nodes) {
      this.#nodes.set(node.id, node);
      const siblings = this.#children.get(node.parentId);
      if (siblings === undefined) this.#children.set(node.parentId, [node]);
      else siblings.push(node);
    }
    for (const siblings of this.#children.values()) {
      siblings.sort((a, b) => compareNames(a.name, b.name) || a.id - b.id);
    }
  }

  get(id: number): FolderNode | undefined {
    return this.#nodes.get(id);
  }

  /** The folders directly in `parentId`, or at the top level for null, sorted by name. */
  children(parentId: number | null): readonly FolderNode[] {
    return this.#children.get(parentId) ?? [];
  }

  /** The folder in `parentId` whose name is `name`, ignoring case. */
  child(parentId: number | null, name: string): FolderNode | undefined {
    return this.children(parentId).find((node) => sameName(node.name, name));
  }

  /**
   * The folder at the end of `names`, from the top level down. A name no folder could have, such as
   * a blank one, matches nothing.
   */
  find(names: readonly string[]): FolderNode | undefined {
    let found: FolderNode | undefined;
    for (const name of names) {
      found = this.child(found?.id ?? null, name);
      if (found === undefined) return undefined;
    }
    return found;
  }

  /** The folder a command addresses; one that does not exist is `not-found`. */
  addressed(folder: FolderAddress): FolderNode {
    const found =
      typeof folder === "number" ? this.get(folder) : this.find(folder.split(PATH_SEPARATOR));
    if (found === undefined) throw folderNotFound(folder);
    return found;
  }

  /** The folder a page or a folder goes to, or null for the top level. */
  target(folder: FolderTarget): number | null {
    if (folder === "") return null;
    const found =
      typeof folder === "number" ? this.get(folder) : this.find(folder.split(PATH_SEPARATOR));
    if (found === undefined) throw unknownFolder(folder);
    return found.id;
  }

  /** The folder's path, with the names as stored. */
  path(id: number): string {
    const names: string[] = [];
    for (let node = this.get(id); node !== undefined; ) {
      names.push(node.name);
      if (names.length > this.#nodes.size) {
        throw new HacopaError("unexpected", `folder ${id} is below itself`, { id });
      }
      node = node.parentId === null ? undefined : this.get(node.parentId);
    }
    return names.reverse().join(PATH_SEPARATOR);
  }

  /** The folders below `root`, or every folder for null, in tree order: each before its folders. */
  below(root: number | null): FolderNode[] {
    const order: FolderNode[] = [];
    const seen = new Set<number>();
    const visit = (parentId: number | null) => {
      for (const node of this.children(parentId)) {
        if (seen.has(node.id)) continue;
        seen.add(node.id);
        order.push(node);
        visit(node.id);
      }
    };
    visit(root);
    return order;
  }

  /**
   * The pages in tree order: in each folder, the pages of its folders first, then its own, sorted
   * by name. With `root`, only the pages in that folder and below it.
   */
  orderPages<T extends { readonly folderId: number | null; readonly name: string }>(
    pages: readonly T[],
    root: number | null = null,
  ): T[] {
    const byFolder = new Map<number | null, T[]>();
    for (const page of pages) {
      const group = byFolder.get(page.folderId);
      if (group === undefined) byFolder.set(page.folderId, [page]);
      else group.push(page);
    }
    const order: T[] = [];
    const seen = new Set<number>();
    const visit = (folderId: number | null) => {
      for (const node of this.children(folderId)) {
        if (seen.has(node.id)) continue;
        seen.add(node.id);
        visit(node.id);
      }
      const own = byFolder.get(folderId) ?? [];
      order.push(...own.sort((a, b) => compareNames(a.name, b.name)));
    };
    visit(root);
    return order;
  }

  /** Refuses a write into the folder `id` when it is archived; null, the top level, is live. */
  checkLive(id: number | null): void {
    if (id === null) return;
    const node = this.get(id);
    if (node?.archived === true) throw folderArchived(id, this.path(id));
  }

  /** Refuses to move `id` into itself or into a folder below it. */
  checkMove(id: number, target: number | null): void {
    let steps = 0;
    for (let at = target; at !== null; at = this.get(at)?.parentId ?? null) {
      if (at === id) throw folderCycle();
      if (++steps > this.#nodes.size) {
        throw new HacopaError("unexpected", `folder ${at} is below itself`, { id: at });
      }
    }
  }
}
