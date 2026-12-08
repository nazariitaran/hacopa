import { HacopaError } from "./errors.ts";
import { checkName } from "./names.ts";
import type { PageAddress } from "./page.ts";

/** One anchored quote on a page segment. `start` and `end` are string indices (`end` exclusive). */
export interface PageThreadAnchor {
  readonly segmentKey: string;
  readonly start: number;
  readonly end: number;
  readonly quote: string;
  readonly prefix: string;
  readonly suffix: string;
  readonly detached: boolean;
}

/** One reply (or opening message) in a page comment thread. Times are ISO 8601 in UTC. */
export interface PageComment {
  readonly id: number;
  readonly threadId: number;
  readonly author: string | null;
  readonly body: string;
  readonly created: string;
}

/** A quote-anchored, resolvable comment thread on a page. Times are ISO 8601 in UTC. */
export interface PageThread {
  readonly id: number;
  readonly pageId: number;
  readonly resolved: boolean;
  readonly anchors: readonly PageThreadAnchor[];
  readonly comments: readonly PageComment[];
  readonly created: string;
  readonly updated: string;
}

/** One chronological comment on a ticket. Times are ISO 8601 in UTC. */
export interface TicketComment {
  readonly id: number;
  readonly ticketId: number;
  readonly author: string | null;
  readonly body: string;
  readonly created: string;
}

export const THREAD_STATUSES = ["open", "resolved", "all"] as const;
export type ThreadStatusFilter = (typeof THREAD_STATUSES)[number];

export interface PageThreadFilter {
  readonly page?: PageAddress;
  readonly status?: ThreadStatusFilter;
  /** Without `page`, the threads of archived pages are left out unless this is true. */
  readonly includeArchived?: boolean;
}

export interface PageThreadDeletion {
  readonly deleted: PageThread;
}

export interface TicketCommentDeletion {
  readonly deleted: TicketComment;
}

export interface PageThreadReanchorResult {
  readonly threads: readonly PageThread[];
  readonly changed: boolean;
}

export type PageThreadReanchor = (threads: readonly PageThread[]) => PageThreadReanchorResult;

/** A comment body must be non-empty once trimmed; the body itself is kept as written. */
export function checkCommentBody(body: string): void {
  if (body.trim() === "") {
    throw new HacopaError("validation", "a comment body cannot be empty", {
      rule: "comment-body",
    });
  }
}

/** An author is optional; when given and non-empty, it follows the single-line name rule. */
export function checkAuthor(author: string | null | undefined): string | null {
  if (author === undefined || author === null || author === "") return null;
  checkName(author, "author", "author");
  return author;
}

/** A thread needs at least one anchor, and each anchor needs a non-empty quote and valid bounds. */
export function checkThreadAnchors(anchors: readonly PageThreadAnchor[]): void {
  if (anchors.length === 0) {
    throw new HacopaError("validation", "a comment thread needs at least one anchor", {
      rule: "thread-anchors",
    });
  }
  for (const anchor of anchors) {
    if (anchor.segmentKey.trim() === "") {
      throw new HacopaError("validation", "an anchor needs a segment key", {
        rule: "thread-anchors",
      });
    }
    if (anchor.quote.trim() === "") {
      throw new HacopaError("validation", "an anchor quote cannot be empty", {
        rule: "thread-anchors",
      });
    }
    if (
      !Number.isSafeInteger(anchor.start) ||
      !Number.isSafeInteger(anchor.end) ||
      anchor.start < 0 ||
      anchor.end <= anchor.start
    ) {
      throw new HacopaError("validation", "an anchor range must have 0 <= start < end", {
        rule: "thread-anchors",
      });
    }
    if (anchor.end - anchor.start !== anchor.quote.length) {
      throw new HacopaError("validation", "an anchor range length must match its quote length", {
        rule: "thread-anchors",
      });
    }
  }
}

export function checkThreadStatusFilter(status: string): ThreadStatusFilter {
  const found = THREAD_STATUSES.find((s) => s === status);
  if (found !== undefined) return found;
  throw new HacopaError("validation", `a thread status is one of: ${THREAD_STATUSES.join(", ")}`, {
    rule: "unknown-thread-status",
    status,
    statuses: [...THREAD_STATUSES],
  });
}

export function isThreadId(id: number): boolean {
  return Number.isSafeInteger(id) && id > 0;
}

export function isCommentId(id: number): boolean {
  return Number.isSafeInteger(id) && id > 0;
}

export function threadNotFound(id: number): HacopaError {
  return new HacopaError("not-found", `thread ${id} does not exist`, { id });
}

export function ticketCommentNotFound(id: number): HacopaError {
  return new HacopaError("not-found", `ticket comment ${id} does not exist`, { id });
}

/** The quoted text of a thread's anchors on one line, in quotes; parts are joined with `…`. */
export function threadQuote(anchors: readonly PageThreadAnchor[]): string {
  const joined = anchors
    .map((anchor) => anchor.quote.replace(/\s+/g, " ").trim())
    .filter((text) => text !== "")
    .join(" … ");
  return joined === "" ? '""' : `"${joined}"`;
}

/** True when every anchor of the thread is detached (or it has none). */
export function isThreadDetached(thread: PageThread): boolean {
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

/**
 * Compares two threads on the same page in page order: earliest non-detached anchor's segment key
 * numerically, then start, end, created, and id. Detached threads sort last.
 */
export function comparePageThreads(a: PageThread, b: PageThread): number {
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
