import { HacopaError } from "./errors.ts";
import { checkName } from "./names.ts";

/** A tag with the number of tickets that have it. A tag exists only while a ticket has it. */
export interface TagRecord {
  readonly name: string;
  readonly tickets: number;
}

/** What renaming a tag did: every ticket that has it, by id, now shows the new name. */
export interface TagRename {
  readonly tag: TagRecord;
  /** The name the tag had, as stored. */
  readonly previousName: string;
  readonly changedTicketIds: readonly number[];
  /** The plans whose filter named the tag, rewritten to name it by its new name. */
  readonly changedPlanIds: readonly number[];
}

/** What deleting a tag did: the tickets that had it, by id, no longer do. */
export interface TagDeletion {
  readonly deleted: TagRecord;
  readonly changedTicketIds: readonly number[];
}

export function checkTagName(name: string): void {
  checkName(name, "tag name", "tag-name");
}

export function tagNotFound(name: string): HacopaError {
  return new HacopaError("not-found", `no tag is named "${name}"`, { name });
}

export function tagNameTaken(name: string): HacopaError {
  return new HacopaError("name-taken", `a tag is already named "${name}"`, { name });
}
