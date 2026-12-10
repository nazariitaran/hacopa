import { HacopaError } from "../core/errors.ts";
import {
  createSearch,
  type SearchItem,
  type SearchOptions,
  type SearchResult,
  searchTerms,
} from "../core/search.ts";
import type { SearchRow, SearchRowFilter } from "../core/search-rows.ts";
import { type ProjectHandle, storeOf } from "./handle.ts";

/** What the output names beside a matching item, by its kind. */
export type SearchMeta =
  | { readonly kind: "ticket"; readonly status: string }
  | { readonly kind: "page"; readonly folder: string | null; readonly archived: boolean }
  | {
      readonly kind: "ticket-comment";
      readonly ticketId: number;
      readonly ticketTitle: string;
      readonly status: string;
    }
  | {
      readonly kind: "page-comment";
      readonly threadId: number;
      readonly pageId: number;
      readonly pagePath: string;
      readonly resolved: boolean;
      readonly archived: boolean;
    };

export interface ProjectSearchOptions extends SearchRowFilter, Partial<SearchOptions> {}

export type ProjectSearchResult = SearchResult<SearchMeta>;

function itemOf(row: SearchRow): SearchItem<SearchMeta> {
  switch (row.kind) {
    case "ticket":
      return {
        kind: "ticket",
        id: row.id,
        title: row.title,
        body: row.body,
        meta: { kind: "ticket", status: row.status },
      };
    case "page":
      return {
        kind: "page",
        id: row.id,
        title: row.title,
        body: row.body,
        meta: { kind: "page", folder: row.folder, archived: row.archived },
      };
    case "ticket-comment":
      return {
        kind: "ticket-comment",
        id: row.id,
        body: row.body,
        meta: {
          kind: "ticket-comment",
          ticketId: row.ticketId,
          ticketTitle: row.ticketTitle,
          status: row.status,
        },
      };
    case "page-comment":
      return {
        kind: "page-comment",
        id: row.id,
        body: row.body,
        meta: {
          kind: "page-comment",
          threadId: row.threadId,
          pageId: row.pageId,
          pagePath: row.pagePath,
          resolved: row.resolved,
          archived: row.archived,
        },
      };
  }
}

/**
 * Searches the project's tickets, pages and comments for any word of the query, reading the rows
 * the filter keeps one at a time. A blank query is refused before anything is read.
 */
export async function searchProject(
  project: ProjectHandle,
  query: string,
  options: ProjectSearchOptions = {},
): Promise<ProjectSearchResult> {
  const terms = searchTerms(query);
  if (terms.length === 0) {
    throw new HacopaError("validation", "a search query cannot be blank", {
      rule: "search-query",
    });
  }
  const search = createSearch<SearchMeta>(terms, options);
  await storeOf(project).visitSearchRows(options, (row) => search.add(itemOf(row)));
  return search.result();
}
