import type { Database } from "bun:sqlite";
import { newEtag, type RandomBytes } from "../../core/ticket.ts";

// A plan's lists name tickets and milestones by id, with no cascade on those keys, so a write that
// changes what a list shows, or deletes what it names, goes through here in its own transaction.

const LINKS = {
  ticket: { table: "plan_ticket", column: "ticket_id" },
  milestone: { table: "plan_milestone", column: "milestone_id" },
} as const;

/**
 * Gives every plan whose lists name the ticket or milestone a new etag, and with `remove` takes it
 * out of those lists. Returns the plans, by id.
 */
export function editPlansListing(
  db: Database,
  kind: keyof typeof LINKS,
  id: number,
  remove: boolean,
  random?: RandomBytes,
): number[] {
  const { table, column } = LINKS[kind];
  const plans = db
    .query<{ id: number; etag: string }, [number]>(
      `SELECT id, etag FROM plan WHERE id IN (SELECT plan_id FROM ${table} WHERE ${column} = ?)
       ORDER BY id`,
    )
    .all(id);
  const edit = db.query("UPDATE plan SET etag = ? WHERE id = ?");
  for (const plan of plans) edit.run(newEtag(plan.etag, random), plan.id);
  if (remove) db.run(`DELETE FROM ${table} WHERE ${column} = ?`, [id]);
  return plans.map((plan) => plan.id);
}
