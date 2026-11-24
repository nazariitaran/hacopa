import type { FolderTarget } from "../core/folder.ts";
import type { NewPage, PageAddress, PageDeletion, PageRecord, PageSummary } from "../core/page.ts";
import { type ProjectHandle, storeOf } from "./handle.ts";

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
 * Writes the whole body. With `ifEtag`, a page whose etag is another one is left as it is and the
 * call fails with `conflict`.
 */
export function writePageBody(
  project: ProjectHandle,
  page: PageAddress,
  body: string | null,
  ifEtag?: string,
): Promise<PageRecord> {
  return storeOf(project).writePageBody(page, body, Date.now(), ifEtag);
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
