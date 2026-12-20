import type { ArgSpec, CommandSpec } from "../registry.ts";
import { FOLDER_FLAG, includeArchived, linesFlagSpec, OUTPUT_FLAG } from "./shared.ts";

const PAGE_ID: ArgSpec = { name: "id", summary: "the page's id" };
const PAGE_REF: ArgSpec = {
  name: "ref",
  summary: 'the page\'s id, or its path in double quotes, as in "guides/Install"',
};

export const PAGE_COMMANDS: readonly CommandSpec[] = [
  {
    name: "page list",
    summary: "list the pages in tree order, without their bodies",
    needsProject: true,
    flags: [
      {
        name: "folder",
        kind: "string",
        value: "path",
        summary: "keep the pages in this folder and the folders below it",
      },
      includeArchived("pages"),
    ],
    run: async (call) => (await import("../handlers/pages.ts")).pageList(call),
  },
  {
    name: "page show",
    summary: "show a page with its body",
    needsProject: true,
    args: [PAGE_REF],
    flags: [linesFlagSpec("body")],
    check: async (line) => {
      (await import("../lines.ts")).linesFlag(line);
    },
    run: async (call) => (await import("../handlers/pages.ts")).pageShow(call),
  },
  {
    name: "page export",
    summary:
      "export a page as standard markdown, transforming custom blocks and evaluating live queries",
    needsProject: true,
    args: [PAGE_REF],
    flags: [OUTPUT_FLAG],
    check: async (line) => (await import("../handlers/export.ts")).checkExportOutput(line),
    run: async (call) => (await import("../handlers/export.ts")).pageExport(call),
  },
  {
    name: "page open",
    summary:
      "in a terminal, open the TUI on the page over the startup page; else check that it exists",
    needsProject: true,
    args: [PAGE_REF],
    run: async (call) => (await import("../handlers/open.ts")).openCheck(call, "page"),
  },
  {
    name: "page create",
    summary: "create a page, empty unless --body gives its body",
    needsProject: true,
    args: [{ name: "name", summary: "the page's name, unique in the project" }],
    flags: [
      { ...FOLDER_FLAG, summary: 'the folder it goes in; "" or none is the top level' },
      { name: "body", kind: "string", summary: "the body", body: true },
    ],
    check: async (line) => (await import("../handlers/pages.ts")).checkNewPageName(line, "name"),
    run: async (call) => (await import("../handlers/pages.ts")).pageCreate(call),
  },
  {
    name: "page update",
    summary: "replace a page's whole body",
    needsProject: true,
    args: [PAGE_ID],
    flags: [
      {
        name: "body",
        kind: "string",
        summary: 'the new body; "" empties it',
        body: true,
        required: true,
      },
      {
        name: "if-match",
        kind: "string",
        value: "etag",
        summary: "write only if the page still has this etag; otherwise fail with conflict",
      },
    ],
    check: async (line) => (await import("../handlers/pages.ts")).checkPageId(line),
    run: async (call) => (await import("../handlers/pages.ts")).pageUpdate(call),
  },
  {
    name: "page rename",
    summary: "rename a page; links to its old path are left as they are",
    needsProject: true,
    args: [PAGE_ID, { name: "new name", summary: "its new name" }],
    check: async (line) => {
      const pages = await import("../handlers/pages.ts");
      pages.checkPageId(line);
      pages.checkNewPageName(line, "new name");
    },
    run: async (call) => (await import("../handlers/pages.ts")).pageRename(call),
  },
  {
    name: "page move",
    summary: "move a page to another folder; links to its old path are left as they are",
    needsProject: true,
    args: [PAGE_ID],
    flags: [{ ...FOLDER_FLAG, required: true }],
    check: async (line) => (await import("../handlers/pages.ts")).checkPageId(line),
    run: async (call) => (await import("../handlers/pages.ts")).pageMove(call),
  },
  {
    name: "page archive",
    summary: "archive a page: it can then be read and deleted, and nothing else",
    needsProject: true,
    args: [PAGE_ID],
    check: async (line) => (await import("../handlers/pages.ts")).checkPageId(line),
    run: async (call) => (await import("../handlers/pages.ts")).pageArchive(call),
  },
  {
    name: "page unarchive",
    summary: "unarchive a page; one in an archived folder moves to the top level",
    needsProject: true,
    args: [PAGE_ID],
    check: async (line) => (await import("../handlers/pages.ts")).checkPageId(line),
    run: async (call) => (await import("../handlers/pages.ts")).pageUnarchive(call),
  },
  {
    name: "page delete",
    summary: "delete a page",
    needsProject: true,
    args: [PAGE_ID],
    check: async (line) => (await import("../handlers/pages.ts")).checkPageId(line),
    run: async (call) => (await import("../handlers/pages.ts")).pageDelete(call),
  },
  {
    name: "page check",
    summary: "check a page, a body on stdin, or every page of the project",
    needsProject: true,
    args: [
      {
        name: "ref",
        summary: "the page's id, or its path in double quotes; omit to check every page",
        optional: true,
      },
    ],
    flags: [
      {
        name: "body",
        kind: "string",
        summary: "a body to check without saving",
        body: true,
      },
      includeArchived("pages when checking every page"),
    ],
    check: async (line) => (await import("../handlers/page-check.ts")).checkPageCheck(line),
    run: async (call) => (await import("../handlers/page-check.ts")).pageCheck(call),
  },
];
