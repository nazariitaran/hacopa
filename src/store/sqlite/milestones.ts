import type { Database } from "bun:sqlite";
import { HacopaError } from "../../core/errors.ts";
import {
  addressedMilestone,
  checkMilestoneName,
  checkMilestoneNameFree,
  checkOtherMilestone,
  type MilestoneChange,
  type MilestoneDeletion,
  type MilestonePlace,
  type MilestoneRecord,
  type MilestoneRename,
  milestoneConflict,
  milestoneNameTaken,
  namedMilestone,
  progressOf,
  reorderedMilestoneIds,
  storedMilestoneDate,
} from "../../core/milestone.ts";
import { isStatusCategory, type StatusCategory } from "../../core/status.ts";
import { isEtag, newEtag, type RandomBytes, storedDescription } from "../../core/ticket.ts";
import { writeTransaction } from "./database.ts";
import { editPlansListing } from "./plan-links.ts";

export interface MilestoneRow {
  id: number;
  name: string;
  description: string | null;
  position: number;
  date: string | null;
  etag: string;
}

/** Every milestone without its counts, in order. */
export function readMilestoneRows(db: Database): MilestoneRow[] {
  return db
    .query<MilestoneRow, []>(
      "SELECT id, name, description, position, date, etag FROM milestone ORDER BY position, id",
    )
    .all();
}

type Categorised = { readonly category: StatusCategory };

/** The status category of each ticket in a milestone, by milestone id. */
function categoriesByMilestone(db: Database, id?: number): Map<number, Categorised[]> {
  const where = id === undefined ? "IS NOT NULL" : "= ?";
  const sql = `SELECT t.milestone_id AS milestone, s.category FROM ticket t
    JOIN status s ON s.id = t.status_id WHERE t.milestone_id ${where}`;
  const rows = db
    .query<{ milestone: number; category: string }, number[]>(sql)
    .all(...(id === undefined ? [] : [id]));
  const groups = new Map<number, Categorised[]>();
  for (const row of rows) {
    if (!isStatusCategory(row.category)) {
      throw new HacopaError("unexpected", "a ticket has a status of unknown category");
    }
    const ticket = { category: row.category };
    const group = groups.get(row.milestone);
    if (group === undefined) groups.set(row.milestone, [ticket]);
    else group.push(ticket);
  }
  return groups;
}

function toMilestone(row: MilestoneRow, categories: Map<number, Categorised[]>): MilestoneRecord {
  const progress = progressOf(categories.get(row.id) ?? []);
  const { id, name, description, date, position, etag } = row;
  return { id, name, description, date, position, ...progress, etag };
}

function milestoneRecord(db: Database, row: MilestoneRow): MilestoneRecord {
  return toMilestone(row, categoriesByMilestone(db, row.id));
}

function readMilestone(db: Database, id: number): MilestoneRecord {
  const row = readMilestoneRows(db).find((m) => m.id === id);
  if (row === undefined) throw new HacopaError("unexpected", `milestone ${id} is gone`, { id });
  return milestoneRecord(db, row);
}

function readMilestones(db: Database): MilestoneRecord[] {
  const categories = categoriesByMilestone(db);
  return readMilestoneRows(db).map((row) => toMilestone(row, categories));
}

/** Gives the milestones the positions 0 to n - 1 in the order of `ids`. */
function renumber(db: Database, ids: readonly number[]): void {
  const update = db.query("UPDATE milestone SET position = ? WHERE id = ? AND position <> ?");
  ids.forEach((id, position) => {
    update.run(position, id, position);
  });
}

function isUniqueMilestoneViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    error.code === "SQLITE_CONSTRAINT_UNIQUE" &&
    error.message.includes("milestone.name")
  );
}

/** Runs a write that sets a milestone name. The unique index backs up the check in code. */
function writeName<T>(db: Database, name: string, work: () => T): T {
  try {
    return writeTransaction(db, work);
  } catch (error) {
    if (isUniqueMilestoneViolation(error)) throw milestoneNameTaken(name);
    throw error;
  }
}

/**
 * The tickets in the milestone get a new etag and update time, since their `milestone` changes.
 * With `clear`, they also leave it.
 */
function editMilestoneTickets(
  db: Database,
  milestoneId: number,
  now: number,
  clear: boolean,
  random?: RandomBytes,
): number[] {
  const tickets = db
    .query<{ id: number; etag: string }, [number]>(
      "SELECT id, etag FROM ticket WHERE milestone_id = ? ORDER BY id",
    )
    .all(milestoneId);
  const edit = db.query(
    `UPDATE ticket SET ${clear ? "milestone_id = NULL, " : ""}etag = ?,
     updated = max(?, updated + 1) WHERE id = ?`,
  );
  for (const ticket of tickets) edit.run(newEtag(ticket.etag, random), now, ticket.id);
  return tickets.map((t) => t.id);
}

export function listMilestones(db: Database): MilestoneRecord[] {
  return db.transaction(() => readMilestones(db))();
}

export function getMilestone(db: Database, name: string): MilestoneRecord {
  return db.transaction(() =>
    milestoneRecord(db, addressedMilestone(readMilestoneRows(db), name)),
  )();
}

export function createMilestone(
  db: Database,
  name: string,
  date: string | null | undefined,
  description: string | null | undefined,
  random?: RandomBytes,
): MilestoneRecord {
  checkMilestoneName(name);
  const stored = storedMilestoneDate(date);
  return writeName(db, name, () => {
    const rows = readMilestoneRows(db);
    checkMilestoneNameFree(name, rows);
    const position = Math.max(-1, ...rows.map((m) => m.position)) + 1;
    const row = db
      .query<{ id: number }, [string, string | null, number, string | null, string]>(
        `INSERT INTO milestone (name, description, position, date, etag) VALUES (?, ?, ?, ?, ?)
         RETURNING id`,
      )
      .get(name, storedDescription(description), position, stored, newEtag(undefined, random));
    if (row === null) throw new HacopaError("unexpected", "a new milestone got no id");
    return readMilestone(db, row.id);
  });
}

/**
 * Sets the fields `change` gives, in one transaction. A change that leaves them as stored writes
 * nothing; any other gives the milestone a new etag, in one statement that checks the etag the
 * change was based on: `ifEtag` when given, else the one read in this transaction. `ifEtag` is
 * checked first, so a stale write is `conflict` before any other refusal, and when nothing is
 * written too. A new name, a change of case included, is an edit of every
 * ticket in the milestone and gives every plan whose lists name it a new etag.
 */
export function updateMilestone(
  db: Database,
  name: string,
  change: MilestoneChange,
  now: number,
  ifEtag?: string,
  random?: RandomBytes,
): MilestoneRename {
  if (change.name !== undefined) checkMilestoneName(change.name);
  const date = change.date === undefined ? undefined : storedMilestoneDate(change.date);
  const description =
    change.description === undefined ? undefined : storedDescription(change.description);
  if (ifEtag !== undefined && !isEtag(ifEtag)) {
    throw new HacopaError("validation", "an etag is 6 letters or digits", { rule: "etag" });
  }
  const work = () => {
    const rows = readMilestoneRows(db);
    const milestone = addressedMilestone(rows, name);
    const expected = ifEtag ?? milestone.etag;
    const newName = change.name ?? milestone.name;
    const renamed = newName !== milestone.name;
    const newDate = date === undefined ? milestone.date : date;
    const newDescription = description === undefined ? milestone.description : description;
    // Before the name check, so a stale write is a conflict whatever name it would take.
    if (expected !== milestone.etag) throw milestoneConflict(milestone, expected, milestone.etag);
    if (!renamed && newDate === milestone.date && newDescription === milestone.description) {
      return {
        milestone: milestoneRecord(db, milestone),
        previousName: milestone.name,
        changedTicketIds: [],
        changedPlanIds: [],
      };
    }
    if (renamed) checkMilestoneNameFree(newName, rows, milestone.id);
    const updated = db.run(
      "UPDATE milestone SET name = ?, description = ?, date = ?, etag = ? WHERE id = ? AND etag = ?",
      [newName, newDescription, newDate, newEtag(milestone.etag, random), milestone.id, expected],
    );
    if (updated.changes === 0) throw milestoneConflict(milestone, expected, milestone.etag);
    const changedTicketIds = renamed
      ? editMilestoneTickets(db, milestone.id, now, false, random)
      : [];
    const changedPlanIds = renamed
      ? editPlansListing(db, "milestone", milestone.id, false, random)
      : [];
    return {
      milestone: readMilestone(db, milestone.id),
      previousName: milestone.name,
      changedTicketIds,
      changedPlanIds,
    };
  };
  return change.name === undefined ? writeTransaction(db, work) : writeName(db, change.name, work);
}

export function moveMilestone(
  db: Database,
  name: string,
  place: MilestonePlace,
  anchor: string,
): MilestoneRecord[] {
  return writeTransaction(db, () => {
    const rows = readMilestoneRows(db);
    const moving = addressedMilestone(rows, name);
    const other = namedMilestone(rows, anchor);
    checkOtherMilestone(moving, other);
    renumber(db, reorderedMilestoneIds(rows, moving.id, place, other.id));
    return readMilestones(db);
  });
}

/**
 * Clears the milestone from its tickets, each an edit, and from the lists of the plans that name it,
 * each getting a new etag, then deletes it.
 */
export function deleteMilestone(
  db: Database,
  name: string,
  now: number,
  random?: RandomBytes,
): MilestoneDeletion {
  return writeTransaction(db, () => {
    const deleted = milestoneRecord(db, addressedMilestone(readMilestoneRows(db), name));
    const changedTicketIds = editMilestoneTickets(db, deleted.id, now, true, random);
    const changedPlanIds = editPlansListing(db, "milestone", deleted.id, true, random);
    db.run("DELETE FROM milestone WHERE id = ?", [deleted.id]);
    renumber(
      db,
      readMilestoneRows(db).map((m) => m.id),
    );
    return { deleted, changedTicketIds, changedPlanIds };
  });
}
