import type { Database } from "bun:sqlite";
import { PATH_SEPARATOR } from "../../core/doc-path.ts";
import {
  checkFolderName,
  type FolderAddress,
  type FolderArchive,
  type FolderDeletion,
  type FolderNode,
  type FolderRecord,
  type FolderTarget,
  FolderTree,
  folderNameTaken,
  inArchivedFolder,
  parseFolderPath,
} from "../../core/entities/folder.ts";
import { HacopaError } from "../../core/errors.ts";
import { writeTransaction } from "./database.ts";

export function readFolderTree(db: Database): FolderTree {
  return new FolderTree(
    db
      .query<{ id: number; parentId: number | null; name: string; archived: number }, []>(
        "SELECT id, parent_id AS parentId, name, archived FROM folder",
      )
      .all()
      .map((row) => ({
        id: row.id,
        parentId: row.parentId,
        name: row.name,
        archived: row.archived === 1,
      })),
  );
}

/** The pages directly in each folder; without `includeArchived`, only the live ones. */
function pageCounts(db: Database, includeArchived = true): Map<number, number> {
  const rows = db
    .query<{ folderId: number; n: number }, []>(
      `SELECT folder_id AS folderId, count(*) AS n FROM page
       WHERE folder_id IS NOT NULL${includeArchived ? "" : " AND archived = 0"} GROUP BY folder_id`,
    )
    .all();
  return new Map(rows.map((row) => [row.folderId, row.n]));
}

function recordOf(tree: FolderTree, node: FolderNode, counts: Map<number, number>): FolderRecord {
  return {
    id: node.id,
    name: node.name,
    path: tree.path(node.id),
    pages: counts.get(node.id) ?? 0,
    archived: node.archived,
  };
}

function readFolder(db: Database, id: number): FolderRecord {
  const tree = readFolderTree(db);
  const node = tree.get(id);
  if (node === undefined) throw new HacopaError("unexpected", `folder ${id} is gone`, { id });
  return recordOf(tree, node, pageCounts(db));
}

/** The path `name` would have in `parentId`. */
function pathIn(tree: FolderTree, parentId: number | null, name: string): string {
  return parentId === null ? name : `${tree.path(parentId)}${PATH_SEPARATOR}${name}`;
}

/** A sibling of `except` in `parentId` named `name`, ignoring case, is `name-taken`. */
function checkNameFree(
  tree: FolderTree,
  parentId: number | null,
  name: string,
  except?: number,
): void {
  const holder = tree.child(parentId, name);
  if (holder !== undefined && holder.id !== except) {
    throw folderNameTaken(tree.path(holder.id), holder.archived);
  }
}

function isUniqueFolderViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    error.code === "SQLITE_CONSTRAINT_UNIQUE" &&
    error.message.includes("folder_sibling_name")
  );
}

/** Runs a write that sets a folder name. The unique index backs up the check in code. */
function writeName<T>(db: Database, path: () => string, work: () => T): T {
  try {
    return writeTransaction(db, work);
  } catch (error) {
    if (isUniqueFolderViolation(error)) throw folderNameTaken(path());
    throw error;
  }
}

/** Every folder in tree order; without `includeArchived`, the live ones with their live pages. */
export function listFolders(db: Database, includeArchived = false): FolderRecord[] {
  return db.transaction(() => {
    const tree = readFolderTree(db);
    const counts = pageCounts(db, includeArchived);
    return tree
      .below(null)
      .filter((node) => includeArchived || !node.archived)
      .map((node) => recordOf(tree, node, counts));
  })();
}

export function getFolder(db: Database, folder: FolderAddress): FolderRecord {
  return db.transaction(() => {
    const tree = readFolderTree(db);
    return recordOf(tree, tree.addressed(folder), pageCounts(db));
  })();
}

/** Creates every folder of the path that does not exist yet, and returns the last one. */
export function createFolder(db: Database, path: string): FolderRecord {
  const names = parseFolderPath(path);
  if (names.length === 0) checkFolderName(path);
  return writeName(
    db,
    () => path,
    () => {
      const tree = readFolderTree(db);
      const insert = db.query<{ id: number }, [number | null, string]>(
        "INSERT INTO folder (parent_id, name) VALUES (?, ?) RETURNING id",
      );
      let parentId: number | null = null;
      let created = false;
      for (const name of names) {
        const existing: FolderNode | undefined = created ? undefined : tree.child(parentId, name);
        if (existing !== undefined) {
          parentId = existing.id;
          continue;
        }
        if (!created) tree.checkLive(parentId);
        const row = insert.get(parentId, name);
        if (row === null) throw new HacopaError("unexpected", "a new folder got no id");
        parentId = row.id;
        created = true;
      }
      if (parentId === null) throw new HacopaError("unexpected", "a folder path had no names");
      if (!created) throw folderNameTaken(tree.path(parentId), tree.get(parentId)?.archived);
      return readFolder(db, parentId);
    },
  );
}

/** A new name equal to the current one writes nothing; one that differs only in case is a rename. */
export function renameFolder(db: Database, folder: FolderAddress, newName: string): FolderRecord {
  checkFolderName(newName);
  let path = newName;
  return writeName(
    db,
    () => path,
    () => {
      const tree = readFolderTree(db);
      const node = tree.addressed(folder);
      tree.checkLive(node.id);
      path = pathIn(tree, node.parentId, newName);
      if (node.name !== newName) {
        checkNameFree(tree, node.parentId, newName, node.id);
        db.run("UPDATE folder SET name = ? WHERE id = ?", [newName, node.id]);
      }
      return readFolder(db, node.id);
    },
  );
}

/** Moves the folder with everything in it. A folder already in `target` writes nothing. */
export function moveFolder(
  db: Database,
  folder: FolderAddress,
  target: FolderTarget,
): FolderRecord {
  let path = "";
  return writeName(
    db,
    () => path,
    () => {
      const tree = readFolderTree(db);
      const node = tree.addressed(folder);
      const parentId = tree.target(target);
      tree.checkLive(node.id);
      tree.checkLive(parentId);
      tree.checkMove(node.id, parentId);
      path = pathIn(tree, parentId, node.name);
      if (node.parentId !== parentId) {
        checkNameFree(tree, parentId, node.name, node.id);
        db.run("UPDATE folder SET parent_id = ? WHERE id = ?", [parentId, node.id]);
      }
      return readFolder(db, node.id);
    },
  );
}

/**
 * Deletes the folder, and through the cascade the folders below it and every page in them. What
 * goes is read first, in the same transaction.
 */
export function deleteFolder(db: Database, folder: FolderAddress): FolderDeletion {
  return writeTransaction(db, () => {
    const tree = readFolderTree(db);
    const node = tree.addressed(folder);
    const deleted = recordOf(tree, node, pageCounts(db));
    const folders = tree.below(node.id);
    // orderPages keeps only the pages below `node`.
    const pages = db
      .query<{ folderId: number; name: string }, []>(
        "SELECT folder_id AS folderId, name FROM page WHERE folder_id IS NOT NULL",
      )
      .all();
    db.run("DELETE FROM folder WHERE id = ?", [node.id]);
    return {
      deleted,
      folders: folders.map((f) => tree.path(f.id)),
      pages: tree.orderPages(pages, node.id).map((page) => page.name),
    };
  });
}

/** The ids of the folder bound first and of every folder below it. */
const SUBTREE = `WITH RECURSIVE subtree(id) AS (
  SELECT ? UNION ALL SELECT folder.id FROM folder JOIN subtree ON folder.parent_id = subtree.id
)`;

/**
 * Archives or unarchives the folder with every folder and page below it. A folder in an archived
 * folder cannot be unarchived on its own. Etags and times stay, as a move leaves them.
 */
export function setFolderArchived(
  db: Database,
  folder: FolderAddress,
  archived: boolean,
): FolderArchive {
  return writeTransaction(db, () => {
    const tree = readFolderTree(db);
    const node = tree.addressed(folder);
    const parent = node.parentId === null ? undefined : tree.get(node.parentId);
    if (!archived && parent?.archived === true) {
      throw inArchivedFolder(`folder "${tree.path(node.id)}"`, parent.id, tree.path(parent.id));
    }
    const flag = archived ? 1 : 0;
    db.run(`${SUBTREE} UPDATE folder SET archived = ? WHERE id IN subtree`, [node.id, flag]);
    db.run(`${SUBTREE} UPDATE page SET archived = ? WHERE folder_id IN subtree`, [node.id, flag]);
    const pages = db
      .query<{ folderId: number; name: string }, [number]>(
        `${SUBTREE} SELECT folder_id AS folderId, name FROM page WHERE folder_id IN subtree`,
      )
      .all(node.id);
    const after = readFolderTree(db);
    return {
      folder: recordOf(after, after.addressed(node.id), pageCounts(db)),
      folders: after.below(node.id).map((f) => after.path(f.id)),
      pages: after.orderPages(pages, node.id).map((page) => page.name),
    };
  });
}

export function listCollapsedFolders(db: Database): number[] {
  return db
    .query<{ id: number }, []>("SELECT id FROM folder WHERE collapsed = 1 ORDER BY id")
    .all()
    .map((row) => row.id);
}

export function setFoldersCollapsed(
  db: Database,
  ids: readonly number[],
  collapsed: boolean,
): void {
  if (ids.length === 0) return;
  writeTransaction(db, () => {
    const update = db.query("UPDATE folder SET collapsed = ? WHERE id = ?");
    for (const id of ids) update.run(collapsed ? 1 : 0, id);
  });
}
