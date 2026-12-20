import {
  checkFolderName,
  type FolderArchive,
  type FolderRecord,
  parseFolderPath,
} from "../../core/entities/folder.ts";
import {
  createFolder,
  deleteFolder,
  listFolders,
  moveFolder,
  renameFolder,
  setFolderArchived,
} from "../../service/folders.ts";
import { columns, counted } from "../output.ts";
import { idArg } from "../refs.ts";
import type { Call, CallLine, CommandOutput } from "../registry.ts";

function folderListText(folders: readonly FolderRecord[]): string {
  if (folders.length === 0) return "no folders";
  return columns(
    folders.map((f) => [
      f.id,
      f.path,
      `${counted(f.pages, "page")}${f.archived ? "  archived" : ""}`,
    ]),
  );
}

export function checkFolderCreate(line: CallLine): void {
  const path = line.arg("path");
  if (parseFolderPath(path).length === 0) checkFolderName(path);
}

export function checkFolderId(line: CallLine): void {
  idArg(line, "folder");
}

export function checkFolderRename(line: CallLine): void {
  idArg(line, "folder");
  checkFolderName(line.arg("new name"));
}

function went(items: readonly string[], word: string): string {
  return items.length === 0
    ? `no ${word} went with it`
    : `${counted(items.length, word)} went with it: ${items.join(", ")}`;
}

export async function folderList(call: Call): Promise<CommandOutput> {
  const folders = await listFolders(call.resolvedProject(), {
    includeArchived: call.boolean("include-archived"),
  });
  return { value: folders, text: folderListText(folders) };
}

export async function folderCreate(call: Call): Promise<CommandOutput> {
  const folder = await createFolder(call.resolvedProject(), call.arg("path"));
  return { value: folder, text: `created folder ${folder.id}: ${folder.path}` };
}

export async function folderRename(call: Call): Promise<CommandOutput> {
  const folder = await renameFolder(
    call.resolvedProject(),
    idArg(call, "folder"),
    call.arg("new name"),
  );
  return { value: folder, text: `renamed the folder to ${folder.path}` };
}

export async function folderMove(call: Call): Promise<CommandOutput> {
  const folder = await moveFolder(
    call.resolvedProject(),
    idArg(call, "folder"),
    call.string("folder") ?? "",
  );
  return { value: folder, text: `moved the folder: its path is ${folder.path}` };
}

function archiveText(verb: string, archive: FolderArchive): string {
  return [
    `${verb} folder ${archive.folder.path}`,
    went(archive.folders, "folder"),
    went(archive.pages, "page"),
  ].join("\n");
}

export async function folderArchive(call: Call): Promise<CommandOutput> {
  const archive = await setFolderArchived(call.resolvedProject(), idArg(call, "folder"), true);
  return { value: archive, text: archiveText("archived", archive) };
}

export async function folderUnarchive(call: Call): Promise<CommandOutput> {
  const archive = await setFolderArchived(call.resolvedProject(), idArg(call, "folder"), false);
  return { value: archive, text: archiveText("unarchived", archive) };
}

export async function folderDelete(call: Call): Promise<CommandOutput> {
  const deletion = await deleteFolder(call.resolvedProject(), idArg(call, "folder"));
  const text = [
    `deleted folder ${deletion.deleted.path}`,
    went(deletion.folders, "folder"),
    went(deletion.pages, "page"),
  ].join("\n");
  return { value: deletion, text };
}
