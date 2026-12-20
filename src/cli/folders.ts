import {
  checkFolderName,
  type FolderArchive,
  type FolderRecord,
  parseFolderPath,
} from "../core/entities/folder.ts";
import {
  createFolder,
  deleteFolder,
  listFolders,
  moveFolder,
  renameFolder,
  setFolderArchived,
} from "../service/folders.ts";
import { idArg } from "./refs.ts";
import type { Call, CallLine, CommandOutput } from "./registry.ts";

function counted(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * One line per folder in tree order: its path, how many pages are directly in it and, for an
 * archived folder, `archived`.
 */
export function folderListText(folders: readonly FolderRecord[]): string {
  if (folders.length === 0) return "no folders";
  const width = Math.max(...folders.map((f) => f.path.length));
  const idWidth = Math.max(...folders.map((f) => String(f.id).length));
  return folders
    .map(
      (f) =>
        `${String(f.id).padStart(idWidth)}  ${f.path.padEnd(width)}  ${counted(f.pages, "page", "pages")}${f.archived ? "  archived" : ""}`,
    )
    .join("\n");
}

/** A path or a name that breaks the rules fails before the project opens. */
export function checkFolderCreate(line: CallLine): void {
  const path = line.arg("path");
  if (parseFolderPath(path).length === 0) checkFolderName(path);
}

export function checkFolderId(line: CallLine, command: string): void {
  idArg(line, command, "folder");
}

export function checkFolderRename(line: CallLine): void {
  idArg(line, "page-folder rename", "folder");
  checkFolderName(line.arg("new name"));
}

function went(items: readonly string[], one: string, many: string): string {
  return items.length === 0
    ? `no ${one} went with it`
    : `${counted(items.length, one, many)} went with it: ${items.join(", ")}`;
}

export async function folderList(call: Call): Promise<CommandOutput> {
  const folders = await listFolders(call.resolvedProject(), call.boolean("include-archived"));
  return { value: folders, text: folderListText(folders) };
}

export async function folderCreate(call: Call): Promise<CommandOutput> {
  const folder = await createFolder(call.resolvedProject(), call.arg("path"));
  return { value: folder, text: `created folder ${folder.id}: ${folder.path}` };
}

export async function folderRename(call: Call): Promise<CommandOutput> {
  const folder = await renameFolder(
    call.resolvedProject(),
    idArg(call, "page-folder rename", "folder"),
    call.arg("new name"),
  );
  return { value: folder, text: `renamed the folder to ${folder.path}` };
}

export async function folderMove(call: Call): Promise<CommandOutput> {
  const folder = await moveFolder(
    call.resolvedProject(),
    idArg(call, "page-folder move", "folder"),
    call.string("folder") ?? "",
  );
  return { value: folder, text: `moved the folder: its path is ${folder.path}` };
}

function archiveText(verb: string, archive: FolderArchive): string {
  return [
    `${verb} folder ${archive.folder.path}`,
    went(archive.folders, "folder", "folders"),
    went(archive.pages, "page", "pages"),
  ].join("\n");
}

export async function folderArchive(call: Call): Promise<CommandOutput> {
  const archive = await setFolderArchived(
    call.resolvedProject(),
    idArg(call, "page-folder archive", "folder"),
    true,
  );
  return { value: archive, text: archiveText("archived", archive) };
}

export async function folderUnarchive(call: Call): Promise<CommandOutput> {
  const archive = await setFolderArchived(
    call.resolvedProject(),
    idArg(call, "page-folder unarchive", "folder"),
    false,
  );
  return { value: archive, text: archiveText("unarchived", archive) };
}

export async function folderDelete(call: Call): Promise<CommandOutput> {
  const deletion = await deleteFolder(
    call.resolvedProject(),
    idArg(call, "page-folder delete", "folder"),
  );
  const text = [
    `deleted folder ${deletion.deleted.path}`,
    went(deletion.folders, "folder", "folders"),
    went(deletion.pages, "page", "pages"),
  ].join("\n");
  return { value: deletion, text };
}
