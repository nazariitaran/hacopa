import { checkFolderName, type FolderRecord, parseFolderPath } from "../core/folder.ts";
import {
  createFolder,
  deleteFolder,
  listFolders,
  moveFolder,
  renameFolder,
} from "../service/folders.ts";
import type { Call, CallLine, CommandOutput } from "./registry.ts";

function counted(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** One line per folder in tree order: its path and how many pages are directly in it. */
export function folderListText(folders: readonly FolderRecord[]): string {
  if (folders.length === 0) return "no folders";
  const width = Math.max(...folders.map((f) => f.path.length));
  return folders
    .map((f) => `${f.path.padEnd(width)}  ${counted(f.pages, "page", "pages")}`)
    .join("\n");
}

/** A path or a name that breaks the rules fails before the project opens. */
export function checkFolderCreate(line: CallLine): void {
  const path = line.arg("path");
  if (parseFolderPath(path).length === 0) checkFolderName(path);
}

export function checkFolderRename(line: CallLine): void {
  checkFolderName(line.arg("new name"));
}

function went(items: readonly string[], one: string, many: string): string {
  return items.length === 0
    ? `no ${one} went with it`
    : `${counted(items.length, one, many)} went with it: ${items.join(", ")}`;
}

export async function folderList(call: Call): Promise<CommandOutput> {
  const folders = await listFolders(call.resolvedProject());
  return { value: folders, text: folderListText(folders) };
}

export async function folderCreate(call: Call): Promise<CommandOutput> {
  const folder = await createFolder(call.resolvedProject(), call.arg("path"));
  return { value: folder, text: `created folder ${folder.path}` };
}

export async function folderRename(call: Call): Promise<CommandOutput> {
  const folder = await renameFolder(call.resolvedProject(), call.arg("path"), call.arg("new name"));
  return { value: folder, text: `renamed the folder to ${folder.path}` };
}

export async function folderMove(call: Call): Promise<CommandOutput> {
  const folder = await moveFolder(
    call.resolvedProject(),
    call.arg("path"),
    call.string("folder") ?? "",
  );
  return { value: folder, text: `moved the folder: its path is ${folder.path}` };
}

export async function folderDelete(call: Call): Promise<CommandOutput> {
  const deletion = await deleteFolder(call.resolvedProject(), call.arg("path"));
  const text = [
    `deleted folder ${deletion.deleted.path}`,
    went(deletion.folders, "folder", "folders"),
    went(deletion.pages, "page", "pages"),
  ].join("\n");
  return { value: deletion, text };
}
