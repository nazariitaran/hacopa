import type { Database, SQLQueryBindings } from "bun:sqlite";
import {
  changedDependencies,
  changesBlocks,
  changesDependencies,
  checkBlocks,
  checkDependencies,
  type DependencyGraph,
  dependencySet,
  withBlocks,
} from "../../core/dependencies.ts";
import { HacopaError } from "../../core/errors.ts";
import { namedMilestone } from "../../core/milestone.ts";
import { compareNames, sameName } from "../../core/names.ts";
import {
  evenRanks,
  MAX_RANK_LENGTH,
  placeAnchor,
  rankAfter,
  rankBetween,
  type TicketPlace,
  unknownTicket,
} from "../../core/rank.ts";
import { isStatusCategory, namedStatus } from "../../core/status.ts";
import {
  changedTags,
  checkCategoryFilter,
  checkNewTicket,
  checkTicketChange,
  givenMilestone,
  isEtag,
  isoTime,
  isTicketId,
  matchingTickets,
  type NewTicket,
  newEtag,
  type RandomBytes,
  storedAssignee,
  storedDescription,
  type TicketChange,
  type TicketDeletion,
  type TicketFilter,
  type TicketRecord,
  tagSet,
  ticketConflict,
  ticketNotFound,
} from "../../core/ticket.ts";
import { deleteUnusedTags, writeTransaction } from "./database.ts";
import { readMilestoneRows } from "./milestones.ts";
import { editPlansListing } from "./plan-links.ts";
import { readStatuses } from "./status-rows.ts";
import { readTags } from "./tags.ts";

interface TicketRow {
  id: number;
  title: string;
  description: string | null;
  status: string;
  category: string;
  assignee: string | null;
  milestone: string | null;
  created: number;
  updated: number;
  etag: string;
}

const SELECT_TICKETS = `SELECT t.id, t.title, t.description, s.name AS status, s.category,
  t.assignee, m.name AS milestone, t.created, t.updated, t.etag
  FROM ticket t JOIN status s ON s.id = t.status_id LEFT JOIN milestone m ON m.id = t.milestone_id`;

/** Groups `[ticket id, value]` rows by ticket. */
function grouped<T>(rows: readonly { ticket_id: number; value: T }[]): Map<number, T[]> {
  const groups = new Map<number, T[]>();
  for (const row of rows) {
    const group = groups.get(row.ticket_id);
    if (group === undefined) groups.set(row.ticket_id, [row.value]);
    else group.push(row.value);
  }
  return groups;
}

const SELECT_TAGS = `SELECT tt.ticket_id, g.name AS value
  FROM ticket_tag tt JOIN tag g ON g.id = tt.tag_id`;
const SELECT_DEPENDENCIES = "SELECT ticket_id, depends_on_id AS value FROM ticket_dependency";

/** Each ticket's tags, sorted by name ignoring case. */
function tagsOf(db: Database, id?: number): Map<number, string[]> {
  const rows =
    id === undefined
      ? db.query<{ ticket_id: number; value: string }, []>(SELECT_TAGS).all()
      : db
          .query<{ ticket_id: number; value: string }, [number]>(
            `${SELECT_TAGS} WHERE tt.ticket_id = ?`,
          )
          .all(id);
  const groups = grouped(rows);
  for (const tags of groups.values()) tags.sort(compareNames);
  return groups;
}

function dependenciesOf(db: Database, id?: number): Map<number, number[]> {
  const rows =
    id === undefined
      ? db
          .query<{ ticket_id: number; value: number }, []>(
            `${SELECT_DEPENDENCIES} ORDER BY ticket_id, depends_on_id`,
          )
          .all()
      : db
          .query<{ ticket_id: number; value: number }, [number]>(
            `${SELECT_DEPENDENCIES} WHERE ticket_id = ? ORDER BY depends_on_id`,
          )
          .all(id);
  return grouped(rows);
}

function toTicket(
  row: TicketRow,
  tags: Map<number, string[]>,
  dependencies: Map<number, number[]>,
): TicketRecord {
  if (!isStatusCategory(row.category)) {
    throw new HacopaError("unexpected", `ticket ${row.id} has a status of unknown category`, {
      id: row.id,
    });
  }
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    category: row.category,
    tags: tags.get(row.id) ?? [],
    assignee: row.assignee,
    milestone: row.milestone,
    dependsOn: dependencies.get(row.id) ?? [],
    created: isoTime(row.created),
    updated: isoTime(row.updated),
    etag: row.etag,
  };
}

function readTicket(db: Database, id: number): TicketRecord {
  const row = db.query<TicketRow, [number]>(`${SELECT_TICKETS} WHERE t.id = ?`).get(id);
  if (row === null) throw ticketNotFound(id);
  return toTicket(row, tagsOf(db, id), dependenciesOf(db, id));
}

/** Gives the ticket exactly these tags, creating each tag the first time it is used. */
function setTags(db: Database, id: number, tags: readonly string[]): void {
  db.run("DELETE FROM ticket_tag WHERE ticket_id = ?", [id]);
  const insertTag = db.query<{ id: number }, [string]>(
    "INSERT INTO tag (name) VALUES (?) RETURNING id",
  );
  const link = db.query("INSERT OR IGNORE INTO ticket_tag (ticket_id, tag_id) VALUES (?, ?)");
  const known = readTags(db);
  for (const name of tags) {
    let tag = known.find((k) => sameName(k.name, name));
    if (tag === undefined) {
      const row = insertTag.get(name);
      if (row === null) throw new HacopaError("unexpected", "a new tag got no id");
      tag = { id: row.id, name };
      known.push(tag);
    }
    link.run(id, tag.id);
  }
}

/** Every ticket with what it depends on, in one query, so the check sees one moment of the graph. */
function readDependencyGraph(db: Database): DependencyGraph {
  const rows = db
    .query<{ id: number; dependsOn: number | null }, []>(
      `SELECT t.id, d.depends_on_id AS dependsOn
       FROM ticket t LEFT JOIN ticket_dependency d ON d.ticket_id = t.id`,
    )
    .all();
  const graph = new Map<number, number[]>();
  for (const row of rows) {
    let dependsOn = graph.get(row.id);
    if (dependsOn === undefined) {
      dependsOn = [];
      graph.set(row.id, dependsOn);
    }
    if (row.dependsOn !== null) dependsOn.push(row.dependsOn);
  }
  return graph;
}

/** Gives the ticket exactly these dependencies. */
function setDependencies(db: Database, id: number, dependsOn: readonly number[]): void {
  db.run("DELETE FROM ticket_dependency WHERE ticket_id = ?", [id]);
  const link = db.query("INSERT INTO ticket_dependency (ticket_id, depends_on_id) VALUES (?, ?)");
  for (const next of dependsOn) link.run(id, next);
}

/** A new etag and update time for tickets whose dependencies another ticket's write changed. */
function touchTickets(
  db: Database,
  ids: readonly number[],
  now: number,
  random?: RandomBytes,
): void {
  const read = db.query<{ etag: string }, [number]>("SELECT etag FROM ticket WHERE id = ?");
  const edit = db.query("UPDATE ticket SET etag = ?, updated = max(?, updated + 1) WHERE id = ?");
  for (const id of ids) edit.run(newEtag(read.get(id)?.etag, random), now, id);
}

/**
 * Writes the dependencies `change` gives ticket `id` and the ones it gives other tickets on it,
 * checked together against the graph read in this transaction.
 */
function writeLinks(
  db: Database,
  id: number,
  change: TicketChange,
  now: number,
  random?: RandomBytes,
): void {
  if (!changesDependencies(change) && !changesBlocks(change)) return;
  const graph = readDependencyGraph(db);
  const dependsOn = changedDependencies(graph.get(id) ?? [], change);
  const own = dependsOn === undefined ? graph : new Map(graph).set(id, dependsOn);
  const asked = dependencySet(change.addBlocks ?? []);
  const dropped = new Set(change.removeBlocks ?? []);
  const blocks = (other: number) => own.get(other)?.includes(id) === true;
  const added = asked.filter((other) => !dropped.has(other) && !blocks(other));
  const removed = dependencySet([...dropped]).filter(blocks);
  const after = withBlocks(own, id, added, removed);
  if (dependsOn !== undefined) checkDependencies(after, dependsOn, id);
  checkBlocks(
    after,
    id,
    asked.filter((other) => !dropped.has(other)),
  );
  if (dependsOn !== undefined) setDependencies(db, id, dependsOn);
  const link = db.query("INSERT INTO ticket_dependency (ticket_id, depends_on_id) VALUES (?, ?)");
  for (const other of added) link.run(other, id);
  const unlink = db.query(
    "DELETE FROM ticket_dependency WHERE ticket_id = ? AND depends_on_id = ?",
  );
  for (const other of removed) unlink.run(other, id);
  touchTickets(db, [...added, ...removed], now, random);
}

/** Whether the change edits the ticket's own fields, rather than only what depends on it. */
function changesTicket(change: TicketChange): boolean {
  const { addBlocks, removeBlocks, ...own } = change;
  return Object.values(own).some((value) => value !== undefined);
}

/** The id of the milestone a ticket write names, looked up in its transaction, or null for none. */
function milestoneId(db: Database, milestone: string | null | undefined): number | null {
  const name = givenMilestone(milestone);
  return name === null ? null : namedMilestone(readMilestoneRows(db), name).id;
}

function checkedId(id: number): number {
  if (!isTicketId(id)) throw ticketNotFound(id);
  return id;
}

export function createTicket(
  db: Database,
  ticket: NewTicket,
  now: number,
  random?: RandomBytes,
): TicketRecord {
  checkNewTicket(ticket);
  const tags = tagSet(ticket.tags ?? []);
  const dependsOn = dependencySet(ticket.dependsOn ?? []);
  return writeTransaction(db, () => {
    // Before the insert, so naming the id the ticket is about to get reads as unknown.
    if (dependsOn.length > 0) checkDependencies(readDependencyGraph(db), dependsOn);
    const blocks = ticket.blocks ?? [];
    if (blocks.length > 0) checkBlocks(readDependencyGraph(db), 0, blocks);
    const statuses = readStatuses(db);
    const status =
      ticket.status === undefined
        ? statuses.find((s) => s.isStarting)
        : namedStatus(statuses, ticket.status);
    if (status === undefined) throw new HacopaError("unexpected", "no status is the starting one");
    const milestone = milestoneId(db, ticket.milestone);
    const last = db
      .query<{ rank: string | null }, []>("SELECT max(rank) AS rank FROM ticket")
      .get();
    const row = db
      .query<{ id: number }, SQLQueryBindings[]>(
        `INSERT INTO ticket
           (title, description, status_id, assignee, milestone_id, rank, created, updated, etag)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      )
      .get(
        ticket.title,
        storedDescription(ticket.description),
        status.id,
        storedAssignee(ticket.assignee),
        milestone,
        rankAfter(last?.rank ?? null),
        now,
        now,
        newEtag(undefined, random),
      );
    if (row === null) throw new HacopaError("unexpected", "a new ticket got no id");
    setTags(db, row.id, tags);
    setDependencies(db, row.id, dependsOn);
    if (ticket.blocks !== undefined) {
      writeLinks(db, row.id, { addBlocks: ticket.blocks }, now, random);
    }
    return readTicket(db, row.id);
  });
}

export function getTicket(db: Database, id: number): TicketRecord {
  checkedId(id);
  return db.transaction(() => readTicket(db, id))();
}

export function listTickets(db: Database, filter: TicketFilter = {}): TicketRecord[] {
  if (filter.category !== undefined) checkCategoryFilter(filter.category);
  // One read transaction, so the tickets and their tags come from the same moment.
  return db.transaction(() => {
    if (filter.status !== undefined) namedStatus(readStatuses(db), filter.status);
    if (filter.milestone !== undefined) namedMilestone(readMilestoneRows(db), filter.milestone);
    return matchingTickets(readTickets(db), filter);
  })();
}

/** Every ticket in rank order. The caller holds a transaction, so the rows are of one moment. */
export function readTickets(db: Database): TicketRecord[] {
  const rows = db.query<TicketRow, []>(`${SELECT_TICKETS} ORDER BY t.rank`).all();
  const tags = tagsOf(db);
  const dependencies = dependenciesOf(db);
  return rows.map((row) => toTicket(row, tags, dependencies));
}

export function updateTicket(
  db: Database,
  id: number,
  change: TicketChange,
  now: number,
  ifEtag?: string,
  random?: RandomBytes,
): TicketRecord {
  checkTicketChange(change);
  if (ifEtag !== undefined && !isEtag(ifEtag)) {
    throw new HacopaError("validation", "an etag is 6 letters or digits", { rule: "etag" });
  }
  checkedId(id);
  return writeTransaction(db, () => {
    const current = db
      .query<{ etag: string }, [number]>("SELECT etag FROM ticket WHERE id = ?")
      .get(id);
    if (current === null) throw ticketNotFound(id);
    const sets: string[] = [];
    const params: SQLQueryBindings[] = [];
    if (change.title !== undefined) {
      sets.push("title = ?");
      params.push(change.title);
    }
    if (change.description !== undefined) {
      sets.push("description = ?");
      params.push(storedDescription(change.description));
    }
    if (change.assignee !== undefined) {
      sets.push("assignee = ?");
      params.push(storedAssignee(change.assignee));
    }
    if (change.status !== undefined) {
      sets.push("status_id = ?");
      params.push(namedStatus(readStatuses(db), change.status).id);
    }
    if (change.milestone !== undefined) {
      sets.push("milestone_id = ?");
      params.push(milestoneId(db, change.milestone));
    }
    const expected = ifEtag ?? current.etag;
    if (changesTicket(change)) {
      const updated = db.run(
        `UPDATE ticket SET ${sets.map((set) => `${set}, `).join("")}etag = ?,
         updated = max(?, updated + 1) WHERE id = ? AND etag = ?`,
        [...params, newEtag(current.etag, random), now, id, expected],
      );
      if (updated.changes === 0) throw ticketConflict(id, expected, current.etag);
    } else if (expected !== current.etag) {
      throw ticketConflict(id, expected, current.etag);
    }
    // After the etag check, so a stale edit is a conflict rather than judged against a newer graph.
    // A refusal still rolls the update back.
    writeLinks(db, id, change, now, random);
    const tags = changedTags(tagsOf(db, id).get(id) ?? [], change);
    if (tags !== undefined) {
      setTags(db, id, tags);
      deleteUnusedTags(db);
    }
    return readTicket(db, id);
  });
}

/**
 * Deletes the ticket. Each ticket whose `dependsOn` named it loses that dependency, which is an edit,
 * so it gets a new etag and update time. Each plan whose lists named it gets a new etag and loses it
 * from them first, since that key has no cascade.
 */
export function deleteTicket(
  db: Database,
  id: number,
  now: number,
  random?: RandomBytes,
): TicketDeletion {
  checkedId(id);
  return writeTransaction(db, () => {
    const deleted = readTicket(db, id);
    const dependents = db
      .query<{ id: number; etag: string }, [number, number]>(
        `SELECT t.id, t.etag FROM ticket_dependency d JOIN ticket t ON t.id = d.ticket_id
         WHERE d.depends_on_id = ? AND d.ticket_id <> ? ORDER BY t.id`,
      )
      .all(id, id);
    const changedPlanIds = editPlansListing(db, "ticket", id, true, random);
    db.run("DELETE FROM ticket WHERE id = ?", [id]);
    const edit = db.query("UPDATE ticket SET etag = ?, updated = max(?, updated + 1) WHERE id = ?");
    for (const ticket of dependents) edit.run(newEtag(ticket.etag, random), now, ticket.id);
    deleteUnusedTags(db);
    return { deleted, changedTicketIds: dependents.map((t) => t.id), changedPlanIds };
  });
}

interface RankRow {
  id: number;
  rank: string;
}

function rankRow(db: Database, id: number): RankRow | null {
  return db.query<RankRow, [number]>("SELECT id, rank FROM ticket WHERE id = ?").get(id);
}

/** The tickets on either side of the place the moved ticket goes, leaving the moved one out. */
function gapAt(db: Database, moved: number, place: TicketPlace): [RankRow | null, RankRow | null] {
  const first = (where: string, ...params: SQLQueryBindings[]) =>
    db
      .query<RankRow, SQLQueryBindings[]>(
        `SELECT id, rank FROM ticket WHERE id <> ? ${where} ORDER BY rank LIMIT 1`,
      )
      .get(moved, ...params);
  const last = (where: string, ...params: SQLQueryBindings[]) =>
    db
      .query<RankRow, SQLQueryBindings[]>(
        `SELECT id, rank FROM ticket WHERE id <> ? ${where} ORDER BY rank DESC LIMIT 1`,
      )
      .get(moved, ...params);
  if (place === "top") return [null, first("")];
  if (place === "bottom") return [last(""), null];
  const anchor = placeAnchor(moved, place);
  const other = isTicketId(anchor) ? rankRow(db, anchor) : null;
  if (other === null) throw unknownTicket(anchor);
  return "before" in place
    ? [last("AND rank < ?", other.rank), other]
    : [other, first("AND rank > ?", other.rank)];
}

/** Gives every ticket a short rank, in the current order with `moved` placed after `lower`. */
function rebalance(db: Database, moved: number, lower: RankRow | null): void {
  const order = db
    .query<{ id: number }, [number]>("SELECT id FROM ticket WHERE id <> ? ORDER BY rank")
    .all(moved)
    .map((row) => row.id);
  order.splice(lower === null ? 0 : order.indexOf(lower.id) + 1, 0, moved);
  // The rank is unique row by row, so every row first takes a value no rank can be.
  db.run("UPDATE ticket SET rank = '-' || id");
  const set = db.query("UPDATE ticket SET rank = ? WHERE id = ?");
  evenRanks(order.length).forEach((rank, n) => {
    set.run(rank, order[n] ?? 0);
  });
}

/**
 * Places the ticket and writes only its rank, so its etag and `updated` stay. A ticket already in
 * that place is left as it is.
 */
export function moveTicket(db: Database, id: number, place: TicketPlace): TicketRecord {
  checkedId(id);
  return writeTransaction(db, () => {
    const moved = rankRow(db, id);
    if (moved === null) throw ticketNotFound(id);
    const [lower, upper] = gapAt(db, id, place);
    const inPlace =
      (lower === null || lower.rank < moved.rank) && (upper === null || moved.rank < upper.rank);
    if (!inPlace) {
      const rank = rankBetween(lower?.rank ?? null, upper?.rank ?? null);
      if (rank.length > MAX_RANK_LENGTH) rebalance(db, id, lower);
      else db.run("UPDATE ticket SET rank = ? WHERE id = ?", [rank, id]);
    }
    return readTicket(db, id);
  });
}
