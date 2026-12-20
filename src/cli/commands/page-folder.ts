import type { ArgSpec, CommandSpec } from "../registry.ts";
import { FOLDER_FLAG, includeArchived } from "./shared.ts";

const FOLDER_ID: ArgSpec = { name: "id", summary: "the folder's id" };

export const PAGE_FOLDER_COMMANDS: readonly CommandSpec[] = [
  {
    name: "page-folder list",
    summary: "list the folders in tree order, with how many pages are directly in each",
    needsProject: true,
    flags: [includeArchived("folders and pages")],
    run: async (call) => (await import("../handlers/folders.ts")).folderList(call),
  },
  {
    name: "page-folder create",
    summary: "create a folder, and every folder of its path that does not exist yet",
    needsProject: true,
    args: [{ name: "path", summary: "the folder's path, as in guides/setup" }],
    check: async (line) => (await import("../handlers/folders.ts")).checkFolderCreate(line),
    run: async (call) => (await import("../handlers/folders.ts")).folderCreate(call),
  },
  {
    name: "page-folder rename",
    summary: "rename a folder; what it holds stays in it, and links to the old paths are left",
    needsProject: true,
    args: [FOLDER_ID, { name: "new name", summary: "its new name, without a path" }],
    check: async (line) => (await import("../handlers/folders.ts")).checkFolderRename(line),
    run: async (call) => (await import("../handlers/folders.ts")).folderRename(call),
  },
  {
    name: "page-folder move",
    summary: "move a folder, with everything in it, into another folder; links are not rewritten",
    needsProject: true,
    args: [FOLDER_ID],
    flags: [{ ...FOLDER_FLAG, required: true }],
    check: async (line) => (await import("../handlers/folders.ts")).checkFolderId(line),
    run: async (call) => (await import("../handlers/folders.ts")).folderMove(call),
  },
  {
    name: "page-folder archive",
    summary: "archive a folder with every folder and page below it",
    needsProject: true,
    args: [FOLDER_ID],
    check: async (line) => (await import("../handlers/folders.ts")).checkFolderId(line),
    run: async (call) => (await import("../handlers/folders.ts")).folderArchive(call),
  },
  {
    name: "page-folder unarchive",
    summary: "unarchive a folder with every folder and page below it",
    needsProject: true,
    args: [FOLDER_ID],
    check: async (line) => (await import("../handlers/folders.ts")).checkFolderId(line),
    run: async (call) => (await import("../handlers/folders.ts")).folderUnarchive(call),
  },
  {
    name: "page-folder delete",
    summary: "delete a folder, the folders below it and every page in them",
    needsProject: true,
    args: [FOLDER_ID],
    check: async (line) => (await import("../handlers/folders.ts")).checkFolderId(line),
    run: async (call) => (await import("../handlers/folders.ts")).folderDelete(call),
  },
];
