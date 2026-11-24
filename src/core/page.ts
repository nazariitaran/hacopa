import { HacopaError } from "./errors.ts";
import { checkName } from "./names.ts";

export const MAX_PAGE_NAME_LENGTH = 80;

// `/` separates the folders of a path, `[[Name]]` and `[[Name|text]]` link to a page, and `[[#12]]`
// links to a ticket, so a name holding them could not be written in a path or a link.
const RESERVED = /[/|[\]]/;

/**
 * The rules of a page name, which a folder name follows too: the rules of every name, no `/`, `|`,
 * `[` or `]`, no `#` at the start, and at most 80 characters, counted as Unicode code points.
 */
export function checkPageLikeName(name: string, what: string, rule: string): void {
  checkName(name, what, rule);
  if (RESERVED.test(name)) {
    throw new HacopaError("validation", `a ${what} cannot contain /, |, [ or ]`, { rule });
  }
  if (name.startsWith("#")) {
    throw new HacopaError("validation", `a ${what} cannot start with #`, { rule });
  }
  if ([...name].length > MAX_PAGE_NAME_LENGTH) {
    throw new HacopaError("validation", `a ${what} is at most ${MAX_PAGE_NAME_LENGTH} characters`, {
      rule,
    });
  }
}

export function checkPageName(name: string): void {
  checkPageLikeName(name, "page name", "page-name");
}

/** A page's id, or its name compared ignoring case. */
export type PageAddress = number | string;

/** A page without its body, as lists give it. Times are ISO 8601 in UTC. */
export interface PageSummary {
  readonly id: number;
  readonly name: string;
  /** The path of the folder that holds the page, or null at the top level. */
  readonly folder: string | null;
  readonly created: string;
  readonly updated: string;
  readonly etag: string;
}

/** A page as services and front ends see it. */
export interface PageRecord {
  readonly id: number;
  readonly name: string;
  readonly folder: string | null;
  /** Null when the page is empty. */
  readonly body: string | null;
  readonly created: string;
  readonly updated: string;
  readonly etag: string;
}

export interface NewPage {
  readonly name: string;
  /** A folder's id or path; `""` or none is the top level. */
  readonly folder?: number | string;
  /** Empty or null is an empty page. */
  readonly body?: string | null;
}

export interface PageDeletion {
  readonly deleted: PageSummary;
}

export function storedBody(body: string | null | undefined): string | null {
  return body === undefined || body === "" ? null : body;
}

export function isPageId(id: number): boolean {
  return Number.isSafeInteger(id) && id > 0;
}

export function pageNotFound(page: PageAddress): HacopaError {
  return typeof page === "number"
    ? new HacopaError("not-found", `page ${page} does not exist`, { id: page })
    : new HacopaError("not-found", `no page is named "${page}"`, { name: page });
}

export function pageNameTaken(name: string): HacopaError {
  return new HacopaError("name-taken", `a page is already named "${name}"`, { name });
}

export function pageConflict(id: number, ifEtag: string, etag: string): HacopaError {
  return new HacopaError(
    "conflict",
    `page ${id} changed since it was loaded: its etag is ${etag}, not ${ifEtag}`,
    { id, ifEtag, etag },
  );
}
