import {
  comparePageThreads,
  isThreadDetached,
  type PageThread,
} from "../../core/entities/comment.ts";
import {
  createPageThread,
  deletePageThread,
  getPageThread,
  listPageThreads,
  reopenPageThread,
  replyToPageThread,
  resolvePageThread,
} from "../../service/comments.ts";
import { getPage, listPages } from "../../service/pages.ts";
import { usageError } from "../args.ts";
import { commentAuthor, commentBlocksText } from "../comments.ts";
import { columns, counted } from "../output.ts";
import { quoteAnchor } from "../quote.ts";
import { idArg, pageIdAt, parsedId } from "../refs.ts";
import type { Call, CallLine, CommandOutput } from "../registry.ts";

const QUOTE_SNIPPET_LIMIT = 48;

interface PageThreadView extends PageThread {
  readonly pageName: string;
}

function occurrenceFlag(line: CallLine): number | undefined {
  const raw = line.string("occurrence");
  if (raw === undefined) return undefined;
  const n = parsedId(raw);
  if (n === undefined) {
    throw usageError("--occurrence takes a positive whole number", line.commandPath, {
      flag: "--occurrence",
    });
  }
  return n;
}

function quoteSnippet(thread: PageThread): string {
  const raw = (thread.anchors[0]?.quote ?? "").replace(/\s+/g, " ").trim();
  const clipped =
    raw.length <= QUOTE_SNIPPET_LIMIT ? raw : `${raw.slice(0, QUOTE_SNIPPET_LIMIT - 1)}…`;
  return `"${clipped}"`;
}

function threadStatusLabel(thread: PageThread): string {
  const state = thread.resolved ? "resolved" : "open";
  return isThreadDetached(thread) ? `${state} (detached)` : state;
}

function withPageName(thread: PageThread, pageName: string): PageThreadView {
  return {
    id: thread.id,
    pageId: thread.pageId,
    pageName,
    resolved: thread.resolved,
    anchors: thread.anchors,
    comments: thread.comments,
    created: thread.created,
    updated: thread.updated,
  };
}

function threadListText(threads: readonly PageThreadView[]): string {
  if (threads.length === 0) return "no comments";
  return columns(
    threads.map((t) => [
      t.id,
      threadStatusLabel(t),
      t.pageName,
      quoteSnippet(t),
      counted(t.comments.length, "comment"),
      t.updated,
    ]),
  );
}

function threadShowText(thread: PageThreadView): string {
  const status = thread.resolved ? "resolved" : "open";
  const detached = isThreadDetached(thread) ? ", detached" : "";
  const header = [
    `thread ${thread.id}: ${status}${detached} (${thread.pageName})`,
    `quote     ${quoteSnippet(thread)}`,
    `created   ${thread.created}`,
    `updated   ${thread.updated}`,
  ].join("\n");
  return thread.comments.length === 0
    ? header
    : `${header}\n\n${commentBlocksText(thread.comments)}`;
}

export function checkThreadId(line: CallLine): void {
  idArg(line, "thread");
}

export function checkCommentCreate(line: CallLine): void {
  occurrenceFlag(line);
}

export async function commentList(call: Call): Promise<CommandOutput> {
  const project = call.resolvedProject();
  const path = call.string("page");
  const page = path === undefined ? undefined : await pageIdAt(project, path);
  const status = call.string("status") ?? "open";
  const rawThreads = await listPageThreads(project, {
    ...(page === undefined ? {} : { page }),
    status: status as "open" | "resolved" | "all",
    includeArchived: call.boolean("include-archived"),
  });
  const pages = await listPages(project, { includeArchived: true });
  const pageNames = new Map(pages.map((p) => [p.id, p.name]));

  const ordered =
    page !== undefined
      ? [...rawThreads].sort(comparePageThreads)
      : [...rawThreads].sort((a, b) =>
          a.updated < b.updated ? 1 : a.updated > b.updated ? -1 : b.id - a.id,
        );

  const threads = ordered.map((t) => withPageName(t, pageNames.get(t.pageId) ?? ""));
  return { value: threads, text: threadListText(threads) };
}

export async function commentShow(call: Call): Promise<CommandOutput> {
  const project = call.resolvedProject();
  const id = idArg(call, "thread");
  const thread = await getPageThread(project, id);
  const page = await getPage(project, thread.pageId);
  const view = withPageName(thread, page.name);
  return { value: view, text: threadShowText(view) };
}

export async function commentCreate(call: Call): Promise<CommandOutput> {
  const project = call.resolvedProject();
  const page = await getPage(project, await pageIdAt(project, call.arg("page")));
  const quote = call.string("quote") ?? "";
  const occurrence = occurrenceFlag(call);
  const body = call.string("body") ?? "";

  const anchor = await quoteAnchor(page.body, quote, occurrence);
  const thread = await createPageThread(
    project,
    page.id,
    [anchor],
    body,
    commentAuthor(call),
    call.boolean("inbox"),
  );
  return { value: thread, text: `created thread ${thread.id} on ${page.name}` };
}

export async function commentReply(call: Call): Promise<CommandOutput> {
  const id = idArg(call, "thread");
  const body = call.string("body") ?? "";
  const thread = await replyToPageThread(
    call.resolvedProject(),
    id,
    body,
    commentAuthor(call),
    call.boolean("inbox"),
  );
  return { value: thread, text: `replied to thread ${thread.id}` };
}

export async function commentResolve(call: Call): Promise<CommandOutput> {
  const id = idArg(call, "thread");
  const thread = await resolvePageThread(call.resolvedProject(), id);
  return { value: thread, text: `resolved thread ${thread.id}` };
}

export async function commentReopen(call: Call): Promise<CommandOutput> {
  const id = idArg(call, "thread");
  const thread = await reopenPageThread(call.resolvedProject(), id);
  return { value: thread, text: `reopened thread ${thread.id}` };
}

export async function commentDelete(call: Call): Promise<CommandOutput> {
  const id = idArg(call, "thread");
  const deletion = await deletePageThread(call.resolvedProject(), id);
  return { value: deletion, text: `deleted thread ${deletion.deleted.id}` };
}
