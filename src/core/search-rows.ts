/** What `--in` narrows a search to: `comments` holds both ticket and page comments. */
export type SearchScope = "tickets" | "pages" | "comments";

/** Which rows a search reads. Each filter given leaves out what it does not cover. */
export interface SearchRowFilter {
  readonly scope?: SearchScope;
  /** A folder's path: the pages in it and in the folders below it, with their comments. */
  readonly folder?: string;
  /** A status's name: the tickets in it, with their comments. */
  readonly status?: string;
  /** Archived pages and folders, and the comments on their pages, are read only when set. */
  readonly includeArchived?: boolean;
}

export interface TicketSearchRow {
  readonly kind: "ticket";
  readonly id: number;
  readonly title: string;
  readonly body: string | null;
  readonly status: string;
}

export interface PageSearchRow {
  readonly kind: "page";
  readonly id: number;
  /** The page's path: its folder's path, then its name. */
  readonly title: string;
  readonly body: string | null;
  readonly folder: string | null;
  readonly archived: boolean;
}

export interface TicketCommentSearchRow {
  readonly kind: "ticket-comment";
  readonly id: number;
  readonly body: string;
  readonly ticketId: number;
  readonly ticketTitle: string;
  readonly status: string;
}

export interface PageCommentSearchRow {
  readonly kind: "page-comment";
  readonly id: number;
  readonly body: string;
  readonly threadId: number;
  readonly resolved: boolean;
  readonly pageId: number;
  readonly pagePath: string;
  readonly archived: boolean;
}

export type SearchRow =
  | TicketSearchRow
  | PageSearchRow
  | TicketCommentSearchRow
  | PageCommentSearchRow;
