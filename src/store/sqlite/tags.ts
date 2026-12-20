import type { Database } from "bun:sqlite";
import {
  checkTagName,
  type TagDeletion,
  type TagRecord,
  type TagRename,
  tagNameTaken,
  tagNotFound,
} from "../../core/entities/tag.ts";
import { newEtag, type RandomBytes } from "../../core/etag.ts";
import { compareNames, sameName } from "../../core/names.ts";
import { writeTransaction } from "./database.ts";
import { renameInPlanFilters } from "./plan-links.ts";

export interface TagRow {
  id: number;
  name: string;
}

export function readTags(db: Database): TagRow[] {
  return db.query<TagRow, []>("SELECT id, name FROM tag").all();
}

function isUniqueTagViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    error.code === "SQLITE_CONSTRAINT_UNIQUE" &&
    error.message.includes("tag.name")
  );
}

function addressedTag(db: Database, name: string): TagRow {
  const tag = readTags(db).find((t) => sameName(t.name, name));
  if (tag === undefined) throw tagNotFound(name);
  return tag;
}

function tagRecord(db: Database, tag: TagRow): TagRecord {
  const row = db
    .query<{ n: number }, [number]>("SELECT count(*) AS n FROM ticket_tag WHERE tag_id = ?")
    .get(tag.id);
  return { name: tag.name, tickets: row?.n ?? 0 };
}

/**
 * The tickets that have the tag get a new etag and update time: their `tags` change, so an edit
 * loaded before would otherwise write the old name back.
 */
function editTaggedTickets(
  db: Database,
  tagId: number,
  now: number,
  random?: RandomBytes,
): number[] {
  const tickets = db
    .query<{ id: number; etag: string }, [number]>(
      `SELECT t.id, t.etag FROM ticket_tag tt JOIN ticket t ON t.id = tt.ticket_id
       WHERE tt.tag_id = ? ORDER BY t.id`,
    )
    .all(tagId);
  const edit = db.query("UPDATE ticket SET etag = ?, updated = max(?, updated + 1) WHERE id = ?");
  for (const ticket of tickets) edit.run(newEtag(ticket.etag, random), now, ticket.id);
  return tickets.map((t) => t.id);
}

/** Every tag with its ticket count, sorted by name ignoring case. */
export function listTags(db: Database): TagRecord[] {
  return db
    .query<TagRecord, []>(
      `SELECT g.name, count(tt.ticket_id) AS tickets
       FROM tag g LEFT JOIN ticket_tag tt ON tt.tag_id = g.id GROUP BY g.id`,
    )
    .all()
    .map((row) => ({ name: row.name, tickets: row.tickets }))
    .sort((a, b) => compareNames(a.name, b.name));
}

/**
 * A rename is one row, and rewrites the plan filters that name the tag; a new name equal to the
 * current one writes nothing.
 */
export function renameTag(
  db: Database,
  name: string,
  newName: string,
  now: number,
  random?: RandomBytes,
): TagRename {
  checkTagName(newName);
  try {
    return writeTransaction(db, () => {
      const tag = addressedTag(db, name);
      if (tag.name === newName) {
        return {
          tag: tagRecord(db, tag),
          previousName: tag.name,
          changedTicketIds: [],
          changedPlanIds: [],
        };
      }
      const holder = readTags(db).find((t) => t.id !== tag.id && sameName(t.name, newName));
      if (holder !== undefined) throw tagNameTaken(holder.name);
      db.run("UPDATE tag SET name = ? WHERE id = ?", [newName, tag.id]);
      const changedTicketIds = editTaggedTickets(db, tag.id, now, random);
      const changedPlanIds = renameInPlanFilters(db, "tag", tag.name, newName, random);
      return {
        tag: tagRecord(db, { id: tag.id, name: newName }),
        previousName: tag.name,
        changedTicketIds,
        changedPlanIds,
      };
    });
  } catch (error) {
    if (isUniqueTagViolation(error)) throw tagNameTaken(newName);
    throw error;
  }
}

export function deleteTag(
  db: Database,
  name: string,
  now: number,
  random?: RandomBytes,
): TagDeletion {
  return writeTransaction(db, () => {
    const tag = addressedTag(db, name);
    const deleted = tagRecord(db, tag);
    const changedTicketIds = editTaggedTickets(db, tag.id, now, random);
    db.run("DELETE FROM ticket_tag WHERE tag_id = ?", [tag.id]);
    db.run("DELETE FROM tag WHERE id = ?", [tag.id]);
    return { deleted, changedTicketIds };
  });
}
