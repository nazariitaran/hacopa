import type { CommandSpec } from "../registry.ts";
import { includeArchived } from "./shared.ts";

export const LOGS: CommandSpec = {
  name: "logs",
  summary: "print the diagnostic log, oldest first",
  flags: [
    {
      name: "level",
      kind: "string",
      value: "level",
      summary: "keep this level and the ones above: error, warn, info or debug",
    },
  ],
  run: async (call) => (await import("../handlers/logs.ts")).logs(call),
};

export const INIT: CommandSpec = {
  name: "init",
  summary: "create a project for this folder, or link this folder to a project",
  flags: [
    {
      name: "name",
      kind: "string",
      value: "name",
      summary: "the project's name; the folder's own name by default",
    },
    {
      name: "link",
      kind: "string",
      value: "project",
      summary: "make this folder open an existing project",
    },
  ],
  run: async (call) => (await import("../handlers/init.ts")).init(call),
};

export const PROJECT_LIST: CommandSpec = {
  name: "project list",
  summary: "list the projects with their ids and folders",
  run: async (call) => (await import("../handlers/project.ts")).projectList(call),
};

export const SYNTAX: CommandSpec = {
  name: "syntax",
  summary: "print the page markdown and block syntax reference",
  run: async () => (await import("../handlers/syntax.ts")).syntax(),
};

export const INBOX_LIST: CommandSpec = {
  name: "inbox list",
  summary: "list the comments flagged for the user, newest first, unread by default",
  needsProject: true,
  flags: [
    {
      name: "status",
      kind: "string",
      value: "status",
      summary: "unread, read or all; unread by default",
    },
  ],
  run: async (call) => (await import("../handlers/inbox.ts")).inboxList(call),
};

export const SEARCH: CommandSpec = {
  name: "search",
  summary: "find the lines of tickets, pages and comments that hold any word of the query",
  needsProject: true,
  args: [
    {
      name: "query",
      summary: "the words; an item holding any of them matches, ignoring case",
      rest: true,
    },
  ],
  flags: [
    {
      name: "in",
      kind: "string",
      value: "kind",
      summary: "only tickets, pages or comments",
    },
    {
      name: "folder",
      kind: "string",
      value: "path",
      summary: "only the pages in this folder and the folders below it, with their comments",
    },
    {
      name: "status",
      kind: "string",
      value: "name",
      summary: "only the tickets in this status, with their comments",
    },
    includeArchived("pages and folders, and their comments"),
    {
      name: "per-item",
      kind: "string",
      value: "n",
      summary: "hits shown per item; 3 by default",
    },
    { name: "limit", kind: "string", value: "n", summary: "hits shown in all; 20 by default" },
    { name: "offset", kind: "string", value: "n", summary: "hits to skip, to read on" },
    {
      name: "paragraph",
      kind: "boolean",
      summary: "show the paragraph around each hit instead of its line",
    },
  ],
  check: async (line) => {
    (await import("../handlers/search.ts")).searchOptions(line);
  },
  run: async (call) => (await import("../handlers/search.ts")).search(call),
};
