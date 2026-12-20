import type { Database } from "bun:sqlite";
import { progressOf } from "../../core/entities/milestone.ts";
import {
  addressedPlan,
  checkPlanLanes,
  checkPlanName,
  checkPlanNameFree,
  type NewPlan,
  type PlanChange,
  type PlanContents,
  type PlanDeletion,
  type PlanRecord,
  type PlanUpdate,
  planConflict,
  planNameTaken,
} from "../../core/entities/plan.ts";
import { isStatusCategory, type StatusCategory } from "../../core/entities/status.ts";
import { storedDescription } from "../../core/entities/ticket.ts";
import { HacopaError } from "../../core/errors.ts";
import { isEtag, newEtag, type RandomBytes } from "../../core/etag.ts";
import { compareNames, foldName } from "../../core/names.ts";
import {
  checkFilterReferences,
  type FilterNode,
  type FilterReference,
  type FilterTargets,
  type FoldedTicket,
  filterMatcher,
  filterReferences,
  filterTargets,
  foldedFilterMatcher,
  missingReferences,
  parseFilter,
  storedFilter,
} from "../../core/plan/filter.ts";
import { LANE_KINDS } from "../../core/plan/lanes.ts";
import { planInput } from "../../core/plan/layout.ts";
import { writeTransaction } from "./database.ts";
import { readMilestoneRows } from "./milestones.ts";
import { readTickets } from "./tickets.ts";

interface PlanRow {
  id: number;
  name: string;
  description: string | null;
  lanes: string;
  filter: string | null;
  etag: string;
}

const SELECT_PLANS = "SELECT id, name, description, lanes, filter, etag FROM plan";

/** Every plan, sorted by name ignoring case. */
function readPlanRows(db: Database): PlanRow[] {
  const rows = db.query<PlanRow, []>(SELECT_PLANS).all();
  return rows.sort((a, b) => compareNames(a.name, b.name) || a.id - b.id);
}

/** The stored filter; one that no longer parses is a damaged database, not a refusal. */
function storedNode(row: PlanRow): FilterNode | null {
  if (row.filter === null) return null;
  try {
    return parseFilter(row.filter);
  } catch {
    throw new HacopaError("unexpected", `plan ${row.id} has a filter that does not parse`, {
      id: row.id,
    });
  }
}

type Member = FoldedTicket & { readonly category: StatusCategory };

/** What the counts and the missing references of plans read, of one moment. */
interface Members {
  readonly tickets: readonly Member[];
  readonly targets: FilterTargets;
}

function storedCategory(category: string): StatusCategory {
  if (!isStatusCategory(category)) {
    throw new HacopaError("unexpected", "a ticket has a status of unknown category");
  }
  return category;
}

function fold(value: string | null): string | null {
  return value === null ? null : foldName(value);
}

/** Every ticket as a filter reads it, folded once, with its status category. */
function readMembers(db: Database): Members {
  const tags = new Map<number, string[]>();
  const tagRows = db
    .query<{ ticket_id: number; name: string }, []>(
      "SELECT tt.ticket_id, g.name FROM ticket_tag tt JOIN tag g ON g.id = tt.tag_id",
    )
    .all();
  for (const row of tagRows) {
    const held = tags.get(row.ticket_id);
    if (held === undefined) tags.set(row.ticket_id, [foldName(row.name)]);
    else held.push(foldName(row.name));
  }
  const rows = db
    .query<
      {
        id: number;
        title: string;
        assignee: string | null;
        milestone: string | null;
        category: string;
      },
      []
    >(
      `SELECT t.id, t.title, t.assignee, m.name AS milestone, s.category FROM ticket t
       JOIN status s ON s.id = t.status_id LEFT JOIN milestone m ON m.id = t.milestone_id`,
    )
    .all();
  const tickets = rows.map((row) => ({
    id: row.id,
    title: foldName(row.title),
    milestone: fold(row.milestone),
    assignee: fold(row.assignee),
    tags: tags.get(row.id) ?? [],
    category: storedCategory(row.category),
  }));
  return {
    tickets,
    targets: {
      ids: new Set(tickets.map((ticket) => ticket.id)),
      titles: new Set(tickets.map((ticket) => ticket.title)),
      milestones: new Set(readMilestoneRows(db).map((m) => foldName(m.name))),
    },
  };
}

/** The record in the key order its JSON shows. */
function planRecord(
  row: PlanRow,
  missing: readonly FilterReference[],
  progress: { tickets: number; complete: number },
): PlanRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    lanes: checkStoredLanes(row),
    filter: row.filter,
    missing,
    tickets: progress.tickets,
    complete: progress.complete,
    etag: row.etag,
  };
}

function toPlan(row: PlanRow, members: Members): PlanRecord {
  const node = storedNode(row);
  const holds = foldedFilterMatcher(node);
  let tickets = 0;
  let complete = 0;
  for (const ticket of members.tickets) {
    if (!holds(ticket)) continue;
    tickets++;
    if (ticket.category === "complete") complete++;
  }
  return planRecord(row, missingReferences(node, members.targets), { tickets, complete });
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
  return toPlan(row, readMembers(db));
}

function readPlanById(db: Database, id: number): PlanRecord {
  const row = db.query<PlanRow, [number]>(`${SELECT_PLANS} WHERE id = ?`).get(id);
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

function checkIfEtag(ifEtag: string | undefined): void {
  if (ifEtag !== undefined && !isEtag(ifEtag)) {
    throw new HacopaError("validation", "an etag is 6 letters or digits", { rule: "etag" });
  }
}

/** A filter as a write gives it: its text, or null for none, and what it parses to. */
interface GivenFilter {
  readonly text: string | null;
  readonly node: FilterNode | null;
}

function givenFilter(filter: string | null | undefined): GivenFilter {
  const text = storedFilter(filter);
  return { text, node: text === null ? null : parseFilter(text) };
}

/** Looks up what the filter names in this transaction; see `checkFilterReferences`. */
function checkReferences(db: Database, given: GivenFilter, previous: FilterNode | null): void {
  if (given.text === null || filterReferences(given.node).length === 0) return;
  const tickets = db.query<{ id: number; title: string }, []>("SELECT id, title FROM ticket").all();
  const targets = filterTargets(tickets, readMilestoneRows(db));
  checkFilterReferences(given.text, given.node, targets, previous);
}

export function listPlans(db: Database): PlanRecord[] {
  return db.transaction(() => {
    const members = readMembers(db);
    return readPlanRows(db).map((row) => toPlan(row, members));
  })();
}

/** The plan with the tickets its layout draws, read at one moment. */
export function getPlan(db: Database, id: number): PlanContents {
  return db.transaction(() => {
    const row = addressedPlan(readPlanRows(db), id);
    const node = storedNode(row);
    const tickets = readTickets(db);
    const input = planInput(filterMatcher(node), tickets, LANE_KINDS[checkStoredLanes(row)]);
    const held = input.tickets.filter((ticket) => !input.outside.has(ticket.id));
    const missing = missingReferences(node, filterTargets(tickets, readMilestoneRows(db)));
    const plan = planRecord(row, missing, progressOf(held));
    return { plan, tickets: input.tickets, outside: input.outside };
  })();
}

export function createPlan(db: Database, plan: NewPlan, random?: RandomBytes): PlanRecord {
  checkPlanName(plan.name);
  const lanes = checkPlanLanes(plan.lanes ?? "none");
  const filter = givenFilter(plan.filter);
  return writeName(db, plan.name, () => {
    checkPlanNameFree(plan.name, readPlanRows(db));
    checkReferences(db, filter, null);
    const row = db
      .query<{ id: number }, [string, string | null, string, string | null, string]>(
        `INSERT INTO plan (name, description, lanes, filter, etag) VALUES (?, ?, ?, ?, ?)
         RETURNING id`,
      )
      .get(
        plan.name,
        storedDescription(plan.description),
        lanes,
        filter.text,
        newEtag(undefined, random),
      );
    if (row === null) throw new HacopaError("unexpected", "a new plan got no id");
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
  id: number,
  change: PlanChange,
  ifEtag?: string,
  random?: RandomBytes,
): PlanUpdate {
  if (change.name !== undefined) checkPlanName(change.name);
  const lanes = change.lanes === undefined ? undefined : checkPlanLanes(change.lanes);
  const description =
    change.description === undefined ? undefined : storedDescription(change.description);
  const filter = change.filter === undefined ? undefined : givenFilter(change.filter);
  checkIfEtag(ifEtag);
  const work = () => {
    const rows = readPlanRows(db);
    const plan = addressedPlan(rows, id);
    const expected = ifEtag ?? plan.etag;
    if (expected !== plan.etag) throw planConflict(plan, expected, plan.etag);
    const newName = change.name ?? plan.name;
    const newLanes = lanes ?? plan.lanes;
    const newDescription = description === undefined ? plan.description : description;
    const newFilter = filter === undefined ? plan.filter : filter.text;
    if (newName !== plan.name) checkPlanNameFree(newName, rows, plan.id);
    if (filter !== undefined && newFilter !== plan.filter) {
      checkReferences(db, filter, storedNode(plan));
    }
    const same =
      newName === plan.name &&
      newDescription === plan.description &&
      newLanes === plan.lanes &&
      newFilter === plan.filter;
    if (same) {
      return { plan: readPlan(db, plan), previousName: plan.name };
    }
    const updated = db.run(
      `UPDATE plan SET name = ?, description = ?, lanes = ?, filter = ?, etag = ?
       WHERE id = ? AND etag = ?`,
      [newName, newDescription, newLanes, newFilter, newEtag(plan.etag, random), plan.id, expected],
    );
    if (updated.changes === 0) throw planConflict(plan, expected, plan.etag);
    return { plan: readPlanById(db, plan.id), previousName: plan.name };
  };
  return change.name === undefined ? writeTransaction(db, work) : writeName(db, change.name, work);
}

export function deletePlan(db: Database, id: number): PlanDeletion {
  return writeTransaction(db, () => {
    const deleted = readPlan(db, addressedPlan(readPlanRows(db), id));
    db.run("DELETE FROM plan WHERE id = ?", [deleted.id]);
    return { deleted };
  });
}
