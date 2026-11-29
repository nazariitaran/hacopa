import type { Database } from "bun:sqlite";
import { HacopaError } from "../../core/errors.ts";
import { namedMilestone, progressOf } from "../../core/milestone.ts";
import { compareNames } from "../../core/names.ts";
import { LANE_KINDS } from "../../core/plan/lanes.ts";
import { planInput } from "../../core/plan/layout.ts";
import {
  addressedPlan,
  checkPlanLanes,
  checkPlanName,
  checkPlanNameFree,
  checkPlanOverlap,
  type NewPlan,
  type PlanChange,
  type PlanContents,
  type PlanDeletion,
  type PlanFilter,
  type PlanFilters,
  type PlanRecord,
  type PlanRename,
  planConflict,
  planNameTaken,
  planProgress,
  type TicketCount,
} from "../../core/plan/record.ts";
import { unknownTicket } from "../../core/rank.ts";
import { isStatusCategory, type StatusCategory } from "../../core/status.ts";
import {
  isEtag,
  isTicketId,
  newEtag,
  type RandomBytes,
  storedDescription,
} from "../../core/ticket.ts";
import { writeTransaction } from "./database.ts";
import { readMilestoneRows } from "./milestones.ts";
import { readStatuses } from "./status-rows.ts";
import { readTickets } from "./tickets.ts";

interface PlanRow {
  id: number;
  name: string;
  description: string | null;
  lanes: string;
  etag: string;
}

interface MilestoneRef {
  readonly id: number;
  readonly name: string;
}

/** One side of a plan's lists as stored: ticket ids in id order, milestones in milestone order. */
interface StoredSide {
  readonly tickets: readonly number[];
  readonly milestones: readonly MilestoneRef[];
}

interface StoredLists {
  readonly include: StoredSide;
  readonly exclude: StoredSide;
}

type Side = keyof StoredLists;
const SIDES: readonly Side[] = ["include", "exclude"];

/** What membership and the counts read of a ticket. */
interface Member {
  readonly id: number;
  readonly milestone: string | null;
  readonly category: StatusCategory;
}

/** Every plan, sorted by name ignoring case. */
function readPlanRows(db: Database): PlanRow[] {
  const rows = db.query<PlanRow, []>("SELECT id, name, description, lanes, etag FROM plan").all();
  return rows.sort((a, b) => compareNames(a.name, b.name) || a.id - b.id);
}

interface SideRows {
  tickets: number[];
  milestones: MilestoneRef[];
}

function emptyLists(): { include: SideRows; exclude: SideRows } {
  return { include: { tickets: [], milestones: [] }, exclude: { tickets: [], milestones: [] } };
}

/** Each plan's lists, by plan id; a plan with empty lists has no entry. */
function readLists(db: Database, id?: number): Map<number, StoredLists> {
  const where = id === undefined ? "" : "WHERE plan_id = ?";
  const params = id === undefined ? [] : [id];
  const lists = new Map<number, ReturnType<typeof emptyLists>>();
  const of = (plan: number) => {
    let found = lists.get(plan);
    if (found === undefined) {
      found = emptyLists();
      lists.set(plan, found);
    }
    return found;
  };
  const tickets = db
    .query<{ plan_id: number; ticket_id: number; included: number }, number[]>(
      `SELECT plan_id, ticket_id, included FROM plan_ticket ${where} ORDER BY plan_id, ticket_id`,
    )
    .all(...params);
  for (const row of tickets) {
    of(row.plan_id)[row.included === 1 ? "include" : "exclude"].tickets.push(row.ticket_id);
  }
  const milestones = db
    .query<{ plan_id: number; id: number; name: string; included: number }, number[]>(
      `SELECT pm.plan_id, m.id, m.name, pm.included FROM plan_milestone pm
       JOIN milestone m ON m.id = pm.milestone_id ${where}
       ORDER BY pm.plan_id, m.position, m.id`,
    )
    .all(...params);
  for (const row of milestones) {
    of(row.plan_id)[row.included === 1 ? "include" : "exclude"].milestones.push({
      id: row.id,
      name: row.name,
    });
  }
  return lists;
}

function filtersOf(lists: StoredLists): PlanFilters {
  const side = (stored: StoredSide): PlanFilter => ({
    tickets: stored.tickets,
    milestones: stored.milestones.map((m) => m.name),
  });
  return { include: side(lists.include), exclude: side(lists.exclude) };
}

/** What the counts of plans read: the tickets counted by milestone and category, and listed ones. */
interface Members {
  readonly counts: readonly TicketCount[];
  readonly listed: ReadonlyMap<number, Member>;
}

function storedCategory(category: string): StatusCategory {
  if (!isStatusCategory(category)) {
    throw new HacopaError("unexpected", "a ticket has a status of unknown category");
  }
  return category;
}

/** The members of every plan, or with `plan` of that plan, as `planProgress` counts them. */
function readMembers(db: Database, plan?: number): Members {
  // Counted in code: SQLite's GROUP BY over every ticket takes several times as long.
  const pairs = new Map<string, { milestone: number | null; status: number; tickets: number }>();
  const tickets = db
    .query<{ milestone: number | null; status: number }, []>(
      "SELECT milestone_id AS milestone, status_id AS status FROM ticket",
    )
    .all();
  for (const ticket of tickets) {
    const key = `${ticket.milestone}/${ticket.status}`;
    const pair = pairs.get(key);
    if (pair === undefined) pairs.set(key, { ...ticket, tickets: 1 });
    else pair.tickets++;
  }
  const categories = new Map(readStatuses(db).map((s) => [s.id, s.category]));
  const names = new Map(readMilestoneRows(db).map((m) => [m.id, m.name]));
  const counts = [...pairs.values()].map((pair) => ({
    milestone: pair.milestone === null ? null : (names.get(pair.milestone) ?? null),
    category: storedCategory(categories.get(pair.status) ?? ""),
    tickets: pair.tickets,
  }));
  const where = plan === undefined ? "" : "WHERE pt.plan_id = ?";
  const listed = db
    .query<{ id: number; milestone: string | null; category: string }, number[]>(
      `SELECT DISTINCT t.id, m.name AS milestone, s.category FROM plan_ticket pt
       JOIN ticket t ON t.id = pt.ticket_id JOIN status s ON s.id = t.status_id
       LEFT JOIN milestone m ON m.id = t.milestone_id ${where}`,
    )
    .all(...(plan === undefined ? [] : [plan]));
  return {
    counts,
    listed: new Map(
      listed.map((row) => [
        row.id,
        { id: row.id, milestone: row.milestone, category: storedCategory(row.category) },
      ]),
    ),
  };
}

/** The record in the key order its JSON shows. */
function planRecord(
  row: PlanRow,
  filters: PlanFilters,
  progress: { tickets: number; complete: number },
): PlanRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    lanes: checkStoredLanes(row),
    include: filters.include,
    exclude: filters.exclude,
    tickets: progress.tickets,
    complete: progress.complete,
    etag: row.etag,
  };
}

function toPlan(row: PlanRow, lists: StoredLists | undefined, members: Members): PlanRecord {
  const filters = filtersOf(lists ?? emptyLists());
  return planRecord(row, filters, planProgress(filters, members.counts, members.listed));
}

function checkStoredLanes(row: PlanRow) {
  try {
    return checkPlanLanes(row.lanes);
  } catch {
    throw new HacopaError("unexpected", `plan ${row.id} has lanes of an unknown kind`, {
      id: row.id,
    });
  }
}

function readPlan(db: Database, row: PlanRow): PlanRecord {
  return toPlan(row, readLists(db, row.id).get(row.id), readMembers(db, row.id));
}

function readPlanById(db: Database, id: number): PlanRecord {
  const row = db
    .query<PlanRow, [number]>("SELECT id, name, description, lanes, etag FROM plan WHERE id = ?")
    .get(id);
  if (row === null) throw new HacopaError("unexpected", `plan ${id} is gone`, { id });
  return readPlan(db, row);
}

function isUniquePlanViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    error.code === "SQLITE_CONSTRAINT_UNIQUE" &&
    error.message.includes("plan.name")
  );
}

/** Runs a write that sets a plan name. The unique index backs up the check in code. */
function writeName<T>(db: Database, name: string, work: () => T): T {
  try {
    return writeTransaction(db, work);
  } catch (error) {
    if (isUniquePlanViolation(error)) throw planNameTaken(name);
    throw error;
  }
}

/** The ids, each a ticket of this transaction's moment, in id order. */
function namedTickets(db: Database, ids: readonly number[]): number[] {
  const exists = db.query<{ id: number }, [number]>("SELECT id FROM ticket WHERE id = ?");
  const sorted = [...new Set(ids)].sort((a, b) => a - b);
  for (const id of sorted) {
    if (!isTicketId(id) || exists.get(id) === null) throw unknownTicket(id);
  }
  return sorted;
}

/** The milestones the names give, looked up in this transaction, in milestone order. */
function namedMilestones(
  milestones: ReturnType<typeof readMilestoneRows>,
  names: readonly string[],
): MilestoneRef[] {
  const ids = new Set(names.map((name) => namedMilestone(milestones, name).id));
  return milestones.filter((m) => ids.has(m.id)).map(({ id, name }) => ({ id, name }));
}

/**
 * The lists after a write: each list the write gives, its tickets and milestones looked up in this
 * transaction, replaces the stored one. The overlap is judged on the result, kept lists included.
 */
function changedLists(
  db: Database,
  stored: StoredLists,
  change: Pick<PlanChange, "include" | "exclude">,
): StoredLists {
  const milestones = SIDES.some((name) => change[name]?.milestones !== undefined)
    ? readMilestoneRows(db)
    : [];
  const side = (name: Side): StoredSide => {
    const given = change[name];
    const kept = stored[name];
    return {
      tickets: given?.tickets === undefined ? kept.tickets : namedTickets(db, given.tickets),
      milestones:
        given?.milestones === undefined
          ? kept.milestones
          : namedMilestones(milestones, given.milestones),
    };
  };
  const lists = { include: side("include"), exclude: side("exclude") };
  checkPlanOverlap(filtersOf(lists));
  return lists;
}

function sameIds(a: readonly { id: number }[] | readonly number[], b: typeof a): boolean {
  const ids = (list: typeof a) => list.map((each) => (typeof each === "number" ? each : each.id));
  const [x, y] = [ids(a), ids(b)];
  return x.length === y.length && x.every((id, n) => id === y[n]);
}

function sameLists(a: StoredLists, b: StoredLists): boolean {
  return SIDES.every(
    (side) =>
      sameIds(a[side].tickets, b[side].tickets) && sameIds(a[side].milestones, b[side].milestones),
  );
}

/** Replaces the plan's rows of every list that differs from the stored one. */
function writeLists(db: Database, plan: number, stored: StoredLists, lists: StoredLists): void {
  const ticketsChanged = SIDES.some((s) => !sameIds(stored[s].tickets, lists[s].tickets));
  const milestonesChanged = SIDES.some((s) => !sameIds(stored[s].milestones, lists[s].milestones));
  if (ticketsChanged) {
    db.run("DELETE FROM plan_ticket WHERE plan_id = ?", [plan]);
    const insert = db.query(
      "INSERT INTO plan_ticket (plan_id, ticket_id, included) VALUES (?, ?, ?)",
    );
    for (const side of SIDES) {
      for (const id of lists[side].tickets) insert.run(plan, id, side === "include" ? 1 : 0);
    }
  }
  if (milestonesChanged) {
    db.run("DELETE FROM plan_milestone WHERE plan_id = ?", [plan]);
    const insert = db.query(
      "INSERT INTO plan_milestone (plan_id, milestone_id, included) VALUES (?, ?, ?)",
    );
    for (const side of SIDES) {
      for (const m of lists[side].milestones) insert.run(plan, m.id, side === "include" ? 1 : 0);
    }
  }
}

function checkIfEtag(ifEtag: string | undefined): void {
  if (ifEtag !== undefined && !isEtag(ifEtag)) {
    throw new HacopaError("validation", "an etag is 6 letters or digits", { rule: "etag" });
  }
}

export function listPlans(db: Database): PlanRecord[] {
  return db.transaction(() => {
    const lists = readLists(db);
    const members = readMembers(db);
    return readPlanRows(db).map((row) => toPlan(row, lists.get(row.id), members));
  })();
}

/** The plan with the tickets its layout draws, read at one moment. */
export function getPlan(db: Database, name: string): PlanContents {
  return db.transaction(() => {
    const row = addressedPlan(readPlanRows(db), name);
    const filters = filtersOf(readLists(db, row.id).get(row.id) ?? emptyLists());
    const input = planInput(filters, readTickets(db), LANE_KINDS[checkStoredLanes(row)]);
    const held = input.tickets.filter((ticket) => !input.outside.has(ticket.id));
    const plan = planRecord(row, filters, progressOf(held));
    return { plan, tickets: input.tickets, outside: input.outside };
  })();
}

export function createPlan(db: Database, plan: NewPlan, random?: RandomBytes): PlanRecord {
  checkPlanName(plan.name);
  const lanes = checkPlanLanes(plan.lanes ?? "none");
  return writeName(db, plan.name, () => {
    checkPlanNameFree(plan.name, readPlanRows(db));
    const lists = changedLists(db, emptyLists(), {
      include: { tickets: [], milestones: [], ...plan.include },
      exclude: { tickets: [], milestones: [], ...plan.exclude },
    });
    const row = db
      .query<{ id: number }, [string, string | null, string, string]>(
        "INSERT INTO plan (name, description, lanes, etag) VALUES (?, ?, ?, ?) RETURNING id",
      )
      .get(plan.name, storedDescription(plan.description), lanes, newEtag(undefined, random));
    if (row === null) throw new HacopaError("unexpected", "a new plan got no id");
    writeLists(db, row.id, emptyLists(), lists);
    return readPlanById(db, row.id);
  });
}

/**
 * Sets what `change` gives in one transaction. `ifEtag` is checked first, so a stale write is
 * `conflict` before any other refusal, and when nothing would change too. A change that leaves the
 * plan as stored writes nothing; any other gives it a new etag in the `UPDATE` that checks the etag
 * the change was based on: `ifEtag` when given, else the one read in this transaction.
 */
export function updatePlan(
  db: Database,
  name: string,
  change: PlanChange,
  ifEtag?: string,
  random?: RandomBytes,
): PlanRename {
  if (change.name !== undefined) checkPlanName(change.name);
  const lanes = change.lanes === undefined ? undefined : checkPlanLanes(change.lanes);
  const description =
    change.description === undefined ? undefined : storedDescription(change.description);
  checkIfEtag(ifEtag);
  const work = () => {
    const rows = readPlanRows(db);
    const plan = addressedPlan(rows, name);
    const expected = ifEtag ?? plan.etag;
    if (expected !== plan.etag) throw planConflict(plan, expected, plan.etag);
    const newName = change.name ?? plan.name;
    const newLanes = lanes ?? plan.lanes;
    const newDescription = description === undefined ? plan.description : description;
    if (newName !== plan.name) checkPlanNameFree(newName, rows, plan.id);
    const stored = readLists(db, plan.id).get(plan.id) ?? emptyLists();
    const lists = changedLists(db, stored, change);
    const same =
      newName === plan.name &&
      newDescription === plan.description &&
      newLanes === plan.lanes &&
      sameLists(stored, lists);
    if (same) {
      return { plan: readPlan(db, plan), previousName: plan.name };
    }
    const updated = db.run(
      "UPDATE plan SET name = ?, description = ?, lanes = ?, etag = ? WHERE id = ? AND etag = ?",
      [newName, newDescription, newLanes, newEtag(plan.etag, random), plan.id, expected],
    );
    if (updated.changes === 0) throw planConflict(plan, expected, plan.etag);
    writeLists(db, plan.id, stored, lists);
    return { plan: readPlanById(db, plan.id), previousName: plan.name };
  };
  return change.name === undefined ? writeTransaction(db, work) : writeName(db, change.name, work);
}

/** Deletes the plan; its list rows go with it. */
export function deletePlan(db: Database, name: string): PlanDeletion {
  return writeTransaction(db, () => {
    const deleted = readPlan(db, addressedPlan(readPlanRows(db), name));
    db.run("DELETE FROM plan WHERE id = ?", [deleted.id]);
    return { deleted };
  });
}
