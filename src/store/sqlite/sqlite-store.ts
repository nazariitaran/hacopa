import { type Database, SQLiteError } from "bun:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import type {
  PageThread,
  PageThreadAnchor,
  PageThreadDeletion,
  PageThreadFilter,
  PageThreadReanchor,
  TicketComment,
  TicketCommentDeletion,
} from "../../core/entities/comment.ts";
import type {
  FolderAddress,
  FolderArchive,
  FolderDeletion,
  FolderFilter,
  FolderRecord,
  FolderTarget,
  PageFilter,
} from "../../core/entities/folder.ts";
import type { InboxItem, InboxMarkTarget, InboxStatusFilter } from "../../core/entities/inbox.ts";
import type {
  MilestoneChange,
  MilestoneDeletion,
  MilestoneRecord,
  MilestoneUpdate,
} from "../../core/entities/milestone.ts";
import type {
  NewPage,
  PageAddress,
  PageDeletion,
  PageRecord,
  PageSummary,
} from "../../core/entities/page.ts";
import type {
  NewPlan,
  PlanChange,
  PlanContents,
  PlanDeletion,
  PlanRecord,
  PlanUpdate,
} from "../../core/entities/plan.ts";
import {
  checkHideDoneAfterDays,
  checkProjectName,
  checkStartupPage,
  hideDoneAfterDaysFromText,
  isStartupPage,
  type ProjectRecord,
  type StartupPage,
} from "../../core/entities/project.ts";
import {
  addressedStatus,
  checkNotFixed,
  checkNotStarting,
  checkOtherStatus,
  checkStatusCategory,
  checkStatusName,
  checkStatusNameFree,
  namedStatus,
  type StatusRecord,
  type StatusRemoval,
  statusNameTaken,
} from "../../core/entities/status.ts";
import type { TagDeletion, TagRecord, TagRename } from "../../core/entities/tag.ts";
import type {
  NewTicket,
  TicketChange,
  TicketDeletion,
  TicketFilter,
  TicketPlace,
  TicketRecord,
} from "../../core/entities/ticket.ts";
import type { Env } from "../../core/env.ts";
import { HacopaError } from "../../core/errors.ts";
import { newEtag, type RandomBytes } from "../../core/etag.ts";
import { type OrderPlace, reorderedIds } from "../../core/order.ts";
import type { SearchRow, SearchRowFilter } from "../../core/search-rows.ts";
import type { StoredProjectSettings } from "../../core/settings.ts";
import { checkStoredThemeName, checkThemeName } from "../../core/themes/names.ts";
import { projectDatabasePath, projectFolder } from "../paths.ts";
import type { Store } from "../store.ts";
import {
  addTicketComment,
  countOpenPageThreads,
  countOpenThreadsOnPage,
  countTicketComments,
  createPageThread,
  deletePageThread,
  deleteTicketComment,
  getPageThread,
  lastTicketCommentIds,
  listPageThreads,
  listTicketComments,
  replyToPageThread,
  setPageThreadResolved,
} from "./comments.ts";
import {
  checkSchemaVersion,
  createDatabaseFile,
  openDatabaseFile,
  SETTING,
  userVersion,
  writeTransaction,
} from "./database.ts";
import {
  createFolder,
  deleteFolder,
  getFolder,
  listCollapsedFolders,
  listFolders,
  moveFolder,
  renameFolder,
  setFolderArchived,
  setFoldersCollapsed,
} from "./folders.ts";
import { listInboxItems, markInboxItems } from "./inbox.ts";
import {
  createMilestone,
  deleteMilestone,
  getMilestone,
  listMilestones,
  moveMilestone,
  updateMilestone,
} from "./milestones.ts";
import {
  createPage,
  deletePage,
  getPage,
  listPages,
  movePage,
  readAllPages,
  renamePage,
  setPageArchived,
  writePageBody,
} from "./pages.ts";
import { createPlan, deletePlan, getPlan, listPlans, updatePlan } from "./plans.ts";
import { readStatuses } from "./status-rows.ts";
import { deleteTag, listTags, renameTag } from "./tags.ts";
import {
  createTicket,
  deleteTicket,
  getTicket,
  listTickets,
  moveTicket,
  updateTicket,
} from "./tickets.ts";

function isUniqueNameViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    error.code === "SQLITE_CONSTRAINT_UNIQUE" &&
    error.message.includes("status.name")
  );
}

export class SqliteStore implements Store {
  readonly #db: Database;
  readonly #random: RandomBytes | undefined;

  /** `random` replaces the etag generator's random bytes, for tests. */
  constructor(db: Database, random?: RandomBytes) {
    this.#db = db;
    this.#random = random;
  }

  #write<T>(work: () => T): T {
    return writeTransaction(this.#db, work);
  }

  #setting(key: string): string | undefined {
    const row = this.#db
      .query<{ value: string }, [string]>("SELECT value FROM setting WHERE key = ?")
      .get(key);
    return row?.value;
  }

  #project(): ProjectRecord {
    const id = this.#setting(SETTING.projectId);
    const name = this.#setting(SETTING.projectName);
    if (id === undefined || name === undefined) {
      throw new HacopaError("unexpected", "the project database has no project id or name");
    }
    return { id, name };
  }

  async getProject(): Promise<ProjectRecord> {
    return this.#project();
  }

  async renameProject(name: string): Promise<ProjectRecord> {
    checkProjectName(name);
    return this.#write(() => {
      this.#db.run("UPDATE setting SET value = ? WHERE key = ?", [name, SETTING.projectName]);
      return this.#project();
    });
  }

  async checkSchemaVersion(): Promise<void> {
    checkSchemaVersion(userVersion(this.#db));
  }

  #statuses(): StatusRecord[] {
    return readStatuses(this.#db);
  }

  #status(id: number): StatusRecord {
    const status = this.#statuses().find((s) => s.id === id);
    if (status === undefined) throw new HacopaError("unexpected", `status ${id} is gone`, { id });
    return status;
  }

  /** Gives the statuses the positions 0 to n - 1 in the order of `ids`. */
  #renumber(ids: readonly number[]): void {
    const update = this.#db.query("UPDATE status SET position = ? WHERE id = ? AND position <> ?");
    ids.forEach((id, position) => {
      update.run(position, id, position);
    });
  }

  /** Runs a write that sets a status name. The unique index backs up the check in code. */
  #writeName<T>(name: string, work: () => T): T {
    try {
      return this.#write(work);
    } catch (error) {
      if (isUniqueNameViolation(error)) throw statusNameTaken(name);
      throw error;
    }
  }

  async listStatuses(): Promise<StatusRecord[]> {
    return this.#statuses();
  }

  async addStatus(name: string, category: string): Promise<StatusRecord> {
    checkStatusName(name);
    const checked = checkStatusCategory(category);
    return this.#writeName(name, () => {
      const statuses = this.#statuses();
      checkStatusNameFree(name, statuses);
      const position = Math.max(-1, ...statuses.map((s) => s.position)) + 1;
      const row = this.#db
        .query<{ id: number }, [string, string, number]>(
          "INSERT INTO status (name, category, position) VALUES (?, ?, ?) RETURNING id",
        )
        .get(name, checked, position);
      if (row === null) throw new HacopaError("unexpected", "a new status got no id");
      return this.#status(row.id);
    });
  }

  async renameStatus(name: string, newName: string): Promise<StatusRecord> {
    checkStatusName(newName);
    return this.#writeName(newName, () => {
      const statuses = this.#statuses();
      const status = addressedStatus(statuses, name);
      checkNotFixed(status, "rename");
      checkStatusNameFree(newName, statuses, status.id);
      this.#db.run("UPDATE status SET name = ? WHERE id = ?", [newName, status.id]);
      return this.#status(status.id);
    });
  }

  async moveStatus(name: string, place: OrderPlace, anchor: string): Promise<StatusRecord[]> {
    return this.#write(() => {
      const statuses = this.#statuses();
      const moving = addressedStatus(statuses, name);
      const other = namedStatus(statuses, anchor);
      checkOtherStatus(moving, other, "place");
      this.#renumber(reorderedIds(statuses, moving.id, place, other.id));
      return this.#statuses();
    });
  }

  async removeStatus(name: string, now: number, moveTo?: string): Promise<StatusRemoval> {
    return this.#write(() => {
      const statuses = this.#statuses();
      const removed = addressedStatus(statuses, name);
      checkNotFixed(removed, "remove");
      checkNotStarting(removed);
      const target =
        moveTo === undefined ? statuses.find((s) => s.isFixed) : namedStatus(statuses, moveTo);
      if (target === undefined) throw new HacopaError("unexpected", "the project has no Backlog");
      checkOtherStatus(removed, target, "move-to");
      const movedTicketIds = this.#moveTickets(removed.id, target.id, now);
      this.#db.run("DELETE FROM status WHERE id = ?", [removed.id]);
      this.#renumber(this.#statuses().map((s) => s.id));
      return { removed, movedTo: this.#status(target.id), movedTicketIds };
    });
  }

  /** A status change is an edit of the ticket, so each moved ticket gets a new etag. */
  #moveTickets(from: number, to: number, now: number): number[] {
    const tickets = this.#db
      .query<{ id: number; etag: string }, [number]>(
        "SELECT id, etag FROM ticket WHERE status_id = ? ORDER BY id",
      )
      .all(from);
    const update = this.#db.query(
      "UPDATE ticket SET status_id = ?, etag = ?, updated = max(?, updated + 1) WHERE id = ?",
    );
    for (const ticket of tickets) {
      update.run(to, newEtag(ticket.etag, this.#random), now, ticket.id);
    }
    return tickets.map((t) => t.id);
  }

  async createTicket(ticket: NewTicket, now: number): Promise<TicketRecord> {
    return createTicket(this.#db, ticket, now, this.#random);
  }

  async getTicket(id: number): Promise<TicketRecord> {
    return getTicket(this.#db, id);
  }

  async visitSearchRows(filter: SearchRowFilter, visit: (row: SearchRow) => void): Promise<void> {
    // Loaded here so that only `hacopa search` reads the module.
    (await import("./search.ts")).visitSearchRows(this.#db, filter, visit);
  }

  async listTickets(filter?: TicketFilter): Promise<TicketRecord[]> {
    return listTickets(this.#db, filter);
  }

  async updateTicket(
    id: number,
    change: TicketChange,
    now: number,
    ifEtag?: string,
  ): Promise<TicketRecord> {
    return updateTicket(this.#db, id, change, now, ifEtag, this.#random);
  }

  async deleteTicket(id: number, now: number): Promise<TicketDeletion> {
    return deleteTicket(this.#db, id, now, this.#random);
  }

  async moveTicket(id: number, place: TicketPlace): Promise<TicketRecord> {
    return moveTicket(this.#db, id, place);
  }

  async listTags(): Promise<TagRecord[]> {
    return listTags(this.#db);
  }

  async renameTag(name: string, newName: string, now: number): Promise<TagRename> {
    return renameTag(this.#db, name, newName, now, this.#random);
  }

  async deleteTag(name: string, now: number): Promise<TagDeletion> {
    return deleteTag(this.#db, name, now, this.#random);
  }

  async listMilestones(): Promise<MilestoneRecord[]> {
    return listMilestones(this.#db);
  }

  async getMilestone(id: number): Promise<MilestoneRecord> {
    return getMilestone(this.#db, id);
  }

  async createMilestone(
    name: string,
    date?: string | null,
    description?: string | null,
  ): Promise<MilestoneRecord> {
    return createMilestone(this.#db, name, date, description, this.#random);
  }

  async updateMilestone(
    id: number,
    change: MilestoneChange,
    now: number,
    ifEtag?: string,
  ): Promise<MilestoneUpdate> {
    return updateMilestone(this.#db, id, change, now, ifEtag, this.#random);
  }

  async moveMilestone(
    id: number,
    place: OrderPlace,
    anchor: number | string,
  ): Promise<MilestoneRecord[]> {
    return moveMilestone(this.#db, id, place, anchor);
  }

  async deleteMilestone(id: number, now: number): Promise<MilestoneDeletion> {
    return deleteMilestone(this.#db, id, now, this.#random);
  }

  async listPlans(): Promise<PlanRecord[]> {
    return listPlans(this.#db);
  }

  async getPlan(id: number): Promise<PlanContents> {
    return getPlan(this.#db, id);
  }

  async createPlan(plan: NewPlan): Promise<PlanRecord> {
    return createPlan(this.#db, plan, this.#random);
  }

  async updatePlan(id: number, change: PlanChange, ifEtag?: string): Promise<PlanUpdate> {
    return updatePlan(this.#db, id, change, ifEtag, this.#random);
  }

  async deletePlan(id: number): Promise<PlanDeletion> {
    return deletePlan(this.#db, id);
  }

  async listFolders(filter: FolderFilter = {}): Promise<FolderRecord[]> {
    return listFolders(this.#db, filter.includeArchived);
  }

  async getFolder(folder: FolderAddress): Promise<FolderRecord> {
    return getFolder(this.#db, folder);
  }

  async createFolder(path: string): Promise<FolderRecord> {
    return createFolder(this.#db, path);
  }

  async renameFolder(folder: FolderAddress, newName: string): Promise<FolderRecord> {
    return renameFolder(this.#db, folder, newName);
  }

  async moveFolder(folder: FolderAddress, target: FolderTarget): Promise<FolderRecord> {
    return moveFolder(this.#db, folder, target);
  }

  async deleteFolder(folder: FolderAddress): Promise<FolderDeletion> {
    return deleteFolder(this.#db, folder);
  }

  async setFolderArchived(folder: FolderAddress, archived: boolean): Promise<FolderArchive> {
    return setFolderArchived(this.#db, folder, archived);
  }

  async listCollapsedFolders(): Promise<number[]> {
    return listCollapsedFolders(this.#db);
  }

  async setFoldersCollapsed(ids: readonly number[], collapsed: boolean): Promise<void> {
    setFoldersCollapsed(this.#db, ids, collapsed);
  }

  async listPages(filter: PageFilter = {}): Promise<PageSummary[]> {
    return listPages(this.#db, filter.folder, filter.includeArchived);
  }

  async readAllPages(filter: Omit<PageFilter, "folder"> = {}): Promise<PageRecord[]> {
    return readAllPages(this.#db, filter.includeArchived);
  }

  async getPage(page: PageAddress): Promise<PageRecord> {
    return getPage(this.#db, page);
  }

  async createPage(page: NewPage, now: number): Promise<PageRecord> {
    return createPage(this.#db, page, now, this.#random);
  }

  async writePageBody(
    page: PageAddress,
    body: string | null,
    now: number,
    ifEtag?: string,
    reanchor?: PageThreadReanchor,
  ): Promise<PageRecord> {
    return writePageBody(this.#db, page, body, now, ifEtag, this.#random, reanchor);
  }

  async renamePage(page: PageAddress, newName: string, now: number): Promise<PageRecord> {
    return renamePage(this.#db, page, newName, now, this.#random);
  }

  async movePage(page: PageAddress, folder: FolderTarget): Promise<PageRecord> {
    return movePage(this.#db, page, folder);
  }

  async setPageArchived(page: PageAddress, archived: boolean): Promise<PageRecord> {
    return setPageArchived(this.#db, page, archived);
  }

  async deletePage(page: PageAddress): Promise<PageDeletion> {
    return deletePage(this.#db, page);
  }

  async listPageThreads(filter?: PageThreadFilter): Promise<PageThread[]> {
    return listPageThreads(this.#db, filter);
  }

  async getPageThread(id: number): Promise<PageThread> {
    return getPageThread(this.#db, id);
  }

  async createPageThread(
    page: PageAddress,
    anchors: readonly PageThreadAnchor[],
    body: string,
    author: string | null,
    now: number,
    inbox?: boolean,
  ): Promise<PageThread> {
    return createPageThread(this.#db, page, anchors, body, author, now, inbox);
  }

  async replyToPageThread(
    id: number,
    body: string,
    author: string | null,
    now: number,
    inbox?: boolean,
  ): Promise<PageThread> {
    return replyToPageThread(this.#db, id, body, author, now, inbox);
  }

  async setPageThreadResolved(id: number, resolved: boolean, now: number): Promise<PageThread> {
    return setPageThreadResolved(this.#db, id, resolved, now);
  }

  async deletePageThread(id: number): Promise<PageThreadDeletion> {
    return deletePageThread(this.#db, id);
  }

  async countOpenPageThreads(): Promise<Record<number, number>> {
    return countOpenPageThreads(this.#db);
  }

  async listTicketComments(ticketId: number): Promise<TicketComment[]> {
    return listTicketComments(this.#db, ticketId);
  }

  async addTicketComment(
    ticketId: number,
    body: string,
    author: string | null,
    now: number,
    inbox?: boolean,
  ): Promise<TicketComment> {
    return addTicketComment(this.#db, ticketId, body, author, now, inbox);
  }

  async deleteTicketComment(id: number): Promise<TicketCommentDeletion> {
    return deleteTicketComment(this.#db, id);
  }

  async countOpenThreadsOnPage(pageId: number): Promise<number> {
    return countOpenThreadsOnPage(this.#db, pageId);
  }

  async countTicketComments(ticketId: number): Promise<number> {
    return countTicketComments(this.#db, ticketId);
  }

  async lastTicketCommentIds(): Promise<Record<number, number>> {
    return lastTicketCommentIds(this.#db);
  }

  async listInboxItems(status?: InboxStatusFilter): Promise<InboxItem[]> {
    return listInboxItems(this.#db, status);
  }

  async markInboxItems(target: InboxMarkTarget, read: boolean, now: number): Promise<number> {
    return markInboxItems(this.#db, target, read, now);
  }

  async setStartingStatus(name: string): Promise<StatusRecord> {
    return this.#write(() => {
      const status = addressedStatus(this.#statuses(), name);
      this.#db.run("UPDATE status SET is_starting = 0 WHERE is_starting = 1 AND id <> ?", [
        status.id,
      ]);
      this.#db.run("UPDATE status SET is_starting = 1 WHERE id = ?", [status.id]);
      return this.#status(status.id);
    });
  }

  /**
   * One statement reads every settings row, so the values come from one snapshot. A value that
   * breaks its rule, from an edit outside hacopa, is refused rather than used.
   */
  #projectSettings(): StoredProjectSettings {
    const keys = [
      SETTING.projectName,
      SETTING.startupPage,
      SETTING.theme,
      SETTING.hideDoneAfterDays,
    ];
    const rows = this.#db
      .query<{ key: string; value: string }, string[]>(
        `SELECT key, value FROM setting WHERE key IN (${keys.map(() => "?").join(", ")})`,
      )
      .all(...keys);
    const value = (key: string) => rows.find((row) => row.key === key)?.value;
    const name = value(SETTING.projectName);
    const startupPage = value(SETTING.startupPage);
    const theme = value(SETTING.theme);
    const daysText = value(SETTING.hideDoneAfterDays);
    if (name === undefined || !passes(() => checkProjectName(name))) throw invalidSetting("name");
    if (startupPage !== undefined && !isStartupPage(startupPage)) {
      throw invalidSetting("startupPage");
    }
    if (theme !== undefined && !passes(() => checkStoredThemeName(theme)))
      throw invalidSetting("theme");
    let hideDoneAfterDays: number | undefined;
    if (daysText !== undefined) {
      if (!passes(() => hideDoneAfterDaysFromText(daysText))) {
        throw invalidSetting("hideDoneAfterDays");
      }
      hideDoneAfterDays = Number(daysText);
    }
    return {
      name,
      ...(startupPage === undefined ? {} : { startupPage }),
      ...(theme === undefined ? {} : { theme }),
      ...(hideDoneAfterDays === undefined ? {} : { hideDoneAfterDays }),
    };
  }

  /** Writes one row and reads no other, so an invalid value elsewhere cannot fail it. */
  #putSetting(key: string, value: string | undefined): void {
    this.#write(() => {
      if (value === undefined) {
        this.#db.run("DELETE FROM setting WHERE key = ?", [key]);
      } else {
        this.#db.run(
          "INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
          [key, value],
        );
      }
    });
  }

  async getProjectSettings(): Promise<StoredProjectSettings> {
    return this.#projectSettings();
  }

  async setStartupPage(page: StartupPage | undefined): Promise<void> {
    if (page !== undefined) checkStartupPage(page);
    this.#putSetting(SETTING.startupPage, page);
  }

  async setProjectTheme(theme: string | undefined): Promise<void> {
    if (theme !== undefined) checkThemeName(theme);
    this.#putSetting(SETTING.theme, theme);
  }

  async setHideDoneAfterDays(days: number | undefined): Promise<void> {
    if (days !== undefined) checkHideDoneAfterDays(days);
    this.#putSetting(SETTING.hideDoneAfterDays, days === undefined ? undefined : String(days));
  }

  async close(): Promise<void> {
    this.#db.close();
  }
}

/**
 * The error a failed call reports. A newer hacopa can change the file after it was opened, and a read
 * then fails on a table or column it changed; that is `schema-version`, as a write's check under the
 * lock makes it. An SQLite error with the stamp unchanged stays as it is.
 */
function afterStampCheck(db: Database, error: unknown): unknown {
  if (!(error instanceof SQLiteError)) return error;
  let found: number;
  try {
    found = userVersion(db);
  } catch {
    return error;
  }
  try {
    checkSchemaVersion(found);
  } catch (refusal) {
    return refusal;
  }
  return error;
}

/** The store, each of whose methods reports a failure through `afterStampCheck()`. */
function stampChecked(store: SqliteStore, db: Database): Store {
  return new Proxy(store, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== "function" || key in Object.prototype) return value;
      return async (...args: unknown[]) => {
        try {
          return await value.apply(target, args);
        } catch (error) {
          throw afterStampCheck(db, error);
        }
      };
    },
  });
}

function passes(check: () => void): boolean {
  try {
    check();
    return true;
  } catch {
    return false;
  }
}

function invalidSetting(key: string): HacopaError {
  return new HacopaError("validation", `the project setting ${key} holds an invalid value`, {
    rule: "project-setting",
    key,
  });
}

/**
 * Creates the project's folder and database. Several processes creating the same project at once
 * end with one schema, and each gets a store.
 */
export async function createProjectDatabase(
  project: ProjectRecord,
  env: Env = process.env,
): Promise<Store> {
  checkProjectName(project.name);
  mkdirSync(projectFolder(project.id, env), { recursive: true, mode: 0o700 });
  const db = await createDatabaseFile(projectDatabasePath(project.id, env), project);
  return stampChecked(new SqliteStore(db), db);
}

export async function openProjectDatabase(id: string, env: Env = process.env): Promise<Store> {
  const path = projectDatabasePath(id, env);
  if (!existsSync(path)) {
    throw new HacopaError("not-found", `project ${id} has no database`, { project: id });
  }
  const db = await openDatabaseFile(path);
  return stampChecked(new SqliteStore(db), db);
}
