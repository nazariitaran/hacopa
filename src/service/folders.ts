import type {
  FolderAddress,
  FolderArchive,
  FolderDeletion,
  FolderFilter,
  FolderRecord,
  FolderTarget,
} from "../core/entities/folder.ts";
import { type ProjectHandle, storeOf } from "./handle.ts";

// A folder is addressed by its id or its path, each name compared ignoring case; the place a folder
// goes to is a folder's id or path, `""` being the top level. The store looks each up in the same
// transaction as the write.

/**
 * Every folder in tree order, each with the number of pages directly in it; without
 * `includeArchived`, the live folders and their live pages.
 */
export function listFolders(
  project: ProjectHandle,
  filter?: FolderFilter,
): Promise<FolderRecord[]> {
  return storeOf(project).listFolders(filter);
}

export function getFolder(project: ProjectHandle, folder: FolderAddress): Promise<FolderRecord> {
  return storeOf(project).getFolder(folder);
}

/** Creates every folder of the path that does not exist yet, and returns the last one. */
export function createFolder(project: ProjectHandle, path: string): Promise<FolderRecord> {
  return storeOf(project).createFolder(path);
}

export function renameFolder(
  project: ProjectHandle,
  folder: FolderAddress,
  newName: string,
): Promise<FolderRecord> {
  return storeOf(project).renameFolder(folder, newName);
}

/** Moves the folder with everything in it; never into itself or below itself. */
export function moveFolder(
  project: ProjectHandle,
  folder: FolderAddress,
  target: FolderTarget,
): Promise<FolderRecord> {
  return storeOf(project).moveFolder(folder, target);
}

/** Deletes the folder, the folders below it and every page in them. */
export function deleteFolder(
  project: ProjectHandle,
  folder: FolderAddress,
): Promise<FolderDeletion> {
  return storeOf(project).deleteFolder(folder);
}

/** Archives or unarchives the folder with every folder and page below it. */
export function setFolderArchived(
  project: ProjectHandle,
  folder: FolderAddress,
  archived: boolean,
): Promise<FolderArchive> {
  return storeOf(project).setFolderArchived(folder, archived);
}

/** The ids of the folders the Docs tree shows closed. */
export function listCollapsedFolders(project: ProjectHandle): Promise<number[]> {
  return storeOf(project).listCollapsedFolders();
}

/** Marks the folders closed or open in the Docs tree; an id no folder has is skipped. */
export function setFoldersCollapsed(
  project: ProjectHandle,
  ids: readonly number[],
  collapsed: boolean,
): Promise<void> {
  return storeOf(project).setFoldersCollapsed(ids, collapsed);
}
