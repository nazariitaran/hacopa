import { parsePage, segmentsOf } from "../../core/markdown/segments.ts";
import { foldName, sameName } from "../../core/names.ts";
import type { PageRecord } from "../../core/page.ts";

/**
 * How many page links in the bodies name `oldName` and no page has that name: those a rename away
 * from it left pointing nowhere. A rename that only changes case leaves none.
 */
export function brokenLinks(pages: readonly PageRecord[], oldName: string): number {
  const names = new Set(pages.map((page) => foldName(page.name)));
  if (names.has(foldName(oldName))) return 0;
  let count = 0;
  for (const page of pages) {
    // A body with no `[[` holds no wiki link, so it is not parsed.
    if (page.body === null || !page.body.includes("[[")) continue;
    for (const segment of segmentsOf(parsePage(page.body, { locate: false }))) {
      for (const token of segment.tokens) {
        if (token.page !== undefined && sameName(token.page, oldName)) count++;
      }
    }
  }
  return count;
}
