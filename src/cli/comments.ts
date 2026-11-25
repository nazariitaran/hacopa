import type { PageThread, PageThreadAnchor, TicketComment } from "../core/comment.ts";
import { HacopaError } from "../core/errors.ts";
import {
  addTicketComment,
  createPageThread,
  deletePageThread,
  deleteTicketComment,
  getPageThread,
  listPageThreads,
  listTicketComments,
  reopenPageThread,
  replyToPageThread,
  resolvePageThread,
} from "../service/comments.ts";
import { getPage, listPages } from "../service/pages.ts";
import { userSettings } from "../service/user-settings.ts";
import { usageError } from "./args.ts";
import type { Call, CallLine, CommandOutput } from "./registry.ts";

const POSITIVE_INT = /^[1-9][0-9]*$/;
const QUOTE_SNIPPET_LIMIT = 48;

interface PageThreadView extends PageThread {
  readonly pageName: string;
}

function parsedPositiveInt(text: string): number | undefined {
  const n = Number(text);
  return POSITIVE_INT.test(text) && Number.isSafeInteger(n) ? n : undefined;
}

function idArg(line: CallLine, argName: string, what: string, command: string): number {
  const id = parsedPositiveInt(line.arg(argName));
  if (id === undefined) {
    throw usageError(`<${argName}> is ${what}, a positive whole number`, command.split(" "), {
      argument: argName,
    });
  }
  return id;
}

function occurrenceFlag(line: CallLine): number | undefined {
  const raw = line.string("occurrence");
  if (raw === undefined) return undefined;
  const n = parsedPositiveInt(raw);
  if (n === undefined) {
    throw usageError("--occurrence takes a positive whole number", ["comment", "create"], {
      flag: "--occurrence",
    });
  }
  return n;
}

function resolveAuthor(call: Call): string | null {
  const explicit = call.string("author");
  if (explicit !== undefined) return explicit === "" ? null : explicit;
  return userSettings(call.env).name ?? null;
}

function isDetached(thread: PageThread): boolean {
  return thread.anchors.every((anchor) => anchor.detached);
}

function parseKeyParts(key: string): number[][] | undefined {
  const sections = key.split(":");
  if (sections.length !== 3) return undefined;
  const parsed: number[][] = [];
  for (const section of sections) {
    const nums = section.split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : Number.NaN));
    if (nums.some((n) => !Number.isSafeInteger(n))) return undefined;
    parsed.push(nums);
  }
  return parsed;
}

function compareNumberArrays(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return a.length - b.length;
}

function compareSegmentKeys(a: string, b: string): number {
  const pa = parseKeyParts(a);
  const pb = parseKeyParts(b);
  if (pa !== undefined && pb !== undefined) {
    for (let i = 0; i < 3; i++) {
      const diff = compareNumberArrays(pa[i] ?? [], pb[i] ?? []);
      if (diff !== 0) return diff;
    }
    return 0;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareAnchors(a: PageThreadAnchor, b: PageThreadAnchor): number {
  const byKey = compareSegmentKeys(a.segmentKey, b.segmentKey);
  if (byKey !== 0) return byKey;
  if (a.start !== b.start) return a.start - b.start;
  return a.end - b.end;
}

function earliestAttachedAnchor(thread: PageThread): PageThreadAnchor | undefined {
  let best: PageThreadAnchor | undefined;
  for (const anchor of thread.anchors) {
    if (anchor.detached) continue;
    if (best === undefined || compareAnchors(anchor, best) < 0) best = anchor;
  }
  return best;
}

function comparePageThreads(a: PageThread, b: PageThread): number {
  const aa = earliestAttachedAnchor(a);
  const ab = earliestAttachedAnchor(b);
  if (aa !== undefined && ab === undefined) return -1;
  if (aa === undefined && ab !== undefined) return 1;
  if (aa !== undefined && ab !== undefined) {
    const byAnchor = compareAnchors(aa, ab);
    if (byAnchor !== 0) return byAnchor;
  }
  if (a.created !== b.created) return a.created < b.created ? -1 : 1;
  return a.id - b.id;
}

function quoteSnippet(thread: PageThread): string {
  const raw = (thread.anchors[0]?.quote ?? "").replace(/\s+/g, " ").trim();
  const clipped =
    raw.length <= QUOTE_SNIPPET_LIMIT ? raw : `${raw.slice(0, QUOTE_SNIPPET_LIMIT - 1)}…`;
  return `"${clipped}"`;
}

function threadStatusLabel(thread: PageThread): string {
  const state = thread.resolved ? "resolved" : "open";
  return isDetached(thread) ? `${state} (detached)` : state;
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

function commentBlocksText(
  comments: readonly {
    readonly id: number;
    readonly author: string | null;
    readonly body: string;
    readonly created: string;
  }[],
): string {
  return comments
    .map((c) => `#${c.id}  ${c.author ?? "Anonymous"}  ${c.created}\n${c.body}`)
    .join("\n\n");
}

function threadListText(threads: readonly PageThreadView[]): string {
  if (threads.length === 0) return "no comments";
  const rows = threads.map((t) => ({
    id: String(t.id),
    status: threadStatusLabel(t),
    page: t.pageName,
    quote: quoteSnippet(t),
    count: `${t.comments.length} ${t.comments.length === 1 ? "comment" : "comments"}`,
    updated: t.updated,
  }));
  const idW = Math.max(...rows.map((r) => r.id.length));
  const statusW = Math.max(...rows.map((r) => r.status.length));
  const pageW = Math.max(...rows.map((r) => r.page.length));
  const quoteW = Math.max(...rows.map((r) => r.quote.length));
  const countW = Math.max(...rows.map((r) => r.count.length));
  return rows
    .map((r) =>
      [
        r.id.padStart(idW),
        r.status.padEnd(statusW),
        r.page.padEnd(pageW),
        r.quote.padEnd(quoteW),
        r.count.padEnd(countW),
        r.updated,
      ].join("  "),
    )
    .join("\n");
}

function threadShowText(thread: PageThreadView): string {
  const status = thread.resolved ? "resolved" : "open";
  const detached = isDetached(thread) ? ", detached" : "";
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

function ticketCommentListText(comments: readonly TicketComment[]): string {
  if (comments.length === 0) return "no comments";
  return commentBlocksText(comments);
}

export function checkThreadId(line: CallLine, command: string): void {
  idArg(line, "id", "a thread id", command);
}

export function checkCommentCreate(line: CallLine): void {
  occurrenceFlag(line);
}

export function checkTicketCommentTicketId(line: CallLine, command: string): void {
  idArg(line, "ticket-id", "a ticket id", command);
}

export function checkTicketCommentId(line: CallLine, command: string): void {
  idArg(line, "comment-id", "a comment id", command);
}

export async function commentList(call: Call): Promise<CommandOutput> {
  const project = call.resolvedProject();
  const page = call.string("page");
  const status = call.string("status") ?? "open";
  const rawThreads = await listPageThreads(project, {
    ...(page === undefined ? {} : { page }),
    status: status as "open" | "resolved" | "all",
  });
  const pages = await listPages(project);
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
  const id = idArg(call, "id", "a thread id", "comment show");
  const thread = await getPageThread(project, id);
  const page = await getPage(project, thread.pageId);
  const view = withPageName(thread, page.name);
  return { value: view, text: threadShowText(view) };
}

export async function commentCreate(call: Call): Promise<CommandOutput> {
  const project = call.resolvedProject();
  const page = await getPage(project, call.arg("page"));
  const quote = call.string("quote") ?? "";
  const occurrence = occurrenceFlag(call);
  const body = call.string("body") ?? "";

  const [{ parsePage, segmentsOf }, { matchQuote }] = await Promise.all([
    import("../core/markdown/segments.ts"),
    import("../core/markdown/anchors.ts"),
  ]);
  const segments = page.body === null || page.body === "" ? [] : segmentsOf(parsePage(page.body));
  const match = matchQuote(segments, quote, occurrence);

  switch (match.kind) {
    case "empty":
      throw new HacopaError("validation", "a quote cannot be empty", { rule: "comment-quote" });
    case "cross-block":
      throw new HacopaError("validation", "a quote must stay within one block", {
        rule: "quote-cross-block",
      });
    case "not-found":
      if (match.hint !== undefined) {
        throw new HacopaError(
          "validation",
          `quote not found on page; try the drawn text: ${match.hint}`,
          { rule: "quote-not-found", hint: match.hint },
        );
      }
      throw new HacopaError("validation", "quote not found on page", { rule: "quote-not-found" });
    case "ambiguous": {
      const occurrences = match.occurrences.map((occ) => ({
        occurrence: occ.occurrence,
        ...(occ.line === undefined ? {} : { line: occ.line + 1 }),
        prefix: occ.anchor.prefix,
        quote: occ.anchor.quote,
        suffix: occ.anchor.suffix,
      }));
      const listed = match.occurrences
        .map((occ) => {
          const where = occ.line === undefined ? "" : `line ${occ.line + 1} `;
          return `${occ.occurrence}: ${where}"${occ.anchor.prefix}[${occ.anchor.quote}]${occ.anchor.suffix}"`;
        })
        .join("; ");
      throw new HacopaError(
        "validation",
        `quote appears ${match.occurrences.length} times; pass --occurrence <n> (1..${match.occurrences.length}): ${listed}`,
        { rule: "quote-ambiguous", occurrences },
      );
    }
    case "bad-occurrence":
      throw new HacopaError(
        "validation",
        `--occurrence ${match.occurrence} is out of range; quote appears ${match.count} ${match.count === 1 ? "time" : "times"}`,
        { rule: "quote-occurrence", occurrence: match.occurrence, count: match.count },
      );
    case "matched": {
      const author = resolveAuthor(call);
      const thread = await createPageThread(
        project,
        page.id,
        [match.occurrence.anchor],
        body,
        author,
      );
      return { value: thread, text: `created thread ${thread.id} on ${page.name}` };
    }
  }
}

export async function commentReply(call: Call): Promise<CommandOutput> {
  const id = idArg(call, "id", "a thread id", "comment reply");
  const body = call.string("body") ?? "";
  const thread = await replyToPageThread(call.resolvedProject(), id, body, resolveAuthor(call));
  return { value: thread, text: `replied to thread ${thread.id}` };
}

export async function commentResolve(call: Call): Promise<CommandOutput> {
  const id = idArg(call, "id", "a thread id", "comment resolve");
  const thread = await resolvePageThread(call.resolvedProject(), id);
  return { value: thread, text: `resolved thread ${thread.id}` };
}

export async function commentReopen(call: Call): Promise<CommandOutput> {
  const id = idArg(call, "id", "a thread id", "comment reopen");
  const thread = await reopenPageThread(call.resolvedProject(), id);
  return { value: thread, text: `reopened thread ${thread.id}` };
}

export async function commentDelete(call: Call): Promise<CommandOutput> {
  const id = idArg(call, "id", "a thread id", "comment delete");
  const deletion = await deletePageThread(call.resolvedProject(), id);
  return { value: deletion, text: `deleted thread ${deletion.deleted.id}` };
}

export async function ticketCommentList(call: Call): Promise<CommandOutput> {
  const ticketId = idArg(call, "ticket-id", "a ticket id", "ticket comment list");
  const comments = await listTicketComments(call.resolvedProject(), ticketId);
  return { value: comments, text: ticketCommentListText(comments) };
}

export async function ticketCommentAdd(call: Call): Promise<CommandOutput> {
  const ticketId = idArg(call, "ticket-id", "a ticket id", "ticket comment add");
  const body = call.string("body") ?? "";
  const comment = await addTicketComment(
    call.resolvedProject(),
    ticketId,
    body,
    resolveAuthor(call),
  );
  return { value: comment, text: `added comment ${comment.id} to ticket ${comment.ticketId}` };
}

export async function ticketCommentDelete(call: Call): Promise<CommandOutput> {
  const commentId = idArg(call, "comment-id", "a comment id", "ticket comment delete");
  const deletion = await deleteTicketComment(call.resolvedProject(), commentId);
  return {
    value: deletion,
    text: `deleted comment ${deletion.deleted.id} from ticket ${deletion.deleted.ticketId}`,
  };
}
