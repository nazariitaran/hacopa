import type { PageThread } from "../core/entities/comment.ts";
import type { FolderTarget } from "../core/entities/folder.ts";
import type {
  NewPage,
  PageAddress,
  PageDeletion,
  PageRecord,
  PageSummary,
} from "../core/entities/page.ts";
import { type ProjectHandle, storeOf } from "./handle.ts";

// A write's time is the service's clock. A page is addressed by its id or its name, compared
// ignoring case, whichever folder holds it; the store looks it up in the same transaction as the
// write.

/**
 * The pages in tree order, without their bodies; with `folder`, those in it and below it. Without
 * `includeArchived`, only the live ones.
 */
export function listPages(
  project: ProjectHandle,
  folder?: FolderTarget,
  includeArchived?: boolean,
): Promise<PageSummary[]> {
  return storeOf(project).listPages(folder, includeArchived);
}

/** Every page with its body, in tree order, in one read; the archived ones only on request. */
export function readAllPages(
  project: ProjectHandle,
  includeArchived?: boolean,
): Promise<PageRecord[]> {
  return storeOf(project).readAllPages(includeArchived);
}

export function getPage(project: ProjectHandle, page: PageAddress): Promise<PageRecord> {
  return storeOf(project).getPage(page);
}

export function createPage(project: ProjectHandle, page: NewPage): Promise<PageRecord> {
  return storeOf(project).createPage(page, Date.now());
}

/** Thrown out of the first write of a page that has threads, carrying the threads it read. */
class ThreadsToReanchor {
  readonly threads: readonly PageThread[];
  constructor(threads: readonly PageThread[]) {
    this.threads = threads;
  }
}

/**
 * Writes the whole body and re-anchors the page's comment threads in the same write transaction.
 * With `ifEtag`, a page whose etag is another one is left as it is (along with its anchors) and the
 * call fails with `conflict`. The markdown parser is loaded only when the page has threads.
 *
 * The parsing and re-anchoring run between two write transactions rather than under the lock; the
 * second takes their result only for the same threads with the same anchors.
 */
export async function writePageBody(
  project: ProjectHandle,
  page: PageAddress,
  body: string | null,
  ifEtag?: string,
): Promise<PageRecord> {
  const store = storeOf(project);
  const now = Date.now();
  let threads: readonly PageThread[];
  try {
    return await store.writePageBody(page, body, now, ifEtag, (found) => {
      throw new ThreadsToReanchor(found);
    });
  } catch (error) {
    if (!(error instanceof ThreadsToReanchor)) throw error;
    threads = error.threads;
  }
  const [{ parsePage, segmentsOf }, { reanchorAhead }] = await Promise.all([
    import("../core/markdown/segments.ts"),
    import("../core/markdown/anchors.ts"),
  ]);
  const segments = body === null || body === "" ? [] : segmentsOf(parsePage(body));
  return store.writePageBody(page, body, now, ifEtag, reanchorAhead(segments, threads));
}

/** A rename is an edit: the page gets a new etag and update time. Links to the old path stay. */
export function renamePage(
  project: ProjectHandle,
  page: PageAddress,
  newName: string,
): Promise<PageRecord> {
  return storeOf(project).renamePage(page, newName, Date.now());
}

/** A move is not an edit: the etag and `updated` stay. */
export function movePage(
  project: ProjectHandle,
  page: PageAddress,
  folder: FolderTarget,
): Promise<PageRecord> {
  return storeOf(project).movePage(page, folder);
}

/** Archiving is not an edit: the etag and `updated` stay. */
export function setPageArchived(
  project: ProjectHandle,
  page: PageAddress,
  archived: boolean,
): Promise<PageRecord> {
  return storeOf(project).setPageArchived(page, archived);
}

export function deletePage(project: ProjectHandle, page: PageAddress): Promise<PageDeletion> {
  return storeOf(project).deletePage(page);
}
