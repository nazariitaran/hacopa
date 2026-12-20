import type { ArgSpec, CommandSpec } from "../registry.ts";
import { AUTHOR_FLAG, INBOX_FLAG, includeArchived } from "./shared.ts";

const THREAD_ARG: ArgSpec = { name: "id", summary: "the thread's id" };

export const PAGE_COMMENT_COMMANDS: readonly CommandSpec[] = [
  {
    name: "page-comment list",
    summary: "list page comment threads, open by default",
    needsProject: true,
    flags: [
      { name: "page", kind: "string", value: "path", summary: "keep threads on this page" },
      {
        name: "status",
        kind: "string",
        value: "status",
        summary: "open, resolved or all; open by default",
      },
      includeArchived("pages' threads"),
    ],
    run: async (call) => (await import("../handlers/page-comments.ts")).commentList(call),
  },
  {
    name: "page-comment show",
    summary: "show a page comment thread and its replies",
    needsProject: true,
    args: [THREAD_ARG],
    check: async (line) => (await import("../handlers/page-comments.ts")).checkThreadId(line),
    run: async (call) => (await import("../handlers/page-comments.ts")).commentShow(call),
  },
  {
    name: "page-comment create",
    summary: "start a quote-anchored comment thread on a page",
    needsProject: true,
    args: [{ name: "page", summary: "the page's path, as in guides/Install" }],
    flags: [
      {
        name: "quote",
        kind: "string",
        value: "text",
        summary: "the drawn text to anchor to",
        required: true,
      },
      {
        name: "occurrence",
        kind: "string",
        value: "n",
        summary: "which occurrence of the quote to pick, 1-based",
      },
      { name: "body", kind: "string", summary: "the comment body", body: true, required: true },
      AUTHOR_FLAG,
      INBOX_FLAG,
    ],
    check: async (line) => (await import("../handlers/page-comments.ts")).checkCommentCreate(line),
    run: async (call) => (await import("../handlers/page-comments.ts")).commentCreate(call),
  },
  {
    name: "page-comment reply",
    summary: "add a reply to a page comment thread",
    needsProject: true,
    args: [THREAD_ARG],
    flags: [
      { name: "body", kind: "string", summary: "the reply body", body: true, required: true },
      AUTHOR_FLAG,
      INBOX_FLAG,
    ],
    check: async (line) => (await import("../handlers/page-comments.ts")).checkThreadId(line),
    run: async (call) => (await import("../handlers/page-comments.ts")).commentReply(call),
  },
  {
    name: "page-comment resolve",
    summary: "mark a page comment thread resolved",
    needsProject: true,
    args: [THREAD_ARG],
    check: async (line) => (await import("../handlers/page-comments.ts")).checkThreadId(line),
    run: async (call) => (await import("../handlers/page-comments.ts")).commentResolve(call),
  },
  {
    name: "page-comment reopen",
    summary: "reopen a resolved page comment thread",
    needsProject: true,
    args: [THREAD_ARG],
    check: async (line) => (await import("../handlers/page-comments.ts")).checkThreadId(line),
    run: async (call) => (await import("../handlers/page-comments.ts")).commentReopen(call),
  },
  {
    name: "page-comment delete",
    summary: "delete a page comment thread and its replies",
    needsProject: true,
    args: [THREAD_ARG],
    check: async (line) => (await import("../handlers/page-comments.ts")).checkThreadId(line),
    run: async (call) => (await import("../handlers/page-comments.ts")).commentDelete(call),
  },
];
