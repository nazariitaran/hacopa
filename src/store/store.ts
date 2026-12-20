import type {
  PageThread,
  PageThreadAnchor,
  PageThreadDeletion,
  PageThreadFilter,
  PageThreadReanchor,
  TicketComment,
  TicketCommentDeletion,
} from "../core/entities/comment.ts";
import type {
  FolderAddress,
  FolderArchive,
  FolderDeletion,
  FolderFilter,
  FolderRecord,
  FolderTarget,
  PageFilter,
} from "../core/entities/folder.ts";
import type { InboxItem, InboxMarkTarget, InboxStatusFilter } from "../core/entities/inbox.ts";
import type {
  MilestoneChange,
  MilestoneDeletion,
  MilestoneRecord,
  MilestoneUpdate,
} from "../core/entities/milestone.ts";
import type {
  NewPage,
  PageAddress,
  PageDeletion,
  PageRecord,
  PageSummary,
} from "../core/entities/page.ts";
import type {
  NewPlan,
  PlanChange,
  PlanContents,
  PlanDeletion,
  PlanRecord,
  PlanUpdate,
} from "../core/entities/plan.ts";
import type { ProjectRecord, StartupPage } from "../core/entities/project.ts";
import type { StatusRecord, StatusRemoval } from "../core/entities/status.ts";
import type { TagDeletion, TagRecord, TagRename } from "../core/entities/tag.ts";
import type {
  NewTicket,
  TicketChange,
  TicketDeletion,
  TicketFilter,
  TicketPlace,
  TicketRecord,
} from "../core/entities/ticket.ts";
import type { OrderPlace } from "../core/order.ts";
import type { SearchRow, SearchRowFilter } from "../core/search-rows.ts";
import type { StoredProjectSettings } from "../core/settings.ts";

/**
 * One project's storage. Every method returns a promise, so a provider that is not in-process can
 * stand behind it. Callers are services. A provider enforces the core rules that the contract suite
 * checks, such as a non-empty project name, and refuses a write that breaks one.
 *
 * A status is addressed by name, compared ignoring case, and looked up in the same transaction as
 * the write, so a rename by another process cannot send the write to another status.
 */
export interface Store {
  getProject(): Promise<ProjectRecord>;
  renameProject(name: string): Promise<ProjectRecord>;

  /**
   * Fails with `schema-version` when the open database's version stamp is not the one this code
   * reads, as after another hacopa changed the file. It reads nothing else and writes nothing.
   */
  checkSchemaVersion(): Promise<void>;

  /** Every status, in order. */
  listStatuses(): Promise<StatusRecord[]>;
  /** Adds a status at the end of the order. */
  addStatus(name: string, category: string): Promise<StatusRecord>;
  renameStatus(name: string, newName: string): Promise<StatusRecord>;
  /** Places the status before or after `anchor`, and returns every status in the new order. */
  moveStatus(name: string, place: OrderPlace, anchor: string): Promise<StatusRecord[]>;
  /**
   * Moves the status's tickets to `moveTo`, or to Backlog when it is not given, and removes the
   * status, in one transaction. Each moved ticket gets a new etag and is updated at `now`, as an
   * update sets the time.
   */
  removeStatus(name: string, now: number, moveTo?: string): Promise<StatusRemoval>;
  /** Makes the status the one new tickets start in, and takes the flag off the one that had it. */
  setStartingStatus(name: string): Promise<StatusRecord>;

  /**
   * Adds a ticket at the end of the order, with the next id, created and updated at `now`. Without a
   * status it gets the starting status. A tag is created the first time a ticket uses it. A
   * dependency on an id that is no ticket is refused with `validation`. Each ticket `blocks` names
   * gains a dependency on the new one, a new etag and `now` as its update time.
   */
  createTicket(ticket: NewTicket, now: number): Promise<TicketRecord>;
  getTicket(id: number): Promise<TicketRecord>;
  /** The tickets that match every filter given, in rank order. */
  listTickets(filter?: TicketFilter): Promise<TicketRecord[]>;
  /**
   * Changes the fields `change` names and gives the ticket a new etag, in one statement that checks
   * the etag the change was based on: `ifEtag` when given, so a ticket with another etag fails with
   * `conflict`. `updated` becomes `now`, or a millisecond after its last value when that is later. A
   * tag that no ticket uses any more is deleted.
   *
   * New dependencies are checked against the graph read in the same transaction: the ticket itself,
   * an id that is no ticket and a cycle are refused with `validation` and `details.rule`
   * `self-dependency`, `unknown-dependency` or `cycle`, as `checkDependencies` in `core` does.
   * `addBlocks` and `removeBlocks` are checked in the same way (`checkBlocks`) and give the tickets
   * they change a new etag; alone, they leave this ticket's etag and `updated`.
   */
  updateTicket(
    id: number,
    change: TicketChange,
    now: number,
    ifEtag?: string,
  ): Promise<TicketRecord>;
  /**
   * Deletes the ticket, and every tag that no ticket uses any more. Each ticket whose `dependsOn`
   * named it gets a new etag and is updated at `now`, as an update sets the time. A plan filter that
   * names it is left as it is.
   */
  deleteTicket(id: number, now: number): Promise<TicketDeletion>;

  /**
   * Places the ticket before or after another one, or at the top or the bottom, and returns it. Only
   * its rank changes, so its etag and `updated` stay. A ticket already in that place is left as it
   * is. Placing a ticket next to itself, or next to a ticket that does not exist, is refused.
   */
  moveTicket(id: number, place: TicketPlace): Promise<TicketRecord>;

  /** Every tag with the number of tickets that have it, sorted by name ignoring case. */
  listTags(): Promise<TagRecord[]>;
  /**
   * Renames the tag `name` addresses, ignoring case, looked up in the write's transaction. A name
   * another tag has, ignoring case, is refused with `name-taken`. Every ticket that has the tag gets
   * a new etag and is updated at `now`, and every plan whose filter names it has its filter
   * rewritten to the new name and a new etag. A new name equal to the current one changes nothing.
   */
  renameTag(name: string, newName: string, now: number): Promise<TagRename>;
  /**
   * Takes the tag off every ticket that has it and deletes it. Each such ticket gets a new etag and
   * is updated at `now`.
   */
  deleteTag(name: string, now: number): Promise<TagDeletion>;

  // Milestones. A milestone is addressed by id, and one named as a value (a move target, a ticket's
  // milestone, a filter) by name, ignoring case, or by id for a move target; each is looked up in the
  // write's own transaction. An addressed milestone that does not exist is `not-found`; one named as
  // a value is `validation` with the rule `unknown-milestone`; a taken name is `name-taken`. Each
  // record carries its ticket counts.

  /** Every milestone, in order. */
  listMilestones(): Promise<MilestoneRecord[]>;
  getMilestone(id: number): Promise<MilestoneRecord>;
  /** Adds a milestone at the end of the order. An empty or null date or description is none. */
  createMilestone(
    name: string,
    date?: string | null,
    description?: string | null,
  ): Promise<MilestoneRecord>;
  /**
   * Sets the name, the description and the date `change` gives, in one transaction, and gives the
   * milestone a new etag, in one statement that checks the etag the change was based on: `ifEtag`
   * when given, so a milestone with another etag fails with `conflict`, else the one read in the
   * transaction. A change that leaves the fields as stored writes nothing, but still checks
   * `ifEtag`. A new name is an edit of every ticket in the milestone: each gets a new etag and is
   * updated at `now`; and every plan whose filter names it has its filter rewritten to the new name
   * and gets a new etag. An empty or null date or
   * description clears it; a date or description change touches no ticket and no plan.
   */
  updateMilestone(
    id: number,
    change: MilestoneChange,
    now: number,
    ifEtag?: string,
  ): Promise<MilestoneUpdate>;
  /**
   * Places the milestone before or after `anchor`, and returns every milestone in the new order. No
   * etag changes.
   */
  moveMilestone(id: number, place: OrderPlace, anchor: number | string): Promise<MilestoneRecord[]>;
  /**
   * Clears the milestone from every ticket in it, each getting a new etag and updated at `now`, and
   * deletes it, in one transaction. A plan filter that names it is left as it is.
   */
  deleteMilestone(id: number, now: number): Promise<MilestoneDeletion>;

  // Plans. A plan is addressed by id and looked up in the write's own transaction, as are the
  // ticket ids, titles and milestones a filter it is given names (`checkFilterReferences`). An
  // addressed plan that does not exist is `not-found`; a taken name is `name-taken`; a filter that
  // does not parse, or names what the project lacks, is `validation` with the rule `plan-filter`.
  // Each record carries the counts of the tickets the plan holds and what its filter names that the
  // project lacks.

  /** Every plan, sorted by name ignoring case. */
  listPlans(): Promise<PlanRecord[]>;
  /** The plan with the tickets its layout draws, read at one moment. */
  getPlan(id: number): Promise<PlanContents>;
  createPlan(plan: NewPlan): Promise<PlanRecord>;
  /**
   * Sets what `change` gives in one transaction, and the rest stays. A change of the name, the
   * description, the lanes or the filter gives the plan a new etag, in
   * one statement that checks the etag the change was based on: `ifEtag` when given, so a plan with
   * another etag fails with `conflict` before any other rule, else the one read in the transaction.
   * A change that leaves the plan as stored writes nothing, but still checks `ifEtag`. An empty or
   * null description is none, and a blank or null filter.
   */
  updatePlan(id: number, change: PlanChange, ifEtag?: string): Promise<PlanUpdate>;
  deletePlan(id: number): Promise<PlanDeletion>;

  // Folders and pages. A page is addressed by its id or by its name, ignoring case, and a folder by
  // its id or its path, each name ignoring case; the place a page or a folder goes to is a folder's
  // id or path, `""` being the top level. Each is looked up in the write's own transaction. An
  // addressed page or folder that does not exist is `not-found`; a place that does not exist is
  // `validation` with the rule `unknown-folder`; a taken name is `name-taken`.

  // An archived page or folder can be read and deleted; any other write to it, to a page comment
  // thread on it, or into an archived folder is `archived`.

  /**
   * Every folder in tree order: each folder before the folders in it, siblings sorted by name.
   * Without `includeArchived`, the live folders, each counting only its live pages.
   */
  listFolders(filter?: FolderFilter): Promise<FolderRecord[]>;
  getFolder(folder: FolderAddress): Promise<FolderRecord>;
  /** Creates every folder of the path that does not exist yet; a path that exists is `name-taken`. */
  createFolder(path: string): Promise<FolderRecord>;
  /** A name another folder in the same folder has, ignoring case, is `name-taken`. */
  renameFolder(folder: FolderAddress, newName: string): Promise<FolderRecord>;
  /**
   * Moves the folder with everything in it. A move into itself or into a folder below it is
   * `validation` with the rule `folder-cycle`. The pages' etags and times stay.
   */
  moveFolder(folder: FolderAddress, target: FolderTarget): Promise<FolderRecord>;
  /** Deletes the folder, the folders below it and every page in them, and returns what went. */
  deleteFolder(folder: FolderAddress): Promise<FolderDeletion>;
  /**
   * Archives or unarchives the folder with every folder and page below it. Unarchiving a folder
   * whose parent is archived is `archived`. Etags and times stay.
   */
  setFolderArchived(folder: FolderAddress, archived: boolean): Promise<FolderArchive>;
  /** The ids of the folders the Docs tree shows closed. */
  listCollapsedFolders(): Promise<number[]>;
  /** Marks the folders closed or open in the Docs tree; an id no folder has is skipped. */
  setFoldersCollapsed(ids: readonly number[], collapsed: boolean): Promise<void>;

  /**
   * The pages without their bodies, in tree order: in each folder the pages of its folders first,
   * then its own, sorted by name. With `folder`, only those in that folder and below it. Without
   * `includeArchived`, only the live pages.
   */
  listPages(filter?: PageFilter): Promise<PageSummary[]>;
  /** Every page with its body, in tree order, read at one moment; archived ones on request. */
  readAllPages(filter?: Omit<PageFilter, "folder">): Promise<PageRecord[]>;
  getPage(page: PageAddress): Promise<PageRecord>;
  /** Created and updated at `now`, at the top level unless it names a folder. */
  createPage(page: NewPage, now: number): Promise<PageRecord>;
  /**
   * Replaces the body and gives the page a new etag, in one statement that checks the etag the
   * write was based on: `ifEtag` when given, so a page with another etag fails with `conflict`. An
   * empty body is stored as null. `updated` becomes `now`, or a millisecond after its last value
   * when that is later. When `reanchor` is provided, re-anchors the page's threads in the same
   * write transaction, updating only threads whose anchors changed.
   */
  writePageBody(
    page: PageAddress,
    body: string | null,
    now: number,
    ifEtag?: string,
    reanchor?: PageThreadReanchor,
  ): Promise<PageRecord>;
  /** Gives the page a new etag and update time, as a body write does. */
  renamePage(page: PageAddress, newName: string, now: number): Promise<PageRecord>;
  /** Writes only the page's folder: its etag and `updated` stay. */
  movePage(page: PageAddress, folder: FolderTarget): Promise<PageRecord>;
  /**
   * Archives or unarchives the page alone. Unarchiving a page whose folder is archived moves it to
   * the top level. Its etag and `updated` stay.
   */
  setPageArchived(page: PageAddress, archived: boolean): Promise<PageRecord>;
  deletePage(page: PageAddress): Promise<PageDeletion>;

  // Page comment threads and ticket comments.

  /**
   * Page threads matching `filter`, ordered oldest-created first (`created ASC, id ASC`). When
   * `page` is given and does not exist, fails with `not-found`.
   */
  listPageThreads(filter?: PageThreadFilter): Promise<PageThread[]>;
  getPageThread(id: number): Promise<PageThread>;
  /**
   * Creates a thread on `page` with `anchors` and an opening comment at `now`. With `inbox`, the
   * comment gets an inbox item in the same transaction; so does the comment of the two writes below.
   */
  createPageThread(
    page: PageAddress,
    anchors: readonly PageThreadAnchor[],
    body: string,
    author: string | null,
    now: number,
    inbox?: boolean,
  ): Promise<PageThread>;
  /** Appends a reply to the thread and advances its `updated` monotonically. */
  replyToPageThread(
    id: number,
    body: string,
    author: string | null,
    now: number,
    inbox?: boolean,
  ): Promise<PageThread>;
  /** Sets the thread's resolved flag; advances `updated` monotonically when the flag changes. */
  setPageThreadResolved(id: number, resolved: boolean, now: number): Promise<PageThread>;
  deletePageThread(id: number): Promise<PageThreadDeletion>;
  /** Open thread counts keyed by `pageId`, omitting pages with 0 open threads. */
  countOpenPageThreads(): Promise<Record<number, number>>;
  /** Open threads on `pageId`; 0 for a page that has none or does not exist. */
  countOpenThreadsOnPage(pageId: number): Promise<number>;

  /** Comments on `ticketId` in chronological order (`id ASC`). Fails with `not-found` if missing. */
  listTicketComments(ticketId: number): Promise<TicketComment[]>;
  addTicketComment(
    ticketId: number,
    body: string,
    author: string | null,
    now: number,
    inbox?: boolean,
  ): Promise<TicketComment>;
  deleteTicketComment(id: number): Promise<TicketCommentDeletion>;
  countTicketComments(ticketId: number): Promise<number>;
  /** The highest comment id of each ticket that has a comment, by ticket id. */
  lastTicketCommentIds(): Promise<Record<number, number>>;

  /**
   * Calls `visit` with each ticket, page, ticket comment and page comment that `filter` keeps,
   * one row at a time inside one read transaction: tickets, then pages, then ticket comments, then
   * page comments, each kind by id. `visit` runs inside the transaction and must not wait on
   * anything; a throw from it ends the read and rejects the promise. Every page thread is read,
   * resolved or not. An unknown folder or status fails as `listPages` and `listTickets` do.
   */
  visitSearchRows(filter: SearchRowFilter, visit: (row: SearchRow) => void): Promise<void>;

  // The Inbox: comments flagged for the user. Deleting a comment deletes its item.

  /** Items newest first, `all` by default, leaving out those on archived pages. */
  listInboxItems(status?: InboxStatusFilter): Promise<InboxItem[]>;
  /**
   * Marks the target's items read at `now`, or unread; an item already so is left as it is. Returns
   * how many items changed. An item id that does not exist is `not-found`.
   */
  markInboxItems(target: InboxMarkTarget, read: boolean, now: number): Promise<number>;

  // Project settings. The name is `renameProject`. A setting given `undefined` is removed, so its
  // default applies. A write changes its own row and reads no other.
  getProjectSettings(): Promise<StoredProjectSettings>;
  setStartupPage(page: StartupPage | undefined): Promise<void>;
  setProjectTheme(theme: string | undefined): Promise<void>;
  setHideDoneAfterDays(days: number | undefined): Promise<void>;

  close(): Promise<void>;
}
