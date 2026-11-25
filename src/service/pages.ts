import type { FolderTarget } from "../core/folder.ts";
import type { NewPage, PageAddress, PageDeletion, PageRecord, PageSummary } from "../core/page.ts";
import { type ProjectHandle, storeOf } from "./handle.ts";

const NEEDS_REANCHOR = Symbol("needs-reanchor");

// A write's time is the service's clock. A page is addressed by its id or its name, compared
// ignoring case, whichever folder holds it; the store looks it up in the same transaction as the
// write.

/** The pages in tree order, without their bodies; with `folder`, those in it and below it. */
export function listPages(project: ProjectHandle, folder?: FolderTarget): Promise<PageSummary[]> {
  return storeOf(project).listPages(folder);
}

/** Every page with its body, in tree order, in one read. */
export function readAllPages(project: ProjectHandle): Promise<PageRecord[]> {
  return storeOf(project).readAllPages();
}

export function getPage(project: ProjectHandle, page: PageAddress): Promise<PageRecord> {
  return storeOf(project).getPage(page);
}

export function createPage(project: ProjectHandle, page: NewPage): Promise<PageRecord> {
  return storeOf(project).createPage(page, Date.now());
}

/**
 * Writes the whole body and re-anchors the page's comment threads in the same write transaction.
 * With `ifEtag`, a page whose etag is another one is left as it is (along with its anchors) and the
 * call fails with `conflict`. The markdown parser is loaded only when the page has threads.
 */
export async function writePageBody(
  project: ProjectHandle,
  page: PageAddress,
  body: string | null,
  ifEtag?: string,
): Promise<PageRecord> {
  const store = storeOf(project);
  const now = Date.now();
  try {
    return await store.writePageBody(page, body, now, ifEtag, () => {
      throw NEEDS_REANCHOR;
    });
  } catch (error) {
    if (error !== NEEDS_REANCHOR) throw error;
  }
  const [{ parsePage, segmentsOf }, { reanchorThreads }] = await Promise.all([
    import("../core/markdown/segments.ts"),
    import("../core/markdown/anchors.ts"),
  ]);
  const segments = body === null || body === "" ? [] : segmentsOf(parsePage(body));
  return store.writePageBody(page, body, now, ifEtag, (threads) =>
    reanchorThreads(segments, threads),
  );
}

/** A rename is an edit: the page gets a new etag and update time. Links to the old name stay. */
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

export function deletePage(project: ProjectHandle, page: PageAddress): Promise<PageDeletion> {
  return storeOf(project).deletePage(page);
}
