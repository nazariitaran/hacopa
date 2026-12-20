import type { Database } from "bun:sqlite";
import { isStatusCategory, type StatusRecord } from "../../core/entities/status.ts";
import { HacopaError } from "../../core/errors.ts";

interface StatusRow {
  id: number;
  name: string;
  category: string;
  position: number;
  is_starting: number;
  is_fixed: number;
}

function toStatus(row: StatusRow): StatusRecord {
  if (!isStatusCategory(row.category)) {
    throw new HacopaError("unexpected", `status ${row.id} has an unknown category`, { id: row.id });
  }
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    position: row.position,
    isStarting: row.is_starting === 1,
    isFixed: row.is_fixed === 1,
  };
}

/** Every status, in order. */
export function readStatuses(db: Database): StatusRecord[] {
  return db
    .query<StatusRow, []>(
      "SELECT id, name, category, position, is_starting, is_fixed FROM status ORDER BY position, id",
    )
    .all()
    .map(toStatus);
}
