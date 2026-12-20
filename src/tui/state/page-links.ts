import { pagePath } from "../../core/doc-path.ts";
import type { PageRecord, PageSummary } from "../../core/entities/page.ts";
import { parsePage, segmentsOf } from "../../core/markdown/segments.ts";
import { foldName } from "../../core/names.ts";

/**
 * The paths, folded, that a page was at before a write and none is at after: a page's or a folder's
 * rename or move takes its pages' old paths away. A rename that only changes case takes none.
 */
export function lostPaths(
  before: readonly PageSummary[],
  after: readonly PageSummary[],
): ReadonlySet<string> {
  const now = new Set(after.map((page) => foldName(pagePath(page))));
  const lost = new Set<string>();
  for (const page of before) {
    const path = foldName(pagePath(page));
    if (!now.has(path)) lost.add(path);
  }
  return lost;
}

/** How many page links in the bodies, each page's own included, name one of the `lost` paths. */
export function brokenLinks(pages: readonly PageRecord[], lost: ReadonlySet<string>): number {
  if (lost.size === 0) return 0;
  let count = 0;
  for (const page of pages) {
    // A body with no `[[` holds no wiki link, so it is not parsed.
    if (page.body === null || !page.body.includes("[[")) continue;
    for (const segment of segmentsOf(parsePage(page.body, { locate: false }))) {
      for (const token of segment.tokens) {
        if (token.page !== undefined && lost.has(foldName(token.page))) count++;
      }
    }
  }
  return count;
}
