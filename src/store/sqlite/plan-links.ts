import type { Database } from "bun:sqlite";
import { renamedInFilter } from "../../core/plan/filter.ts";
import { newEtag, type RandomBytes } from "../../core/ticket.ts";

/**
 * Rewrites every plan filter that names the milestone or tag by its old name to name it by the new
 * one, each such plan getting a new etag, in the caller's transaction. Returns the plans, by id.
 */
export function renameInPlanFilters(
  db: Database,
  field: "milestone" | "tag",
  from: string,
  to: string,
  random?: RandomBytes,
): number[] {
  const plans = db
    .query<{ id: number; filter: string; etag: string }, []>(
      "SELECT id, filter, etag FROM plan WHERE filter IS NOT NULL ORDER BY id",
    )
    .all();
  const edit = db.query("UPDATE plan SET filter = ?, etag = ? WHERE id = ?");
  const changed: number[] = [];
  for (const plan of plans) {
    const filter = renamedInFilter(plan.filter, field, from, to);
    if (filter === plan.filter) continue;
    edit.run(filter, newEtag(plan.etag, random), plan.id);
    changed.push(plan.id);
  }
  return changed;
}
