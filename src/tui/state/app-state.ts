import { changesBlocks } from "../../core/dependencies.ts";
import { pagePath } from "../../core/doc-path.ts";
import { type DocSelection, sameSelection } from "../../core/doc-tree.ts";
import type {
  PageThread,
  PageThreadAnchor,
  PageThreadDeletion,
  TicketComment,
  TicketCommentDeletion,
} from "../../core/entities/comment.ts";
import {
  checkFolderName,
  type FolderDeletion,
  type FolderRecord,
} from "../../core/entities/folder.ts";
import type { InboxItem, InboxMarkTarget } from "../../core/entities/inbox.ts";
import type {
  MilestoneChange,
  MilestoneDeletion,
  MilestoneRecord,
} from "../../core/entities/milestone.ts";
import {
  type PageDeletion,
  type PageRecord,
  type PageSummary,
  pageNotFound,
} from "../../core/entities/page.ts";
import type { NewPlan, PlanChange, PlanDeletion, PlanRecord } from "../../core/entities/plan.ts";
import { DEFAULT_STARTUP_PAGE, hideDoneBefore } from "../../core/entities/project.ts";
import {
  type StatusRecord,
  type StatusRemoval,
  sameStatusName,
} from "../../core/entities/status.ts";
import {
  type NewTicket,
  type TicketChange,
  type TicketDeletion,
  type TicketRecord,
  ticketNotFound,
} from "../../core/entities/ticket.ts";
import { HacopaError } from "../../core/errors.ts";
import { ICONS, type Icons } from "../../core/icons.ts";
import { toggleTask } from "../../core/markdown/segments.ts";
import { type OpenCandidate, type OpenTarget, resolveOpenTarget } from "../../core/open-target.ts";
import {
  type ProjectSettingChange,
  type SettingEntry,
  USER_SETTING_DEFAULTS,
  type UserSettingKey,
  type UserSettings,
} from "../../core/settings.ts";
import { appliedTheme, unknownThemeNotice } from "../../core/themes/names.ts";
import type { Theme } from "../../core/themes/tokens.ts";
import { updateNotice } from "../../core/update-check.ts";
import type { Logger } from "../../log/logger.ts";
import {
  type AgentSkillTarget,
  agentSkillTargets,
  installAgentSkills,
  removeAgentSkills,
  setAgentSkills,
} from "../../service/agent-skills.ts";
import {
  addTicketComment,
  countOpenPageThreads,
  createPageThread,
  deletePageThread,
  deleteTicketComment,
  lastTicketCommentIds,
  listPageThreads,
  listTicketComments,
  reopenPageThread,
  replyToPageThread,
  resolvePageThread,
} from "../../service/comments.ts";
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
} from "../../service/folders.ts";
import { listInboxItems, markInboxItems } from "../../service/inbox.ts";
import {
  createMilestone,
  deleteMilestone,
  listMilestones,
  moveMilestone,
  updateMilestone,
} from "../../service/milestones.ts";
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
} from "../../service/pages.ts";
import { createPlan, deletePlan, listPlans, updatePlan } from "../../service/plans.ts";
import {
  createProject,
  dataFolderOf,
  defaultNameFor,
  linkFolder,
  listProjects,
  openProject,
  type Project,
  type ProjectHandle,
} from "../../service/projects.ts";
import { checkProjectSchema } from "../../service/schema.ts";
import { listProjectSettings, setProjectSetting } from "../../service/settings.ts";
import {
  addStatus,
  listStatuses,
  moveStatus,
  removeStatus,
  renameStatus,
  setStartingStatus,
} from "../../service/statuses.ts";
import {
  createTicket,
  deleteTicket,
  getTicket,
  listTickets,
  moveTicket,
  updateTicket,
} from "../../service/tickets.ts";
import type { UpdateNews } from "../../service/update-check.ts";
import { setUserSetting, userSettings, userSettingsFile } from "../../service/user-settings.ts";
import { type DiagramViewState, diagramViewStart, drawnDiagram } from "./diagram-view.ts";
import {
  DOCS_PAGE_START,
  type DocsData,
  type DocsPageState,
  type DocsView,
  docsPageAfter,
  docsPageFiltered,
  docsPageOn,
  docsPageSelecting,
  isFiltering,
  pageOf,
  shownRow,
} from "./docs.ts";
import { revealRow } from "./filter.ts";
import { hasUnread, INBOX_PAGE_START, type InboxPageState, type InboxSort } from "./inbox.ts";
import {
  filterMilestones,
  MILESTONES_PAGE_START,
  type MilestonesPageState,
  ticketCount,
} from "./milestones-page.ts";
import { brokenLinks, lostPaths } from "./page-links.ts";
import { type PlanViewState, planViewStart, removalChange } from "./plan-view.ts";
import { filterPlans, PLANS_PAGE_START, type PlansPageState } from "./plans-page.ts";
import {
  diffRefresh,
  EMPTY_REFRESH_CHANGES,
  type RefreshChanges,
  resolvePendingTicketComments,
  threadCommentMap,
  withHeldComments,
} from "./refresh-changes.ts";
import { placeInList, placeTicket, type TicketMove } from "./ticket-moves.ts";
import { onShow, selectionAfterChange, shownSelection, viewOrder } from "./ticket-selection.ts";
import {
  TICKET_TABLE_START,
  type TicketTableSort,
  type TicketTableState,
  tableSelection,
} from "./ticket-table.ts";
import {
  selectionAfter,
  TICKETS_PAGE_START,
  type TicketsPageState,
  type TicketView,
} from "./tickets.ts";

export type ScreenKind =
  | "tickets"
  | "milestones"
  | "plans"
  | "docs"
  | "inbox"
  | "start"
  | "dialog"
  | "settings"
  | "palette"
  | "help"
  | "ticket"
  | "ticket-form"
  | "doc"
  | "doc-editor"
  | "milestone"
  | "plan"
  | "plan-form"
  | "description"
  | "diagram"
  | "diagram-source"
  | "syntax";

/**
 * The kinds that need nothing but their kind; a ticket's detail comes from `pushTicket()`, a page's
 * view from `pushDoc()`, its editor from `pushDocEditor()`, a milestone's screen from
 * `pushMilestone()`, a plan's from `pushPlan()`, a description from `pushDescription()`, a
 * diagram's from `pushDiagram()` and its source from `pushDiagramSource()`.
 */
export type PlainScreenKind = Exclude<
  ScreenKind,
  | "ticket"
  | "doc"
  | "doc-editor"
  | "milestone"
  | "plan"
  | "description"
  | "diagram"
  | "diagram-source"
>;

/** Whose description a `description` screen shows: a stored plan's, or a milestone's. */
export type DescriptionOf = { readonly planId: number } | { readonly milestoneId: number };

export interface Screen {
  readonly id: number;
  readonly kind: ScreenKind;
  /** The ticket a `ticket` screen, a ticket's detail, shows, or a `ticket-form` screen edits. */
  readonly ticketId?: number;
  /**
   * The page a `doc` screen shows, a `doc-editor` screen edits, or whose diagram a `diagram` or
   * `diagram-source` screen shows.
   */
  readonly pageId?: number;
  /** Optional initial thread to activate and reveal when a `doc` screen opens. */
  readonly threadId?: number;
  /**
   * The milestone a `milestone` screen shows, whose tickets a `plan` screen with no `planId` lays
   * out, or whose description a `description` screen shows.
   */
  readonly milestoneId?: number;
  /**
   * The plan a `plan` screen shows, whose description a `description` screen shows, or a
   * `plan-form` screen edits; none for a new plan.
   */
  readonly planId?: number;
  /** What a `plan` screen shows of its plan. */
  readonly planView?: PlanViewState;
  /**
   * The index among the page's mermaid fences of the diagram a `diagram` screen shows, or whose
   * source a `diagram-source` screen shows.
   */
  readonly diagram?: number;
  /** What a `diagram` screen shows of its diagram. */
  readonly diagramView?: DiagramViewState;
}

/** A page's body as the service last read it. */
export interface PageBody {
  readonly etag: string;
  /** Null when the page is empty. */
  readonly body: string | null;
}

/** What the start page offers a folder that opens no project. */
export interface StartChoices {
  /** The name a project created here gets unless another is given. */
  readonly defaultName: string;
  /** The registered projects' names, which the folder can be linked to. */
  readonly projects: readonly string[];
  /** Where the projects' data lives, outside the folder. */
  readonly dataFolder: string;
}

/** An error notice is drawn in the theme's error colour. */
export type NoticeKind = "info" | "error";

/** The open project as the last load or write left it. */
export interface ProjectState {
  readonly handle: ProjectHandle;
  /** The name the database holds, which a rename elsewhere changes on the next refresh. */
  readonly name: string;
  readonly settings: readonly SettingEntry[];
  readonly statuses: readonly StatusRecord[];
  /** In rank order. */
  readonly tickets: readonly TicketRecord[];
  /**
   * A Done ticket last changed before this time is hidden from the Tickets page and the pickers;
   * null hides none. Counted from when the project was read or the setting last changed, so it
   * moves on only with a refresh, never by itself.
   */
  readonly hideDoneBefore: number | null;
  /**
   * In milestone order, each with its counts, which follow the tickets: they are read with the
   * tickets, on open, after every write that changes tickets or milestones and on refresh.
   */
  readonly milestones: readonly MilestoneRecord[];
  /**
   * By name ignoring case, each with its counts, which follow the tickets: they are read on open,
   * after every plan, ticket or milestone write and on refresh.
   */
  readonly plans: readonly PlanRecord[];
  /** In tree order. */
  readonly folders: readonly FolderRecord[];
  /** The folders the database holds closed, read on open and refresh; the Docs page starts with them. */
  readonly collapsedFolders: ReadonlySet<number>;
  /** In tree order, without their bodies. */
  readonly pages: readonly PageSummary[];
  /** The bodies of the pages on show, by page id, read when each is shown and on refresh. */
  readonly bodies: ReadonlyMap<number, PageBody>;
  /** Open page-thread counts by page id, read on open, refresh and after writes. */
  readonly openThreadCounts: Readonly<Record<number, number>>;
  /** Threads of the pages on show, by page id, read when each is shown and on refresh. */
  readonly pageThreads: ReadonlyMap<number, readonly PageThread[]>;
  /**
   * Every inbox item but those on archived pages, newest first: read on open, refresh, when the
   * Inbox is shown, after a docs write and after a mark; a delete drops the items it took.
   */
  readonly inboxItems: readonly InboxItem[];
  /** Comments of the tickets whose details are on show, by ticket id, read on open and refresh. */
  readonly ticketComments: ReadonlyMap<number, readonly TicketComment[]>;
}

export interface AppState {
  readonly project: ProjectState | null;
  /** The last entry is the screen on top. */
  readonly screens: readonly Screen[];
  readonly notice: string | null;
  /** What the notice is; `info` while there is none. */
  readonly noticeKind: NoticeKind;
  /**
   * Set once the open project's version stamp is not this hacopa's. No write runs while it is set,
   * and only loading another project clears it.
   */
  readonly readOnly: boolean;
  /** The project's theme, else the user's, else the default; the default for a name no theme has. */
  readonly theme: Theme;
  /** The icon set the user setting names. */
  readonly icons: Icons;
  /** Set when the start page is shown. */
  readonly start: StartChoices | null;
  /** The user settings the look was read from; the defaults when `settings.json` does not read. */
  readonly user: UserSettings;
  /** Where the hacopa skill can go for coding agents, read with the user settings. */
  readonly agentTargets: readonly AgentSkillTarget[];
  /** The full path of `settings.json`. */
  readonly settingsFile: string;
  /** The Tickets page's view and the selected ticket; loading another project starts them afresh. */
  readonly ticketsPage: TicketsPageState;
  /** The table's and the backlog's sorts, and the filter every view applies; they last until hacopa quits. */
  readonly ticketTable: TicketTableState;
  /** The Docs page's selection and closed folders; loading another project starts them afresh. */
  readonly docsPage: DocsPageState;
  /** The Inbox's filter and selected thread; loading another project starts them afresh. */
  readonly inboxPage: InboxPageState;
  /**
   * The Milestones page's selected milestone and the milestone screen's selected ticket; loading
   * another project starts them afresh.
   */
  readonly milestonesPage: MilestonesPageState;
  /** The Plans page's selected plan; loading another project starts it afresh. */
  readonly plansPage: PlansPageState;
  /** What changed on the last manual refresh; cleared on the next refresh or project load. */
  readonly refreshChanges: RefreshChanges;
  /** A release newer than this one, once the update check at start has found one. */
  readonly update: UpdateNews | null;
}

export interface AppActions {
  /**
   * Reads the project into the state and makes it the open one. False when the read failed, which
   * leaves the open project as it was.
   */
  load(project: ProjectHandle): Promise<boolean>;
  /**
   * Opens the project, loads it and shows its startup page; the project open before it is closed.
   * False when it did not open or load; the notice says why, and its handle is closed.
   */
  open(project: Project): Promise<boolean>;
  /** Reads what the start page offers and shows it. */
  showStart(): void;
  /**
   * Creates a project for the working directory, as `hacopa init` does, and opens it. A refusal
   * comes back as the message for the name field; any other failure is the notice.
   */
  createProject(name: string): Promise<string | undefined>;
  /** Links the working directory to the named project, as `hacopa init --link` does, and opens it. */
  linkProject(name: string): Promise<boolean>;
  /**
   * Reads everything the state holds again, the user settings included. False when the project's
   * read failed; with no project open it reads only the theme and the icons, and is false when the
   * settings file does not read.
   */
  refresh(): Promise<boolean>;
  /** Undefined when the write was refused or failed; the notice says why. */
  createTicket(ticket: NewTicket): Promise<TicketRecord | undefined>;
  updateTicket(
    id: number,
    change: TicketChange,
    ifEtag?: string,
  ): Promise<TicketRecord | undefined>;
  pushScreen(kind: PlainScreenKind): Screen;
  /** Replaces the top screen, or pushes one onto an empty stack. */
  replaceScreen(kind: PlainScreenKind): Screen;
  popScreen(): void;
  /** Pushes the detail of a ticket. */
  pushTicket(id: number): Screen;
  /**
   * Pushes the ticket's detail, the page's view, the plan's screen or the milestone's screen over
   * the page below, selecting a ticket or page there too, so `escape` leaves it for that page. A
   * target the project does not have becomes the notice.
   */
  showTarget(target: OpenTarget): void;
  /** Resolves once the writes queued so far have run, so the project can close without losing one. */
  settled(): Promise<void>;
  /**
   * Makes the page the only screen. A page of that kind at the bottom of the stack stays, with its
   * state, and the screens over it close; any other stack gives way to a new page.
   */
  showPage(kind: PlainScreenKind): void;
  /** Shows the Inbox's items of the status given; the selection stays. */
  filterInbox(filter: InboxPageState["filter"]): void;
  /**
   * Keeps the Inbox's rows that hold every word of `query`. The selection stays; while the filter
   * hides it, the cursor is on the first row.
   */
  queryInbox(query: string): void;
  /** `null` is the latest change first. */
  sortInbox(sort: InboxSort | null): void;
  /** Selects the item on the Inbox's row `index`. */
  selectInboxItem(id: number, index: number): void;
  /** Marks the target's items read or unread, and reads the items again. */
  markInbox(target: InboxMarkTarget, read: boolean): Promise<void>;
  /**
   * Marks the thread's or ticket's unread items read, now that the user sees its comments. Writes
   * nothing when the state holds none, and nothing while read-only, with no notice.
   */
  readInbox(target: { readonly thread: number } | { readonly ticket: number }): void;
  showNotice(text: string, kind?: NoticeKind): void;
  /** Keeps the newer release for the settings, and says so in the notice unless one is on show. */
  showUpdate(news: UpdateNews): void;
  /** Shows the view on the Tickets page; the selection stays. */
  showTicketsView(view: TicketView): void;
  /**
   * Selects a ticket by id, shared by every view; `null` selects none. One the Tickets page hides
   * hands the selection on to a ticket it shows (`shownSelection()`).
   */
  selectTicket(id: number | null): void;
  clearNotice(): void;
  /** Shows the error as the notice and logs it. */
  showError(error: unknown): void;

  // The table's and the backlog's sorts, and the filter.
  /** `null` is rank order. */
  sortTicketTable(sort: TicketTableSort | null): void;
  /** `null` is rank order. */
  sortBacklog(sort: TicketTableSort | null): void;
  filterTicketTable(filter: string): void;

  // The settings screen's writes. Each resolves to the message of a refused or failed write, which
  // the screen shows under its field, or to undefined once the value is saved.
  /** `undefined` removes the key, so its default applies. */
  setUserSetting(key: UserSettingKey, value: unknown): Promise<string | undefined>;
  /** Installs the skill for these agents and removes it from the others; none is the answer no. */
  setAgentSkills(ids: readonly string[]): Promise<string | undefined>;
  /** Installs the skill for one agent, or removes it, beside the others as they are when it runs. */
  setAgentSkill(agent: string, installed: boolean): Promise<string | undefined>;
  setProjectSetting(change: ProjectSettingChange): Promise<string | undefined>;
  setStartingStatus(name: string): Promise<string | undefined>;

  // The status editor's writes. Add and rename resolve to the refusal's message, which the editor's
  // dialog shows under its field, or to undefined once saved; a move or a removal that fails or is
  // refused resolves to undefined and shows why as the notice.
  addStatus(name: string, category: string): Promise<string | undefined>;
  renameStatus(name: string, newName: string): Promise<string | undefined>;
  /**
   * Swaps the status with its neighbour, one up for -1 and one down for 1, as the order stands when
   * the write runs, so moves made in a row each see the one before. A status at that end, or one
   * that is gone, stays where it is and writes nothing.
   */
  moveStatusBy(id: number, step: 1 | -1): Promise<readonly StatusRecord[] | undefined>;
  /** Moves the status's tickets to `moveTo`, or to Backlog when it is not given. */
  removeStatus(name: string, moveTo?: string): Promise<StatusRemoval | undefined>;

  // Reordering tickets.
  /**
   * Moves the ticket within the list `within` gives of the tickets in rank order (all of them unless
   * given), as the list stands when its turn in the queue comes, so moves made in a row each see the
   * one before. A ticket already at that end writes nothing. Either way the ticket becomes the
   * selection, and its record comes back: the one the service returned, its etag and `updated`
   * kept, or the one held. A move that is refused or fails, or of a ticket the list does not hold,
   * leaves the selection alone and resolves to undefined.
   */
  moveTicket(
    id: number,
    move: TicketMove,
    within?: (tickets: readonly TicketRecord[]) => readonly TicketRecord[],
  ): Promise<TicketRecord | undefined>;

  // Status change and delete. Each leaves the ticket acted on selected while the view on show lists
  // it, else hands the selection on (`selectionAfterChange()`).
  /**
   * Puts the ticket in the status, with the etag the state holds. The status it is in already
   * writes nothing. A ticket changed elsewhere is read again and keeps its status: the notice says
   * so, and it resolves to undefined.
   */
  changeTicketStatus(id: number, status: string): Promise<TicketRecord | undefined>;
  /**
   * Deletes the ticket, reads the tickets again and closes every detail of it; the notice says how
   * many tickets lost a dependency.
   */
  deleteTicket(id: number): Promise<TicketDeletion | undefined>;
  /** Adds a comment to a ticket, defaulting author to the user setting `name` or `null`. */
  addTicketComment(ticketId: number, body: string): Promise<TicketComment | undefined>;
  /** Deletes a comment from a ticket and updates the comments held for it. */
  deleteTicketComment(
    ticketId: number,
    commentId: number,
  ): Promise<TicketCommentDeletion | undefined>;

  // The ticket form. Its writes resolve to the saved record, or to a `validation` or `conflict`
  // refusal, which the form shows or asks about; any other failure is the notice and resolves to
  // undefined.
  /** Pushes the form: an edit of the ticket, or a new ticket when no id is given. */
  pushTicketForm(id?: number): Screen;
  /** Takes the screen off the stack wherever it stands. */
  closeScreen(id: number): void;
  /** Closes every screen over the one with this id, if it is still on the stack. */
  closeOver(id: number): void;
  /**
   * Reads the statuses, the tickets and the milestones again through the service, and gives back
   * the ticket.
   */
  readTicket(id: number): Promise<TicketRecord | undefined>;
  /** Creates the ticket, at the end of the order, and selects it. */
  saveNewTicket(ticket: NewTicket): Promise<TicketSave | undefined>;
  /** Changes the ticket if its etag is still `ifEtag`. */
  saveTicket(id: number, change: TicketChange, ifEtag: string): Promise<TicketSave | undefined>;

  // The Docs page. A new page or folder becomes the selection, and a moved or renamed one stays it, with the
  // folders that hold it opened and a filter that hides it cleared, so the tree shows it.
  /** Selects a row of the tree, and reads a page's body through the service. */
  selectDoc(selection: DocSelection | null): void;
  /**
   * Shows the Docs tree's pages and folders whose path holds every word of `query`, with the
   * folders above them, all open. A selection it hides moves to the first page it shows; with the
   * filter gone, the folders that hold the selection open.
   */
  filterDocs(query: string): void;
  /** Shows the live or the archived folders and pages; the selection stays while that view shows it. */
  showDocsView(view: DocsView): void;
  /**
   * Opens or closes a folder; a selection that closing hides moves to the folder. Does nothing
   * while a filter is on.
   */
  setFolderOpen(id: number, open: boolean): void;
  /** Pushes a page's view, and reads its body and threads through the service. */
  pushDoc(id: number, options?: { readonly threadId?: number }): Screen;
  /** Creates a new comment thread on a page, defaulting author to user setting `name` or `null`. */
  createPageThread(
    pageId: number,
    anchors: readonly PageThreadAnchor[],
    body: string,
  ): Promise<PageThread | undefined>;
  /** Replies to an existing page comment thread. */
  replyToPageThread(threadId: number, body: string): Promise<PageThread | undefined>;
  /** Resolves a page comment thread and updates open-thread counts. */
  resolvePageThread(threadId: number): Promise<PageThread | undefined>;
  /** Reopens a resolved page comment thread and updates open-thread counts. */
  reopenPageThread(threadId: number): Promise<PageThread | undefined>;
  /** Deletes a page comment thread and updates open-thread counts. */
  deletePageThread(threadId: number): Promise<PageThreadDeletion | undefined>;
  // Create and rename resolve to the refusal's message, for the name field, or to undefined once
  // saved; a page's create resolves to the page it made instead.
  createPage(name: string, folder: number | null): Promise<PageCreation>;
  createFolder(name: string, parent: number | null): Promise<string | undefined>;
  renamePage(id: number, name: string): Promise<string | undefined>;
  renameFolder(id: number, name: string): Promise<string | undefined>;
  /** `null` is the top level. */
  movePage(id: number, folder: number | null): Promise<PageRecord | undefined>;
  moveFolder(id: number, target: number | null): Promise<FolderRecord | undefined>;
  deletePage(id: number): Promise<PageDeletion | undefined>;
  /** Deletes the folder with the folders and pages below it. */
  deleteFolder(id: number): Promise<FolderDeletion | undefined>;
  /**
   * Archives or unarchives a page alone, or a folder with every folder and page below it. An archive
   * hands the selection on, as the row leaves the view on show; an unarchive selects the row in Live.
   */
  setDocArchived(row: DocSelection, archived: boolean): Promise<void>;

  // The page editor. Its save resolves to the saved page, or to a `conflict` refusal, which the
  // editor asks about; any other failure is the notice and resolves to undefined. A page deleted
  // elsewhere leaves its editor open.
  /** Pushes the page's editor, and reads its body through the service when the state lacks it. */
  pushDocEditor(id: number): Screen;
  /** Writes the whole body if the page's etag is still `ifEtag`; the state keeps what it returns. */
  savePageBody(id: number, body: string | null, ifEtag: string): Promise<PageSave | undefined>;
  /** Reads the page, the folders and the pages again through the service, and gives back the page. */
  readPage(id: number): Promise<PageRecord | undefined>;
  /**
   * Ticks or unticks the task whose box is on `taskLine`, 0-based, in the body with the etag `seen`,
   * the one on screen when the user ticked. When its turn comes it writes the body the state holds
   * against that body's etag, if that body is `seen` or came from it by ticks alone; otherwise it
   * writes nothing. A conflict writes nothing, reads the page again and says so in the notice; it
   * resolves to undefined, as a failure or a skipped tick does.
   */
  tickTask(id: number, taskLine: number, seen: string): Promise<PageRecord | undefined>;

  // The Milestones page. A write names its milestone by id and finds its name as the store holds it
  // in its own turn, so a rename elsewhere does not make it miss; a milestone deleted elsewhere is
  // read away, with the tickets, before the failure becomes the notice. The form's writes resolve to
  // the saved record, or to a `validation`, `name-taken` or `conflict` refusal for the form to show
  // or ask about; any other failure is the notice and resolves to undefined.
  /** Pushes the milestone's screen, its cursor on its first ticket. */
  pushMilestone(id: number): Screen;
  /** Selects the milestone on the Milestones page's row `index`. */
  /**
   * Keeps the Milestones page's rows whose name or date holds every word of `query`. The selection
   * stays; while the filter hides it, the cursor is on the first row.
   */
  queryMilestones(query: string): void;
  selectMilestone(id: number, index: number): void;
  /** Selects the ticket on the milestone screen's row `index`. */
  selectMilestoneTicket(id: number, index: number): void;
  /** Creates the milestone at the end of the order, and selects it. */
  createMilestone(
    name: string,
    date: string | null,
    description?: string | null,
  ): Promise<MilestoneSave | undefined>;
  /**
   * Sets the milestone's fields, as the change gives them, in one write against `ifEtag`, the etag
   * the form loaded.
   */
  editMilestone(
    id: number,
    change: MilestoneChange,
    ifEtag: string,
  ): Promise<MilestoneSave | undefined>;
  /**
   * Reads the milestones and the tickets again through the service, and gives back the milestone; one
   * deleted elsewhere is the notice and gives undefined.
   */
  readMilestone(id: number): Promise<MilestoneRecord | undefined>;
  /**
   * Swaps the milestone with its neighbour, one up for -1 and one down for 1, as the order stands
   * when the write runs, and keeps it selected. One at that end stays where it is and writes nothing.
   */
  moveMilestoneBy(id: number, step: 1 | -1): Promise<readonly MilestoneRecord[] | undefined>;
  /** Deletes the milestone, which clears it from its tickets; the notice says how many. */
  deleteMilestone(id: number): Promise<MilestoneDeletion | undefined>;

  // The Plans page. A write names its plan by id and finds its name as the store holds it in its own
  // turn, as a milestone write does; a plan deleted elsewhere is read away before its failure is the
  // notice.
  /** Selects the plan on the Plans page's row `index`. */
  /**
   * Keeps the Plans page's rows whose name holds every word of `query`. The selection stays; while
   * the filter hides it, the cursor is on the first row.
   */
  queryPlans(query: string): void;
  selectPlan(id: number, index: number): void;
  /** Pushes the plan form on the plan, or on a new plan without an id. */
  pushPlanForm(id?: number): Screen;
  /** Creates the plan, and selects it. */
  createPlan(plan: NewPlan): Promise<PlanSave | undefined>;
  /** Changes the plan in one write against `ifEtag`, the etag of the record the form loaded. */
  savePlan(id: number, change: PlanChange, ifEtag: string): Promise<PlanSave | undefined>;
  /**
   * Reads the tickets, the milestones and the plans again through the service, and gives back the
   * plan; one deleted since is the notice.
   */
  readPlan(id: number): Promise<PlanRecord | undefined>;
  deletePlan(id: number): Promise<PlanDeletion | undefined>;
  /** Pushes the plan's screen, its first card in layout order selected and traced. */
  pushPlan(id: number): Screen;
  /** Pushes a plan screen over the milestone's tickets, a plan that nothing stores. */
  pushMilestonePlan(id: number): Screen;
  /** Pushes the overlay that shows a plan's or a milestone's description. */
  pushDescription(of: DescriptionOf): Screen;
  /** Sets what the plan screen of `screenId` shows. */
  setPlanView(screenId: number, view: PlanViewState): void;
  /**
   * Pushes the diagram of the page's mermaid fence at `index`, nothing focused. When the state holds
   * the page's body and that fence is no drawn diagram, it pushes nothing and the notice says so.
   */
  pushDiagram(pageId: number, index: number): Screen | undefined;
  /** Sets what the diagram screen of `screenId` shows. */
  setDiagramView(screenId: number, view: DiagramViewState): void;
  /** Pushes the overlay that shows the source of the page's diagram at `index`. */
  pushDiagramSource(pageId: number, index: number): Screen;
  /**
   * Takes the ticket out of the plan in one write against the etag of `plan`, the record the view
   * loaded. When the plan changed elsewhere or the ticket was deleted elsewhere, the tickets, the
   * milestones and the plans are read again and the notice says so.
   */
  removeFromPlan(plan: PlanRecord, ticketId: number): Promise<PlanRecord | undefined>;
}

/** What a ticket form's write came to. */
export type TicketSave = { readonly saved: TicketRecord } | { readonly refused: HacopaError };

/** What a page's create came to: the page, or the refusal's message for the name field. */
export type PageCreation = { readonly created: PageRecord } | { readonly refused: string };

/** What a page editor's save came to. */
export type PageSave = { readonly saved: PageRecord } | { readonly refused: HacopaError };

/** What a milestone form's write came to. */
export type MilestoneSave = { readonly saved: MilestoneRecord } | { readonly refused: HacopaError };

/** What a plan form's write came to. */
export type PlanSave = { readonly saved: PlanRecord } | { readonly refused: HacopaError };

export interface AppStore {
  getState(): AppState;
  /** Returns the function that unsubscribes. */
  subscribe(listener: () => void): () => void;
  readonly actions: AppActions;
}

export const RESTART_NOTICE =
  "the project database is from a newer hacopa; restart hacopa to keep editing";
export const NO_PROJECT_NOTICE = "no project is open";

type Env = Readonly<Record<string, string | undefined>>;

const NO_CHOICES: StartChoices = { defaultName: "", projects: [], dataFolder: "" };

/** A handle no longer used; a failure to close it changes nothing the app shows. */
async function closeQuietly(handle: ProjectHandle): Promise<void> {
  try {
    await handle.close();
  } catch {}
}

type Appearance = Pick<AppState, "theme" | "icons" | "user" | "agentTargets">;

function isNewerSchema(error: HacopaError): boolean {
  const { found, expected } = error.details;
  return typeof found === "number" && typeof expected === "number" && found > expected;
}

function projectTheme(settings: readonly SettingEntry[]): string | undefined {
  const theme = settings.find((entry) => entry.key === "theme")?.value;
  return typeof theme === "string" ? theme : undefined;
}

function doneCutoff(settings: readonly SettingEntry[], now: number): number | null {
  const days = settings.find((entry) => entry.key === "hideDoneAfterDays")?.value;
  return hideDoneBefore(typeof days === "number" ? days : undefined, now);
}

function projectName(handle: ProjectHandle, settings: readonly SettingEntry[]): string {
  const name = settings.find((entry) => entry.key === "name")?.value;
  return typeof name === "string" ? name : handle.name;
}

/** Every thing of the target's kind, with the name an open command addresses it by. */
function openCandidates(project: ProjectState, target: OpenTarget): readonly OpenCandidate[] {
  switch (target.kind) {
    case "ticket":
      return project.tickets.map(({ id, title }) => ({ id, name: title }));
    case "page":
      return project.pages.map((page) => ({ id: page.id, name: pagePath(page) }));
    case "plan":
      return project.plans;
    case "milestone":
      return project.milestones;
  }
}

/** The page the project setting `startupPage` names: `board` is on the Tickets page. */
function startupPage(project: ProjectState): PlainScreenKind {
  const page =
    project.settings.find((entry) => entry.key === "startupPage")?.value ?? DEFAULT_STARTUP_PAGE;
  return page === "docs" ? "docs" : "tickets";
}

/** A refusal of the name or the folder, worded for the name field. */
function nameFieldMessage(error: HacopaError): string {
  const { name } = error.details;
  return error.code === "name-taken" && typeof name === "string"
    ? `a project named "${name}" exists; choose another name`
    : error.message;
}

function deletedNotice(ids: readonly number[]): string {
  return ids.length === 1
    ? `#${ids[0]} was deleted`
    : `${ids.map((id) => `#${id}`).join(", ")} were deleted`;
}

function deletionNotice(deletion: TicketDeletion): string {
  const lost = deletion.changedTicketIds.length;
  const deleted = `#${deletion.deleted.id} deleted`;
  if (lost === 0) return deleted;
  return `${deleted}; ${lost} ${lost === 1 ? "ticket" : "tickets"} lost a dependency`;
}

function tickConflictNotice(name: string | undefined): string {
  const page = name === undefined ? "the page" : `page "${name}"`;
  return `${page} changed elsewhere and was read again; nothing was ticked`;
}

function statusConflictNotice(id: number): string {
  return `#${id} changed elsewhere, so its status was not changed; it now shows as saved`;
}

/** A written page's body, as the state keeps it. */
function bodyOf(page: PageRecord): { readonly id: number } & PageBody {
  return { id: page.id, etag: page.etag, body: page.body };
}

function deletedPagesNotice(names: readonly string[]): string {
  return names.length === 1
    ? `page "${names[0]}" was deleted`
    : `${names.length} pages were deleted`;
}

/** The notice of a write that left `count` links pointing nowhere, or none when it left none. */
function brokenLinksNotice(what: string, count: number): { notice?: string } {
  if (count === 0) return {};
  return { notice: `${what}; ${count} ${count === 1 ? "link points" : "links point"} nowhere` };
}

/** The failure of a count of the links a write left pointing nowhere, made after the write. */
interface LinkCount {
  failure?: { readonly error: unknown; readonly handle: ProjectHandle };
}

/** Every page's threads, those of archived pages included. */
const ALL_THREADS = { status: "all", includeArchived: true } as const;

/**
 * A docs write that can change pages' paths (a page's or a folder's rename or move), with the links
 * it left pointing nowhere counted against the paths the store holds just before it, not the
 * state's. The write is done once it resolves, so a count that fails only loses its notice; its
 * error goes to `counted`, for the caller to report once the write's own outcome is known.
 */
function pathChange<T>(
  write: (handle: ProjectHandle) => Promise<T>,
  counted: LinkCount,
): (handle: ProjectHandle) => Promise<{ value: T; broken: number }> {
  return async (handle) => {
    const before = await listPages(handle, undefined, true);
    const value = await write(handle);
    let broken = 0;
    try {
      const lost = lostPaths(before, await listPages(handle, undefined, true));
      if (lost.size > 0) broken = brokenLinks(await readAllPages(handle), lost);
    } catch (error) {
      counted.failure = { error, handle };
    }
    return { value, broken };
  };
}

function goneDiagramsNotice(names: readonly string[]): string {
  return names.length === 1
    ? `the diagram is gone from page "${names[0]}"`
    : `diagrams are gone from ${names.length} pages`;
}

function deletedMilestonesNotice(names: readonly string[]): string {
  return names.length === 1
    ? `milestone "${names[0]}" was deleted`
    : `${names.length} milestones were deleted`;
}

function deletedPlansNotice(names: readonly string[]): string {
  return names.length === 1
    ? `plan "${names[0]}" was deleted`
    : `${names.length} plans were deleted`;
}

function milestoneDeletionNotice(deletion: MilestoneDeletion): string {
  const left = deletion.changedTicketIds.length;
  const deleted = `milestone "${deletion.deleted.name}" deleted`;
  return left === 0 ? deleted : `${deleted}; ${ticketCount(left)} left it`;
}

function folderDeletionNotice(deletion: FolderDeletion): string {
  const { folders, pages } = deletion;
  const deleted = `folder "${deletion.deleted.name}" deleted`;
  if (folders.length === 0 && pages.length === 0) return deleted;
  const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
  return `${deleted} with ${count(folders.length, "folder")} and ${count(pages.length, "page")}`;
}

/**
 * Closes the details of tickets, the views of pages and the screens of milestones and plans the
 * project no longer holds, and the diagrams whose fence is no drawn diagram in the body the state
 * holds, wherever they stand on the stack, and says which went, unless the same change brought a
 * notice of its own. Another project closes every one of them, with no notice.
 */
function withoutGoneDetails(before: AppState, next: AppState): Partial<AppState> {
  const detail = (screen: Screen) =>
    screen.kind === "ticket" ||
    screen.kind === "doc" ||
    screen.kind === "milestone" ||
    screen.kind === "plan" ||
    screen.kind === "description" ||
    isDiagram(screen);
  if (!next.screens.some(detail)) return {};
  const tickets = new Set(next.project?.tickets.map((ticket) => ticket.id));
  const pages = new Set(next.project?.pages.map((page) => page.id));
  const milestones = new Set(next.project?.milestones.map((milestone) => milestone.id));
  const plans = new Set(next.project?.plans.map((plan) => plan.id));
  const sameProject = before.project !== null && before.project.handle === next.project?.handle;
  const goneTicket = (screen: Screen) =>
    screen.kind === "ticket" &&
    (!sameProject || screen.ticketId === undefined || !tickets.has(screen.ticketId));
  const gonePage = (screen: Screen) =>
    (screen.kind === "doc" || isDiagram(screen)) &&
    (!sameProject || screen.pageId === undefined || !pages.has(screen.pageId));
  const goneDiagram = (screen: Screen) => {
    if (!isDiagram(screen) || screen.pageId === undefined) return false;
    const held = next.project?.bodies.get(screen.pageId);
    return held !== undefined && drawnDiagram(held.body, screen.diagram ?? -1) === undefined;
  };
  const ofMilestone = (screen: Screen) =>
    (screen.kind === "plan" || screen.kind === "description") &&
    screen.planId === undefined &&
    screen.milestoneId !== undefined;
  const ofPlan = (screen: Screen) =>
    (screen.kind === "plan" || screen.kind === "description") && !ofMilestone(screen);
  const goneMilestone = (screen: Screen) =>
    (screen.kind === "milestone" || ofMilestone(screen)) &&
    (!sameProject || screen.milestoneId === undefined || !milestones.has(screen.milestoneId));
  const gonePlan = (screen: Screen) =>
    ofPlan(screen) && (!sameProject || screen.planId === undefined || !plans.has(screen.planId));
  const gone = next.screens.filter(
    (screen) =>
      goneTicket(screen) ||
      gonePage(screen) ||
      goneDiagram(screen) ||
      goneMilestone(screen) ||
      gonePlan(screen),
  );
  if (gone.length === 0) return {};
  const screens = next.screens.filter((screen) => !gone.includes(screen));
  const ids = [...new Set(gone.flatMap((screen) => screen.ticketId ?? []))].sort((a, b) => a - b);
  const namesOf = (ids: ReadonlySet<number>) =>
    (before.project?.pages ?? []).filter((page) => ids.has(page.id)).map((page) => page.name);
  const names = namesOf(new Set(gone.flatMap((s) => (gonePage(s) ? (s.pageId ?? []) : []))));
  const diagramNames = namesOf(
    new Set(gone.flatMap((s) => (gonePage(s) ? [] : isDiagram(s) ? (s.pageId ?? []) : []))),
  );
  const milestoneIds = new Set(gone.flatMap((screen) => screen.milestoneId ?? []));
  const milestoneNames = (before.project?.milestones ?? [])
    .filter((milestone) => milestoneIds.has(milestone.id))
    .map((milestone) => milestone.name);
  const planIds = new Set(gone.flatMap((screen) => (ofPlan(screen) ? (screen.planId ?? []) : [])));
  const planNames = (before.project?.plans ?? [])
    .filter((plan) => planIds.has(plan.id))
    .map((plan) => plan.name);
  const notices = [
    ...(ids.length === 0 ? [] : [deletedNotice(ids)]),
    ...(names.length === 0 ? [] : [deletedPagesNotice(names)]),
    ...(diagramNames.length === 0 ? [] : [goneDiagramsNotice(diagramNames)]),
    ...(milestoneNames.length === 0 ? [] : [deletedMilestonesNotice(milestoneNames)]),
    ...(planNames.length === 0 ? [] : [deletedPlansNotice(planNames)]),
  ];
  const newNotice = next.notice !== null && next.notice !== before.notice;
  if (!sameProject || notices.length === 0 || newNotice) return { screens };
  return { screens, notice: notices.join("; "), noticeKind: "info" };
}

const isDiagram = (screen: Screen) => screen.kind === "diagram" || screen.kind === "diagram-source";

/** A milestone gone from the store, named as the state held it. */
function milestoneDeleted(id: number, held: { readonly name: string } | undefined): HacopaError {
  const what = held === undefined ? "the milestone" : `milestone "${held.name}"`;
  return new HacopaError("not-found", `${what} was deleted`, { id });
}

/**
 * A write's result with the milestones and the plans read after it, and the tickets when they were
 * read too.
 */
interface MilestonesAfter<T> {
  readonly result: T;
  readonly milestones: MilestoneRecord[];
  readonly plans: PlanRecord[];
  readonly tickets?: TicketRecord[];
}

/** A plan gone from the store, named as the state held it. */
function planDeleted(id: number, held: { readonly name: string } | undefined): HacopaError {
  const what = held === undefined ? "the plan" : `plan "${held.name}"`;
  return new HacopaError("not-found", `${what} was deleted`, { id });
}

/** The table view's rows of the project under the sort and filter, with every ticket. */
export function createAppStore(options: {
  readonly log: Logger;
  readonly env: Env;
  /** The working directory, which the start page creates or links a project for. */
  readonly cwd?: string;
}): AppStore {
  const { log, env, cwd = process.cwd() } = options;
  // The theme or settings problem the last read found, so a refresh does not show it again.
  let appearanceProblem: string | null = null;
  let readOnlyNotice: string | null = null;
  let nextScreenId = 1;
  const listeners = new Set<() => void>();
  // Service calls run one at a time, so a slow read cannot land after a later write and undo it.
  let queue: Promise<unknown> = Promise.resolve();
  /**
   * A body's etag written by a tick, to the etag of the body the ticks began from. A tick moves no
   * line, so a tick on a body a user saw still lands on the line they saw after ticks before it.
   */
  const tickedFrom = new Map<string, string>();
  const tickRoot = (etag: string) => tickedFrom.get(etag) ?? etag;
  /** Known comment ids per page thread across the open project, for diffing manual refreshes. */
  let knownThreads: ReadonlyMap<number, ReadonlySet<number>> = new Map();
  /** The highest known comment id per ticket across the open project, for diffing manual refreshes. */
  let knownLastTicketComments: Readonly<Record<number, number>> = {};

  function knowTicketComments(ticketId: number, comments: readonly TicketComment[]): void {
    knownLastTicketComments = withHeldComments(
      knownLastTicketComments,
      new Map([[ticketId, comments]]),
    );
  }

  function recordThread(thread: PageThread): void {
    const next = new Map(knownThreads);
    next.set(thread.id, new Set(thread.comments.map((comment) => comment.id)));
    knownThreads = next;
  }

  function forgetThread(id: number): void {
    if (!knownThreads.has(id)) return;
    const next = new Map(knownThreads);
    next.delete(id);
    knownThreads = next;
  }

  function mergePageThreads(threads: readonly PageThread[]): void {
    if (threads.length === 0) return;
    const next = new Map(knownThreads);
    for (const thread of threads) {
      next.set(thread.id, new Set(thread.comments.map((comment) => comment.id)));
    }
    knownThreads = next;
  }

  function set(patch: Partial<AppState>): void {
    const before = state;
    state = { ...state, ...patch };
    if (patch.project !== undefined) state = { ...state, ...withoutGoneDetails(before, state) };
    for (const listener of [...listeners]) listener();
  }

  function queued<T>(task: () => Promise<T>): Promise<T> {
    const next = queue.then(task);
    queue = next.catch(() => {});
    return next;
  }

  function noticeOf(error: unknown): string {
    if (!(error instanceof HacopaError)) {
      return `an unexpected error stopped the action; see ${log.file()}`;
    }
    return error.code === "unexpected" ? `${error.message}; see ${log.file()}` : error.message;
  }

  /**
   * The theme and icons the settings give, and the notice for a problem with them: a settings file
   * that does not read gives the defaults, a theme name no theme has gives the default theme. A
   * problem is logged and shown once; the notice clears when the problem it showed is gone.
   */
  function appearance(
    project: ProjectState | null,
    notice: string | null,
  ): { look: Appearance & { notice: string | null; noticeKind?: NoticeKind }; read: boolean } {
    let user: UserSettings = USER_SETTING_DEFAULTS;
    let agentTargets: readonly AgentSkillTarget[] = [];
    let failure: unknown;
    let problem: string | null = null;
    try {
      user = userSettings(env);
      agentTargets = agentSkillTargets(env);
    } catch (error) {
      failure = error;
      problem = noticeOf(error);
    }
    const themeName = project === null ? undefined : projectTheme(project.settings);
    const applied = appliedTheme(themeName, user.theme);
    if (problem === null && applied.unknownName !== undefined) {
      problem = unknownThemeNotice(applied.unknownName);
    }
    const previous = appearanceProblem;
    appearanceProblem = problem;
    let noticeKind: NoticeKind | undefined;
    if (problem !== null && problem !== previous) {
      if (failure !== undefined) log.logError("tui.error", failure);
      notice = problem;
      noticeKind = "error";
    } else if (problem === null && previous !== null && notice === previous) {
      notice = null;
      noticeKind = "info";
    }
    const look = {
      theme: applied.theme,
      icons: ICONS[user.icons],
      user,
      agentTargets,
      notice,
      ...(noticeKind === undefined ? {} : { noticeKind }),
    };
    return { look, read: failure === undefined };
  }

  let state: AppState = {
    project: null,
    screens: [],
    readOnly: false,
    noticeKind: "info",
    start: null,
    settingsFile: userSettingsFile(env),
    ticketsPage: TICKETS_PAGE_START,
    ticketTable: TICKET_TABLE_START,
    docsPage: DOCS_PAGE_START,
    inboxPage: INBOX_PAGE_START,
    milestonesPage: MILESTONES_PAGE_START,
    plansPage: PLANS_PAGE_START,
    refreshChanges: EMPTY_REFRESH_CHANGES,
    update: null,
    ...appearance(null, null).look,
  };

  /**
   * The patch that makes `project` the state's: the selection stays on its ticket, or moves on when
   * that ticket is gone, or, on the table, when the filter no longer shows it; another project
   * starts the Tickets page and the table afresh.
   */
  function withProject(
    project: ProjectState,
  ): Pick<
    AppState,
    | "project"
    | "ticketsPage"
    | "ticketTable"
    | "docsPage"
    | "inboxPage"
    | "milestonesPage"
    | "plansPage"
  > {
    const before = state.project;
    const same = before?.handle === project.handle;
    const page = same ? state.ticketsPage : TICKETS_PAGE_START;
    const table = same ? state.ticketTable : TICKET_TABLE_START;
    let selected = selectionAfter(before?.tickets ?? [], project.tickets, page.selected);
    if (before !== null && same && selected !== null) {
      selected = shownSelection(page.view, table, before, project, selected);
    }
    if (
      before !== null &&
      same &&
      (page.view === "table" || table.filter !== "") &&
      selected === page.selected
    ) {
      const shownBefore = onShow(before);
      const shownAfter = onShow(project);
      selected = tableSelection(
        { rows: viewOrder(page.view, shownBefore, table), tickets: shownBefore.tickets },
        { rows: viewOrder(page.view, shownAfter, table), tickets: shownAfter.tickets },
        selected,
      );
    }
    const docsPage =
      before !== null && same
        ? docsPageAfter(before, project, state.docsPage)
        : docsPageAfter(project, project, { ...DOCS_PAGE_START, closed: project.collapsedFolders });
    return {
      project,
      ticketsPage: selected === page.selected ? page : { ...page, selected },
      ticketTable: table,
      docsPage,
      inboxPage: same ? state.inboxPage : INBOX_PAGE_START,
      milestonesPage: same ? state.milestonesPage : MILESTONES_PAGE_START,
      plansPage: same ? state.plansPage : PLANS_PAGE_START,
    };
  }

  /**
   * Shows the error and logs it. A stamp mismatch of the open project, named by `handle`, turns the
   * state read-only; one of a project that is not open yet only shows its message.
   */
  function fail(error: unknown, handle?: ProjectHandle): void {
    log.logError("tui.error", error);
    const ofOpenProject = handle !== undefined && state.project?.handle === handle;
    if (ofOpenProject && error instanceof HacopaError && error.code === "schema-version") {
      readOnlyNotice = isNewerSchema(error) ? RESTART_NOTICE : error.message;
      set({ readOnly: true, notice: readOnlyNotice, noticeKind: "error" });
      return;
    }
    set({ notice: noticeOf(error), noticeKind: "error" });
  }

  async function read(handle: ProjectHandle): Promise<ProjectState> {
    await checkProjectSchema(handle);
    const [
      settings,
      statuses,
      tickets,
      milestones,
      plans,
      folders,
      collapsedFolders,
      pages,
      openThreadCounts,
      inboxItems,
    ] = await Promise.all([
      listProjectSettings(handle),
      listStatuses(handle),
      listTickets(handle),
      listMilestones(handle),
      listPlans(handle),
      listFolders(handle, true),
      listCollapsedFolders(handle),
      listPages(handle, undefined, true),
      countOpenPageThreads(handle),
      listInboxItems(handle),
    ]);
    const name = projectName(handle, settings);
    return {
      handle,
      name,
      settings,
      statuses,
      tickets,
      hideDoneBefore: doneCutoff(settings, Date.now()),
      milestones,
      plans,
      folders,
      collapsedFolders: new Set(collapsedFolders),
      pages,
      bodies: new Map(),
      openThreadCounts,
      pageThreads: new Map(),
      inboxItems,
      ticketComments: new Map(),
    };
  }

  /** Reads the inbox items again in their turn, so what an agent flagged since shows. */
  function showInbox(): Promise<void> {
    return queued(async () => {
      const project = state.project;
      if (project === null) return;
      try {
        await checkProjectSchema(project.handle);
        const inboxItems = await listInboxItems(project.handle);
        const current = state.project;
        if (current?.handle !== project.handle) return;
        set({ project: { ...current, inboxItems } });
      } catch (error) {
        fail(error, project.handle);
      }
    });
  }

  /** The project without the items `gone` picks out, which a delete took with it. */
  function withoutItems(project: ProjectState, gone: (item: InboxItem) => boolean): ProjectState {
    const inboxItems = project.inboxItems.filter((item) => !gone(item));
    return inboxItems.length === project.inboxItems.length ? project : { ...project, inboxItems };
  }

  /** The tickets whose details are on show on the screen stack. */
  function ticketsOnShow(screens = state.screens): Set<number> {
    return new Set(
      screens.flatMap((screen) =>
        screen.kind === "ticket" && screen.ticketId !== undefined ? [screen.ticketId] : [],
      ),
    );
  }

  /** The project with the comments of the tickets on show; one deleted since is left out. */
  async function withTicketComments(project: ProjectState): Promise<ProjectState> {
    const ticketComments = new Map<number, readonly TicketComment[]>();
    if (state.project?.handle !== project.handle) return { ...project, ticketComments };
    const existing = new Set(project.tickets.map((ticket) => ticket.id));
    for (const id of ticketsOnShow()) {
      if (!existing.has(id)) continue;
      try {
        ticketComments.set(id, await listTicketComments(project.handle, id));
      } catch (error) {
        if (!(error instanceof HacopaError) || error.code !== "not-found") throw error;
      }
    }
    return { ...project, ticketComments };
  }

  /** Reads a ticket's comments through the service in its turn, keeping only those on show. */
  function showTicketComments(id: number): Promise<void> {
    return queued(async () => {
      const project = state.project;
      if (
        project === null ||
        !project.tickets.some((ticket) => ticket.id === id) ||
        !ticketsOnShow().has(id)
      ) {
        return;
      }
      try {
        await checkProjectSchema(project.handle);
        const comments = await listTicketComments(project.handle, id);
        const current = state.project;
        const shown = ticketsOnShow();
        if (current?.handle !== project.handle || !shown.has(id)) return;
        const ticketComments = new Map(
          [...current.ticketComments].filter(([each]) => shown.has(each)),
        );
        ticketComments.set(id, comments);
        knowTicketComments(id, comments);
        const refreshChanges = resolvePendingTicketComments(state.refreshChanges, id, comments);
        set({
          project: { ...current, ticketComments },
          ...(refreshChanges === state.refreshChanges ? {} : { refreshChanges }),
        });
      } catch (error) {
        fail(error, project.handle);
      }
    });
  }

  /** The pages on show: the tree's selected page and every page's view on the stack. */
  function pagesOnShow(
    selected: DocSelection | null,
    views = true,
    screens = state.screens,
  ): Set<number> {
    const ids = new Set(views ? screens.flatMap((screen) => screen.pageId ?? []) : []);
    if (selected?.kind === "page") ids.add(selected.id);
    return ids;
  }

  /**
   * The stack cut down to `screens`, with the bodies, threads and ticket comments only a closed
   * screen showed let go. The change marks live apart from them, so none is lost.
   */
  function closingTo(screens: readonly Screen[]): Partial<AppState> {
    const project = state.project;
    if (project === null) return { screens };
    const pages = pagesOnShow(state.docsPage.selected, true, screens);
    const tickets = ticketsOnShow(screens);
    const kept = <T>(held: ReadonlyMap<number, T>, shown: ReadonlySet<number>) =>
      [...held.keys()].every((id) => shown.has(id))
        ? held
        : new Map([...held].filter(([id]) => shown.has(id)));
    const bodies = kept(project.bodies, pages);
    const pageThreads = kept(project.pageThreads, pages);
    const ticketComments = kept(project.ticketComments, tickets);
    if (
      bodies === project.bodies &&
      pageThreads === project.pageThreads &&
      ticketComments === project.ticketComments
    ) {
      return { screens };
    }
    return { screens, project: { ...project, bodies, pageThreads, ticketComments } };
  }

  /** The project with the bodies and threads of the pages on show; one deleted since the list was read is left out. */
  async function withBodies(
    project: ProjectState,
    selected: DocSelection | null,
    allThreads: readonly PageThread[],
  ): Promise<ProjectState> {
    const bodies = new Map<number, PageBody>();
    const pageThreads = new Map<number, readonly PageThread[]>();
    const views = state.project?.handle === project.handle;
    for (const id of views ? pagesOnShow(selected) : pagesOnShow(selected, false)) {
      if (pageOf(project, id) === undefined) continue;
      try {
        const page = await getPage(project.handle, id);
        bodies.set(id, { etag: page.etag, body: page.body });
        pageThreads.set(
          id,
          allThreads.filter((thread) => thread.pageId === id),
        );
      } catch (error) {
        if (!(error instanceof HacopaError) || error.code !== "not-found") throw error;
      }
    }
    return { ...project, bodies, pageThreads };
  }

  /** `read`, with the bodies, threads and ticket comments that will be on show once it is the state's. */
  async function readShown(handle: ProjectHandle): Promise<{
    readonly project: ProjectState;
    readonly allThreads: readonly PageThread[];
    readonly lastTicketComments: Readonly<Record<number, number>>;
  }> {
    const [base, allThreads, lastIds] = await Promise.all([
      read(handle),
      listPageThreads(handle, ALL_THREADS),
      lastTicketCommentIds(handle),
    ]);
    const loaded = await withBodies(base, withProject(base).docsPage.selected, allThreads);
    const project = await withTicketComments(loaded);
    // A comment written after the ids were read but before the lists were is held, so known.
    const lastTicketComments = withHeldComments(lastIds, project.ticketComments);
    return { project, allThreads, lastTicketComments };
  }

  /** Reads the page's body and threads through the service in its turn, keeping only those on show. */
  function showBody(id: number): Promise<void> {
    // A page the user has moved on from by the time its turn comes is neither read nor kept.
    const onShow = () => pagesOnShow(state.docsPage.selected);
    return queued(async () => {
      const project = state.project;
      if (project === null || pageOf(project, id) === undefined || !onShow().has(id)) return;
      try {
        await checkProjectSchema(project.handle);
        const [page, threads] = await Promise.all([
          getPage(project.handle, id),
          listPageThreads(project.handle, { page: id, status: "all" }),
        ]);
        const current = state.project;
        const shown = onShow();
        if (current?.handle !== project.handle || !shown.has(id)) return;
        const bodies = new Map([...current.bodies].filter(([each]) => shown.has(each)));
        bodies.set(id, { etag: page.etag, body: page.body });
        const pageThreads = new Map([...current.pageThreads].filter(([each]) => shown.has(each)));
        pageThreads.set(id, threads);
        mergePageThreads(threads);
        set({ project: { ...current, bodies, pageThreads } });
      } catch (error) {
        const gone = error instanceof HacopaError && error.code === "not-found";
        try {
          if (gone && (await readPagesAway(project.handle, id))) return;
        } catch (readError) {
          fail(readError, project.handle);
          return;
        }
        fail(error, project.handle);
      }
    });
  }

  /**
   * Reads the folders and pages again after the page was found gone, so the screens that show it
   * close with the deleted-page notice. False when the read finds the page still there.
   */
  async function readPagesAway(handle: ProjectHandle, id: number): Promise<boolean> {
    const [folders, pages, inboxItems] = await Promise.all([
      listFolders(handle, true),
      listPages(handle, undefined, true),
      listInboxItems(handle),
    ]);
    const current = state.project;
    if (current?.handle !== handle || pageOf({ folders, pages }, id) !== undefined) return false;
    set(withProject({ ...current, folders, pages, inboxItems }));
    return true;
  }

  interface DocsOutcome {
    /** The row that becomes the selection; the folders that hold it open. */
    readonly select?: DocSelection;
    readonly notice?: string;
    /** The page as the write returned it, whose body and etag the state then holds. */
    readonly body?: { readonly id: number } & PageBody;
  }

  /**
   * Runs a write to the folders or pages and reads them all again. The selection follows
   * `docsPageAfter()` unless the outcome names one. Run it inside `queued()`.
   */
  async function docsNow<T>(
    handle: ProjectHandle,
    work: (handle: ProjectHandle) => Promise<T>,
    outcome: (data: DocsData, result: T) => DocsOutcome,
  ): Promise<T> {
    await checkProjectSchema(handle);
    const result = await work(handle);
    // A delete takes items with it, and an archive hides them, so the items are read again.
    const [folders, pages, openThreadCounts, inboxItems] = await Promise.all([
      listFolders(handle, true),
      listPages(handle, undefined, true),
      countOpenPageThreads(handle),
      listInboxItems(handle),
    ]);
    const current = state.project;
    if (current?.handle !== handle) return result;
    const data = { folders, pages };
    const { select, notice, body } = outcome(data, result);
    const refreshedThreads =
      body !== undefined && pageOf(data, body.id) !== undefined
        ? await listPageThreads(handle, { page: body.id, status: "all" })
        : undefined;
    const latest = state.project;
    if (latest?.handle !== handle) return result;
    if (refreshedThreads !== undefined) mergePageThreads(refreshedThreads);
    const written =
      body === undefined
        ? latest.bodies
        : new Map([...latest.bodies, [body.id, { etag: body.etag, body: body.body }]]);
    const writtenThreads =
      body === undefined || refreshedThreads === undefined
        ? latest.pageThreads
        : new Map([...latest.pageThreads, [body.id, refreshedThreads]]);
    const next = {
      ...latest,
      folders,
      pages,
      openThreadCounts,
      bodies: written,
      pageThreads: writtenThreads,
      inboxItems,
    };
    const patch = withProject(next);
    const docsPage =
      select === undefined ? patch.docsPage : docsPageSelecting(data, patch.docsPage, select);
    const onShow = pagesOnShow(docsPage.selected);
    const bodies = new Map(
      [...written].filter(([id]) => onShow.has(id) && pageOf(data, id) !== undefined),
    );
    const pageThreads = new Map(
      [...writtenThreads].filter(([id]) => onShow.has(id) && pageOf(data, id) !== undefined),
    );
    set({
      ...patch,
      project: { ...next, bodies, pageThreads },
      docsPage,
      ...(notice === undefined ? {} : { notice, noticeKind: "info" as const }),
    });
    const opened = [...patch.docsPage.closed].filter((id) => !docsPage.closed.has(id));
    saveCollapsed(opened, false);
    const shown = docsPage.selected;
    if (shown?.kind === "page" && (!bodies.has(shown.id) || !pageThreads.has(shown.id))) {
      void showBody(shown.id);
    }
    return result;
  }

  /**
   * Keeps the folders' open or closed state in the database, after the writes already queued. A
   * read-only state keeps it on screen only.
   */
  function saveCollapsed(ids: readonly number[], collapsed: boolean): void {
    const handle = state.project?.handle;
    if (handle === undefined || ids.length === 0 || readOnlyNotice !== null) return;
    void queued(async () => {
      if (state.project?.handle !== handle) return;
      try {
        await checkProjectSchema(handle);
        await setFoldersCollapsed(handle, ids, collapsed);
      } catch (error) {
        fail(error, handle);
      }
    });
  }

  /** A docs write whose refusal comes back as the message for the name field. */
  function docsNaming<T>(
    work: (handle: ProjectHandle) => Promise<T>,
    outcome: (data: DocsData, result: T) => DocsOutcome = () => ({}),
  ): Promise<string | undefined> {
    return queued(async () => {
      const project = state.project;
      if (project === null) return NO_PROJECT_NOTICE;
      if (readOnlyNotice !== null) return readOnlyNotice;
      try {
        await docsNow(project.handle, work, outcome);
        return undefined;
      } catch (error) {
        return refusal(error, project.handle);
      }
    });
  }

  /** A docs write whose failure is the notice. */
  function docsWrite<T>(
    work: (handle: ProjectHandle) => Promise<T>,
    outcome: (data: DocsData, result: T) => DocsOutcome = () => ({}),
  ): Promise<T | undefined> {
    return queued(async () => {
      const project = state.project;
      if (project === null) {
        set({ notice: NO_PROJECT_NOTICE, noticeKind: "error" });
        return undefined;
      }
      if (readOnlyNotice !== null) {
        set({ notice: readOnlyNotice, noticeKind: "error" });
        return undefined;
      }
      try {
        return await docsNow(project.handle, work, outcome);
      } catch (error) {
        fail(error, project.handle);
        return undefined;
      }
    });
  }

  /** The project with `thread` in place of the one of its id on its page. */
  function withThread(project: ProjectState, thread: PageThread): ProjectState {
    const list = project.pageThreads.get(thread.pageId);
    if (list === undefined) return project;
    const replaced = list.map((each) => (each.id === thread.id ? thread : each));
    return {
      ...project,
      pageThreads: new Map([...project.pageThreads, [thread.pageId, replaced]]),
    };
  }

  /** The project without the thread of `id`, on its page and in the Inbox. */
  function withoutThread(project: ProjectState, id: number): ProjectState {
    const pageThreads = new Map<number, readonly PageThread[]>();
    for (const [pageId, list] of project.pageThreads) {
      pageThreads.set(
        pageId,
        list.filter((each) => each.id !== id),
      );
    }
    return withoutItems(
      { ...project, pageThreads },
      (item) => item.about.kind === "page-thread" && item.about.threadId === id,
    );
  }

  /**
   * A thread write that, when the thread is gone (deleted from outside), drops it from the state and
   * reads the counts again before the failure becomes the notice, so it does not linger until a
   * refresh.
   */
  function threadWork<T>(
    threadId: number,
    work: (handle: ProjectHandle) => Promise<T>,
  ): (handle: ProjectHandle) => Promise<T> {
    return async (handle) => {
      try {
        return await work(handle);
      } catch (error) {
        if (error instanceof HacopaError && error.code === "not-found") {
          const openThreadCounts = await countOpenPageThreads(handle);
          const current = state.project;
          if (current?.handle === handle) {
            set({ project: { ...withoutThread(current, threadId), openThreadCounts } });
          }
        }
        throw error;
      }
    };
  }

  /**
   * Checks the stamp, runs the service call and puts its result in the state with `apply`, in the
   * same change as what `also` gives, which reads the state as it was before.
   */
  function write<T>(
    work: (handle: ProjectHandle) => Promise<T>,
    apply: (project: ProjectState, result: T) => ProjectState,
    also?: (project: ProjectState, result: T) => Partial<AppState>,
  ): Promise<T | undefined> {
    return queued(() => writeNow(work, apply, also));
  }

  /** `write`, for a task already running inside `queued()`. */
  async function writeNow<T>(
    work: (handle: ProjectHandle) => Promise<T>,
    apply: (project: ProjectState, result: T) => ProjectState,
    also?: (project: ProjectState, result: T) => Partial<AppState>,
  ): Promise<T | undefined> {
    const project = state.project;
    if (project === null) {
      set({ notice: NO_PROJECT_NOTICE, noticeKind: "error" });
      return undefined;
    }
    if (readOnlyNotice !== null) {
      set({ notice: readOnlyNotice, noticeKind: "error" });
      return undefined;
    }
    try {
      await checkProjectSchema(project.handle);
      const result = await work(project.handle);
      const current = state.project;
      if (current?.handle === project.handle) {
        const next = apply(current, result);
        set({ ...withProject(next), ...also?.(next, result) });
      }
      return result;
    } catch (error) {
      fail(error, project.handle);
      return undefined;
    }
  }

  /**
   * `writeNow` for a write that changes tickets: the milestones are read after it in the same turn
   * and put in the state in the same change, since a ticket's milestone and status make their
   * counts.
   */
  async function ticketWriteNow<T>(
    work: (handle: ProjectHandle) => Promise<T>,
    apply: (project: ProjectState, result: T) => ProjectState,
    also?: (project: ProjectState, result: T) => Partial<AppState>,
  ): Promise<T | undefined> {
    const done = await writeNow(
      withMilestones(work),
      (project, read) => withReadMilestones(apply(project, read.result), read),
      also === undefined ? undefined : (project, { result }) => also(project, result),
    );
    return done?.result;
  }

  /** `ticketWriteNow` in its turn in the queue. */
  function ticketWrite<T>(
    work: (handle: ProjectHandle) => Promise<T>,
    apply: (project: ProjectState, result: T) => ProjectState,
    also?: (project: ProjectState, result: T) => Partial<AppState>,
  ): Promise<T | undefined> {
    return queued(() => ticketWriteNow(work, apply, also));
  }

  /** Reads the project into the state; run it inside `queued()`. */
  async function loadNow(handle: ProjectHandle): Promise<boolean> {
    const previous = state.project?.handle;
    log.setProject(handle.id);
    try {
      const { project, allThreads, lastTicketComments } = await readShown(handle);
      knownThreads = threadCommentMap(allThreads);
      knownLastTicketComments = lastTicketComments;
      tickedFrom.clear();
      if (previous === handle) {
        set({
          ...withProject(project),
          ...appearance(project, state.notice).look,
          refreshChanges: EMPTY_REFRESH_CHANGES,
        });
      } else {
        readOnlyNotice = null;
        set({
          ...withProject(project),
          readOnly: false,
          ...appearance(project, state.notice).look,
          refreshChanges: EMPTY_REFRESH_CHANGES,
        });
      }
      return true;
    } catch (error) {
      fail(error, handle);
      log.setProject(previous?.id ?? null);
      return false;
    }
  }

  /**
   * Logs a refused or failed settings write and gives its message for the field. A stamp mismatch
   * of the open project also turns the state read-only, as any write's does.
   */
  function refusal(error: unknown, handle?: ProjectHandle): string {
    if (handle !== undefined && error instanceof HacopaError && error.code === "schema-version") {
      fail(error, handle);
      return state.notice ?? error.message;
    }
    log.logError("tui.error", error);
    return noticeOf(error);
  }

  /** Runs a change of where the skill is installed, then reads the settings again. */
  function agentSkillsWrite(change: () => unknown): string | undefined {
    let refused: string | undefined;
    try {
      change();
    } catch (error) {
      refused = refusal(error);
    }
    // A refusal can come after part of the change was made, which the settings then show.
    set(appearance(state.project, state.notice).look);
    return refused;
  }

  /** `write`, with a refusal given back for the field rather than shown as the notice. */
  function settingWrite<T>(
    work: (handle: ProjectHandle) => Promise<T>,
    apply: (project: ProjectState, result: T) => ProjectState,
  ): Promise<string | undefined> {
    return queued(async () => {
      const project = state.project;
      if (project === null) return NO_PROJECT_NOTICE;
      if (readOnlyNotice !== null) return readOnlyNotice;
      try {
        await checkProjectSchema(project.handle);
        const result = await work(project.handle);
        const current = state.project;
        if (current?.handle === project.handle) {
          const next = apply(current, result);
          set({ ...withProject(next), ...appearance(next, state.notice).look });
        }
        return undefined;
      } catch (error) {
        return refusal(error, project.handle);
      }
    });
  }

  /** The selection once the ticket acted on has changed or gone; see `selectionAfterChange()`. */
  function selectionPatch(next: ProjectState, id: number): Pick<AppState, "ticketsPage"> {
    const page = state.ticketsPage;
    const before = state.project ?? next;
    const selected = selectionAfterChange(
      page.view,
      state.ticketTable,
      onShow(before),
      onShow(next),
      id,
    );
    return { ticketsPage: { ...page, selected } };
  }

  /**
   * `write` for the ticket form: a `validation` or `conflict` refusal comes back to the form, and
   * `select` makes the saved ticket the selection in the same change.
   */
  function ticketSave(
    work: (handle: ProjectHandle) => Promise<TicketRecord>,
    apply: (project: ProjectState, saved: TicketRecord) => ProjectState,
    select: boolean,
    /** The write edits other tickets too, so they are all read again. */
    others = false,
  ): Promise<TicketSave | undefined> {
    return queued(async () => {
      const project = state.project;
      if (project === null) {
        set({ notice: NO_PROJECT_NOTICE, noticeKind: "error" });
        return undefined;
      }
      if (readOnlyNotice !== null) {
        set({ notice: readOnlyNotice, noticeKind: "error" });
        return undefined;
      }
      try {
        await checkProjectSchema(project.handle);
        const read = await withMilestones(work)(project.handle);
        const saved = read.result;
        const tickets = others ? await listTickets(project.handle) : read.tickets;
        const current = state.project;
        if (current?.handle === project.handle) {
          const next = withReadMilestones(apply(current, saved), {
            ...read,
            ...(tickets === undefined ? {} : { tickets }),
          });
          const patch = withProject(next);
          const page = select ? { ...patch.ticketsPage, selected: saved.id } : patch.ticketsPage;
          set({ ...patch, ticketsPage: page });
        }
        return { saved };
      } catch (error) {
        if (
          error instanceof HacopaError &&
          (error.code === "validation" || error.code === "conflict")
        ) {
          log.logError("tui.error", error);
          return { refused: error };
        }
        fail(error, project.handle);
        return undefined;
      }
    });
  }

  function withTicket(project: ProjectState, record: TicketRecord): ProjectState {
    return {
      ...project,
      tickets: project.tickets.map((ticket) => (ticket.id === record.id ? record : ticket)),
    };
  }

  function screen(kind: ScreenKind): Screen {
    return { id: nextScreenId++, kind };
  }

  /** The milestones as the store holds them now, and the one of `id` among them. */
  async function heldMilestone(
    handle: ProjectHandle,
    id: number,
  ): Promise<{ milestone: MilestoneRecord; all: MilestoneRecord[] }> {
    const all = await listMilestones(handle);
    const milestone = all.find((each) => each.id === id);
    if (milestone !== undefined) return { milestone, all };
    throw heldMilestoneDeleted(id);
  }

  function heldMilestoneDeleted(id: number): HacopaError {
    return milestoneDeleted(
      id,
      state.project?.milestones.find((each) => each.id === id),
    );
  }

  /** A write to the milestone that, when the milestone is gone, fails as the state names it. */
  async function onHeldMilestone<T>(id: number, write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (error instanceof HacopaError && error.code === "not-found" && error.details.id === id) {
        throw heldMilestoneDeleted(id);
      }
      throw error;
    }
  }

  /**
   * A milestone write that, when its milestone is gone (deleted elsewhere), reads the milestones and
   * the tickets again before the failure becomes the notice, so the page drops it and its screen
   * closes.
   */
  function milestoneWork<T>(
    work: (handle: ProjectHandle) => Promise<T>,
  ): (handle: ProjectHandle) => Promise<T> {
    return async (handle) => {
      try {
        return await work(handle);
      } catch (error) {
        if (error instanceof HacopaError && error.code === "not-found") {
          const [tickets, milestones, plans] = await Promise.all([
            listTickets(handle),
            listMilestones(handle),
            listPlans(handle),
          ]);
          const current = state.project;
          if (current?.handle === handle) {
            set(withProject({ ...current, tickets, milestones, plans }));
          }
        }
        throw error;
      }
    };
  }

  /**
   * The tickets, read again when `fresh` shows a milestone renamed or deleted since the state's were
   * read, since the tickets name their milestone; `changed` reads them whatever it shows.
   */
  async function ticketsAfter(
    handle: ProjectHandle,
    fresh: readonly MilestoneRecord[],
    changed = false,
  ): Promise<TicketRecord[] | undefined> {
    const names = new Map(fresh.map((each) => [each.id, each.name]));
    const held = state.project?.milestones ?? [];
    const stale = changed || held.some((each) => names.get(each.id) !== each.name);
    return stale ? listTickets(handle) : undefined;
  }

  /**
   * The work, then the milestones and the plans with their counts read after it, and the tickets
   * when the milestones show one renamed or deleted since the state's were read (`ticketsAfter()`).
   */
  function withMilestones<T>(
    work: (handle: ProjectHandle) => Promise<T>,
  ): (handle: ProjectHandle) => Promise<MilestonesAfter<T>> {
    return async (handle) => {
      const result = await work(handle);
      const [milestones, plans] = await Promise.all([listMilestones(handle), listPlans(handle)]);
      const tickets = await ticketsAfter(handle, milestones);
      return { result, milestones, plans, ...(tickets === undefined ? {} : { tickets }) };
    };
  }

  /** The project with what `withMilestones()` read: fresh tickets replace those `apply` gave. */
  function withReadMilestones<T>(project: ProjectState, read: MilestonesAfter<T>): ProjectState {
    const { milestones, plans, tickets } = read;
    return { ...project, milestones, plans, ...(tickets === undefined ? {} : { tickets }) };
  }

  /** A milestone's row in `milestones`, or 0 when it is not there. */

  /**
   * `write` for the milestone form: what the work reads again goes into the state, the saved
   * milestone becomes the selection, and a `validation` or `name-taken` refusal comes back to the
   * form.
   */
  function milestoneSave(
    work: (handle: ProjectHandle) => Promise<{
      readonly milestones: MilestoneRecord[];
      readonly tickets?: TicketRecord[];
      readonly id: number;
    }>,
  ): Promise<MilestoneSave | undefined> {
    return queued(async () => {
      const project = state.project;
      if (project === null) {
        set({ notice: NO_PROJECT_NOTICE, noticeKind: "error" });
        return undefined;
      }
      if (readOnlyNotice !== null) {
        set({ notice: readOnlyNotice, noticeKind: "error" });
        return undefined;
      }
      try {
        await checkProjectSchema(project.handle);
        const { milestones, tickets, id } = await milestoneWork(work)(project.handle);
        const plans = await listPlans(project.handle);
        const saved = milestones.find((each) => each.id === id);
        const held = state.project?.milestones.find((each) => each.id === id);
        const current = state.project;
        if (current?.handle === project.handle) {
          const patch = withProject({
            ...current,
            milestones,
            plans,
            ...(tickets ? { tickets } : {}),
          });
          const page = patch.milestonesPage;
          set(
            saved === undefined
              ? patch
              : {
                  ...patch,
                  milestonesPage: {
                    ...page,
                    ...revealRow(milestones, page.query, filterMilestones, id),
                    selected: id,
                  },
                },
          );
        }
        // Deleted elsewhere between its write and the read after it; the lists read show it gone.
        if (saved === undefined) throw milestoneDeleted(id, held);
        return { saved };
      } catch (error) {
        if (
          error instanceof HacopaError &&
          (error.code === "validation" || error.code === "name-taken" || error.code === "conflict")
        ) {
          log.logError("tui.error", error);
          return { refused: error };
        }
        fail(error, project.handle);
        return undefined;
      }
    });
  }

  /** The plan of `id` as the store holds it now. */
  /** A write to the plan that, when the plan is gone, fails as the state names it. */
  async function onHeldPlan<T>(id: number, write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (error instanceof HacopaError && error.code === "not-found" && error.details.id === id) {
        throw planDeleted(
          id,
          state.project?.plans.find((each) => each.id === id),
        );
      }
      throw error;
    }
  }

  /**
   * A plan write that, when its plan is gone (deleted elsewhere), reads the plans again before the
   * failure becomes the notice, so the page drops it; a filter naming what the project lacks reads
   * the tickets, milestones and plans again, so the state shows them as they are.
   */
  function planWork<T>(
    work: (handle: ProjectHandle) => Promise<T>,
  ): (handle: ProjectHandle) => Promise<T> {
    return async (handle) => {
      try {
        return await work(handle);
      } catch (error) {
        if (!(error instanceof HacopaError)) throw error;
        if (error.code === "not-found") {
          const plans = await listPlans(handle);
          const current = state.project;
          if (current?.handle === handle) set(withProject({ ...current, plans }));
        } else if (error.details.rule === "plan-filter" && error.details.field !== undefined) {
          const [tickets, milestones, plans] = await Promise.all([
            listTickets(handle),
            listMilestones(handle),
            listPlans(handle),
          ]);
          const current = state.project;
          if (current?.handle === handle) {
            set(withProject({ ...current, tickets, milestones, plans }));
          }
        }
        throw error;
      }
    };
  }

  /** A plan's row in `plans`, or 0 when it is not there. */

  /**
   * `write` for the plan form: the plans read after the work go into the state, the saved plan
   * becomes the selection, and a `validation`, `name-taken` or `conflict` refusal comes back to the
   * form.
   */
  function planSave(
    work: (handle: ProjectHandle) => Promise<PlanRecord>,
  ): Promise<PlanSave | undefined> {
    return queued(async () => {
      const project = state.project;
      if (project === null) {
        set({ notice: NO_PROJECT_NOTICE, noticeKind: "error" });
        return undefined;
      }
      if (readOnlyNotice !== null) {
        set({ notice: readOnlyNotice, noticeKind: "error" });
        return undefined;
      }
      try {
        await checkProjectSchema(project.handle);
        const written = await planWork(work)(project.handle);
        const plans = await listPlans(project.handle);
        const { id } = written;
        const current = state.project;
        if (current?.handle === project.handle) {
          const patch = withProject({ ...current, plans });
          const shown = revealRow(plans, state.plansPage.query, filterPlans, id);
          set({ ...patch, plansPage: { ...shown, selected: id } });
        }
        return { saved: plans.find((each) => each.id === id) ?? written };
      } catch (error) {
        if (
          error instanceof HacopaError &&
          (error.code === "validation" || error.code === "name-taken" || error.code === "conflict")
        ) {
          log.logError("tui.error", error);
          return { refused: error };
        }
        fail(error, project.handle);
        return undefined;
      }
    });
  }

  const actions: AppActions = {
    load(handle) {
      return queued(() => loadNow(handle));
    },
    open(project) {
      return queued(async () => {
        const previous = state.project?.handle;
        log.setProject(project.id);
        let handle: ProjectHandle;
        try {
          handle = await openProject(project, env);
        } catch (error) {
          fail(error);
          log.setProject(previous?.id ?? null);
          return false;
        }
        if (!(await loadNow(handle))) {
          await closeQuietly(handle);
          return false;
        }
        if (previous !== undefined && previous !== handle) await closeQuietly(previous);
        const opened = state.project;
        set({ start: null });
        if (opened !== null) actions.showPage(startupPage(opened));
        return true;
      });
    },
    showStart() {
      let start = NO_CHOICES;
      try {
        start = {
          defaultName: defaultNameFor(cwd),
          projects: listProjects(env).map((project) => project.name),
          dataFolder: dataFolderOf(env),
        };
      } catch (error) {
        fail(error);
      }
      set({ start });
      actions.showPage("start");
    },
    async createProject(name) {
      let created: Project;
      try {
        created = (await queued(() => createProject({ cwd, env, name }))).project;
      } catch (error) {
        if (!(error instanceof HacopaError)) {
          fail(error);
          return undefined;
        }
        log.logError("tui.error", error);
        return nameFieldMessage(error);
      }
      await actions.open(created);
      return undefined;
    },
    async linkProject(name) {
      let linked: Project;
      try {
        linked = (await queued(async () => linkFolder({ cwd, env, project: name }))).project;
      } catch (error) {
        fail(error);
        return false;
      }
      return actions.open(linked);
    },
    refresh() {
      return queued(async () => {
        const before = state.project;
        if (before === null) {
          const { look, read } = appearance(null, state.notice);
          set({ ...look, refreshChanges: EMPTY_REFRESH_CHANGES });
          return read;
        }
        const handle = before.handle;
        const beforeThreads = knownThreads;
        const beforeLastComments = knownLastTicketComments;
        try {
          const { project, allThreads, lastTicketComments } = await readShown(handle);
          const afterThreads = threadCommentMap(allThreads);
          const refreshChanges = diffRefresh(
            {
              tickets: before.tickets,
              pages: before.pages,
              lastTicketCommentIds: beforeLastComments,
              ticketComments: before.ticketComments,
              threadComments: beforeThreads,
              inboxItems: before.inboxItems,
            },
            {
              tickets: project.tickets,
              pages: project.pages,
              lastTicketCommentIds: lastTicketComments,
              ticketComments: project.ticketComments,
              threadComments: afterThreads,
              inboxItems: project.inboxItems,
            },
          );
          knownThreads = afterThreads;
          knownLastTicketComments = lastTicketComments;
          tickedFrom.clear();
          set({
            ...withProject(project),
            ...appearance(project, state.notice).look,
            refreshChanges,
          });
          return true;
        } catch (error) {
          fail(error, handle);
          return false;
        }
      });
    },
    createTicket(ticket) {
      return ticketWrite(
        (handle) => createTicket(handle, ticket),
        (project, created) => ({ ...project, tickets: [...project.tickets, created] }),
      );
    },
    updateTicket(id, change, ifEtag) {
      return ticketWrite(
        (handle) => updateTicket(handle, id, change, ifEtag),
        (project, updated) => ({
          ...project,
          tickets: project.tickets.map((ticket) => (ticket.id === updated.id ? updated : ticket)),
        }),
      );
    },
    pushScreen(kind) {
      const top = screen(kind);
      set({ screens: [...state.screens, top] });
      return top;
    },
    replaceScreen(kind) {
      const top = screen(kind);
      set(closingTo([...state.screens.slice(0, -1), top]));
      return top;
    },
    popScreen() {
      if (state.screens.length > 0) set(closingTo(state.screens.slice(0, -1)));
    },
    pushTicket(id) {
      const top: Screen = { ...screen("ticket"), ticketId: id };
      set({ screens: [...state.screens, top] });
      void showTicketComments(id);
      return top;
    },
    settled() {
      return queued(async () => {});
    },
    showTarget(target) {
      const project = state.project;
      if (project === null) return;
      let id: number;
      try {
        id = resolveOpenTarget(target, openCandidates(project, target)).id;
      } catch (error) {
        fail(error);
        return;
      }
      switch (target.kind) {
        case "ticket":
          actions.selectTicket(id);
          actions.pushTicket(id);
          return;
        case "page": {
          const selected: DocSelection = { kind: "page", id };
          const before = state.docsPage.closed;
          const docsPage = docsPageSelecting(project, state.docsPage, selected);
          // Not selectDoc(): it reads the body, which pushDoc() reads too.
          set({ docsPage });
          saveCollapsed(
            [...before].filter((folder) => !docsPage.closed.has(folder)),
            false,
          );
          actions.pushDoc(id);
          return;
        }
        case "plan":
          actions.pushPlan(id);
          return;
        case "milestone":
          actions.pushMilestone(id);
          return;
      }
    },
    showPage(kind) {
      const [bottom] = state.screens;
      if (bottom?.kind !== kind) set(closingTo([screen(kind)]));
      else if (state.screens.length > 1) set(closingTo([bottom]));
      if (kind === "inbox") void showInbox();
    },
    filterInbox(filter) {
      if (state.inboxPage.filter !== filter) set({ inboxPage: { ...state.inboxPage, filter } });
    },
    queryInbox(query) {
      if (state.inboxPage.query !== query) {
        set({ inboxPage: { ...state.inboxPage, query, index: 0 } });
      }
    },
    sortInbox(sort) {
      set({ inboxPage: { ...state.inboxPage, sort } });
    },
    selectInboxItem(id, index) {
      const page = state.inboxPage;
      if (page.selected !== id || page.index !== index) {
        set({ inboxPage: { ...page, selected: id, index } });
      }
    },
    async markInbox(target, read) {
      await write(
        async (handle) => {
          try {
            await markInboxItems(handle, target, read);
          } catch (error) {
            // An item deleted elsewhere leaves the state before its failure is the notice.
            if (error instanceof HacopaError && error.code === "not-found") {
              const inboxItems = await listInboxItems(handle);
              const current = state.project;
              if (current?.handle === handle) set({ project: { ...current, inboxItems } });
            }
            throw error;
          }
          return listInboxItems(handle);
        },
        (project, inboxItems) => ({ ...project, inboxItems }),
      );
    },
    readInbox(target) {
      const project = state.project;
      if (project === null || readOnlyNotice !== null) return;
      if (!hasUnread(project.inboxItems, target)) return;
      void queued(async () => {
        // A write queued before may have turned the state read-only or read the items already.
        const current = state.project;
        if (
          current?.handle !== project.handle ||
          readOnlyNotice !== null ||
          !hasUnread(current.inboxItems, target)
        ) {
          return;
        }
        const handle = current.handle;
        try {
          await checkProjectSchema(handle);
          await markInboxItems(handle, target, true);
          const inboxItems = await listInboxItems(handle);
          const current = state.project;
          if (current?.handle === handle) set({ project: { ...current, inboxItems } });
        } catch (error) {
          fail(error, handle);
        }
      });
    },
    showNotice(text, kind = "info") {
      set({ notice: text, noticeKind: kind });
    },
    showUpdate(news) {
      const notice = updateNotice(news.latest, news.command);
      set(state.notice === null ? { update: news, notice, noticeKind: "info" } : { update: news });
    },
    showTicketsView(view) {
      if (state.ticketsPage.view !== view) set({ ticketsPage: { ...state.ticketsPage, view } });
    },
    selectTicket(id) {
      const { project, ticketsPage, ticketTable } = state;
      const shown =
        id === null || project === null
          ? id
          : shownSelection(ticketsPage.view, ticketTable, project, project, id);
      if (ticketsPage.selected !== shown) set({ ticketsPage: { ...ticketsPage, selected: shown } });
    },
    clearNotice() {
      if (state.notice !== null) set({ notice: null, noticeKind: "info" });
    },
    showError: fail,

    sortTicketTable(sort) {
      set({ ticketTable: { ...state.ticketTable, sort } });
    },
    sortBacklog(sort) {
      set({ ticketTable: { ...state.ticketTable, backlogSort: sort } });
    },
    filterTicketTable(filter) {
      if (state.ticketTable.filter === filter) return;
      const table = { ...state.ticketTable, filter };
      const project = state.project;
      const page = state.ticketsPage;
      const shown = project === null ? null : onShow(project);
      const selected =
        shown === null
          ? page.selected
          : tableSelection(
              { rows: viewOrder(page.view, shown, state.ticketTable), tickets: shown.tickets },
              { rows: viewOrder(page.view, shown, table), tickets: shown.tickets },
              page.selected,
            );
      set({
        ticketTable: table,
        ...(selected === page.selected ? {} : { ticketsPage: { ...page, selected } }),
      });
    },

    setUserSetting(key, value) {
      return queued(async () => {
        try {
          setUserSetting(env, key, value);
        } catch (error) {
          return refusal(error);
        }
        set(appearance(state.project, state.notice).look);
        return undefined;
      });
    },
    setAgentSkills(ids) {
      return queued(async () => agentSkillsWrite(() => setAgentSkills(env, ids)));
    },
    setAgentSkill(agent, installed) {
      // The service reads where the skill is when it runs: the CLI may have changed it meanwhile.
      return queued(async () =>
        agentSkillsWrite(() =>
          installed ? installAgentSkills(env, [agent]) : removeAgentSkills(env, [agent]),
        ),
      );
    },
    setProjectSetting(change) {
      return settingWrite(
        (handle) => setProjectSetting(handle, change, env),
        (project, entry) => {
          const settings = project.settings.map((each) => (each.key === entry.key ? entry : each));
          return {
            ...project,
            name: change.key === "name" ? change.value : project.name,
            settings,
            hideDoneBefore:
              change.key === "hideDoneAfterDays"
                ? doneCutoff(settings, Date.now())
                : project.hideDoneBefore,
          };
        },
      );
    },
    setStartingStatus(name) {
      return settingWrite(
        (handle) => setStartingStatus(handle, name),
        (project, starting) => ({
          ...project,
          statuses: project.statuses.map((status) => ({
            ...status,
            isStarting: status.id === starting.id,
          })),
        }),
      );
    },

    addStatus(name, category) {
      return settingWrite(
        (handle) => addStatus(handle, name, category),
        (project, added) => ({ ...project, statuses: [...project.statuses, added] }),
      );
    },
    renameStatus(name, newName) {
      // The tickets name their status, so they are read again, and the milestones and plans with them.
      return settingWrite(
        async (handle) => ({
          renamed: await renameStatus(handle, name, newName),
          tickets: await listTickets(handle),
          milestones: await listMilestones(handle),
          plans: await listPlans(handle),
        }),
        (project, { renamed, tickets, milestones, plans }) => ({
          ...project,
          statuses: project.statuses.map((status) => (status.id === renamed.id ? renamed : status)),
          tickets,
          milestones,
          plans,
        }),
      );
    },
    moveStatusBy(id, step) {
      return write(
        async (handle) => {
          const statuses = state.project?.statuses ?? [];
          const at = statuses.findIndex((status) => status.id === id);
          const moving = statuses[at];
          const neighbour = at < 0 ? undefined : statuses[at + step];
          if (moving === undefined || neighbour === undefined) return statuses;
          return moveStatus(handle, moving.name, step < 0 ? "before" : "after", neighbour.name);
        },
        (project, statuses) => ({ ...project, statuses }),
      );
    },
    async removeStatus(name, moveTo) {
      const result = await ticketWrite(
        async (handle) => {
          const removal = await removeStatus(handle, name, moveTo);
          const [statuses, tickets] = await Promise.all([
            listStatuses(handle),
            listTickets(handle),
          ]);
          return { removal, statuses, tickets };
        },
        (project, { statuses, tickets }) => ({ ...project, statuses, tickets }),
      );
      return result?.removal;
    },

    moveTicket(id, move, within = (tickets) => tickets) {
      return queued(async () => {
        const project = state.project;
        if (project === null) {
          set({ notice: NO_PROJECT_NOTICE, noticeKind: "error" });
          return undefined;
        }
        const list = within(project.tickets);
        const held = list.find((ticket) => ticket.id === id);
        if (held === undefined) return undefined;
        // Checked before the read-only state: a move with nothing to do is no write.
        const place = placeInList(list, id, move);
        if (place === undefined) {
          actions.selectTicket(id);
          return held;
        }
        if (readOnlyNotice !== null) {
          set({ notice: readOnlyNotice, noticeKind: "error" });
          return undefined;
        }
        try {
          await checkProjectSchema(project.handle);
          const moved = await moveTicket(project.handle, id, place);
          const current = state.project;
          if (current?.handle === project.handle) {
            set({
              project: { ...current, tickets: placeTicket(current.tickets, moved, place) },
              ticketsPage: { ...state.ticketsPage, selected: id },
            });
          }
          return moved;
        } catch (error) {
          fail(error, project.handle);
          return undefined;
        }
      });
    },

    pushTicketForm(id) {
      const form = screen("ticket-form");
      const top: Screen = id === undefined ? form : { ...form, ticketId: id };
      set({ screens: [...state.screens, top] });
      return top;
    },
    closeScreen(id) {
      if (state.screens.some((each) => each.id === id)) {
        set(closingTo(state.screens.filter((each) => each.id !== id)));
      }
    },
    closeOver(id) {
      const at = state.screens.findIndex((each) => each.id === id);
      if (at >= 0 && at < state.screens.length - 1) set(closingTo(state.screens.slice(0, at + 1)));
    },
    readTicket(id) {
      return queued(async () => {
        const project = state.project;
        if (project === null) {
          set({ notice: NO_PROJECT_NOTICE, noticeKind: "error" });
          return undefined;
        }
        try {
          await checkProjectSchema(project.handle);
          // A status or milestone added or renamed elsewhere may be the ticket's now, and a rename
          // changes what every other ticket names, so they are read with the tickets.
          const [statuses, tickets, milestones, plans] = await Promise.all([
            listStatuses(project.handle),
            listTickets(project.handle),
            listMilestones(project.handle),
            listPlans(project.handle),
          ]);
          const current = state.project;
          if (current?.handle === project.handle) {
            set(withProject({ ...current, statuses, tickets, milestones, plans }));
          }
          const ticket = tickets.find((each) => each.id === id);
          if (ticket === undefined) throw ticketNotFound(id);
          return ticket;
        } catch (error) {
          fail(error, project.handle);
          return undefined;
        }
      });
    },
    saveNewTicket(ticket) {
      return ticketSave(
        (handle) => createTicket(handle, ticket),
        (project, created) => ({ ...project, tickets: [...project.tickets, created] }),
        true,
        ticket.blocks !== undefined,
      );
    },
    saveTicket(id, change, ifEtag) {
      return ticketSave(
        (handle) => updateTicket(handle, id, change, ifEtag),
        withTicket,
        false,
        changesBlocks(change),
      );
    },

    selectDoc(selection) {
      const page = state.docsPage;
      if (sameSelection(page.selected, selection)) return;
      set({ docsPage: { ...page, selected: selection } });
      if (selection?.kind === "page") void showBody(selection.id);
    },
    filterDocs(query) {
      const project = state.project;
      const page = state.docsPage;
      if (page.query === query) return;
      if (project === null) {
        set({ docsPage: { ...page, query } });
        return;
      }
      const next = docsPageFiltered(project, page, query);
      set({ docsPage: next });
      saveCollapsed(
        [...page.closed].filter((folder) => !next.closed.has(folder)),
        false,
      );
      const shown = next.selected;
      if (shown?.kind === "page" && !sameSelection(shown, page.selected)) void showBody(shown.id);
    },
    showDocsView(view) {
      const project = state.project;
      const page = state.docsPage;
      if (page.view === view) return;
      if (project === null) {
        set({ docsPage: { ...page, view } });
        return;
      }
      const next = docsPageOn(project, page, view);
      set({ docsPage: next });
      const shown = next.selected;
      if (shown?.kind === "page" && !sameSelection(shown, page.selected)) void showBody(shown.id);
    },
    setFolderOpen(id, open) {
      const project = state.project;
      const page = state.docsPage;
      // While a filter is on, the tree shows every folder it keeps open.
      if (project === null || isFiltering(page.query) || page.closed.has(id) !== open) return;
      const closed = new Set(page.closed);
      if (open) closed.delete(id);
      else closed.add(id);
      const selected = page.selected === null ? null : shownRow(project, closed, page.selected);
      set({ docsPage: { ...page, selected, closed } });
      saveCollapsed([id], !open);
    },
    pushDoc(id, options) {
      const top: Screen = {
        ...screen("doc"),
        pageId: id,
        ...(options?.threadId === undefined ? {} : { threadId: options.threadId }),
      };
      // A held list without the thread to open predates it: the view would drop the thread before
      // the page's read brings it, so the list goes until then.
      const project = state.project;
      const held = project?.pageThreads.get(id);
      const threadId = options?.threadId;
      if (
        project !== null &&
        held !== undefined &&
        threadId !== undefined &&
        !held.some((thread) => thread.id === threadId)
      ) {
        const pageThreads = new Map(project.pageThreads);
        pageThreads.delete(id);
        set({ screens: [...state.screens, top], project: { ...project, pageThreads } });
      } else {
        set({ screens: [...state.screens, top] });
      }
      void showBody(id);
      return top;
    },
    async createPageThread(pageId, anchors, body) {
      const result = await write(
        async (handle) => {
          const thread = await createPageThread(
            handle,
            pageId,
            anchors,
            body,
            state.user.name ?? null,
          );
          const openThreadCounts = await countOpenPageThreads(handle);
          return { thread, openThreadCounts };
        },
        (project, { thread, openThreadCounts }) => {
          recordThread(thread);
          // A list never read stays unread, so a later read is not cut short.
          const list = project.pageThreads.get(pageId);
          const pageThreads =
            list === undefined
              ? project.pageThreads
              : new Map([...project.pageThreads, [pageId, [...list, thread]]]);
          return { ...project, pageThreads, openThreadCounts };
        },
      );
      return result?.thread;
    },
    replyToPageThread(threadId, body) {
      return write(
        threadWork(threadId, (handle) =>
          replyToPageThread(handle, threadId, body, state.user.name ?? null),
        ),
        (project, updated) => {
          recordThread(updated);
          return withThread(project, updated);
        },
      );
    },
    async resolvePageThread(threadId) {
      const result = await write(
        threadWork(threadId, async (handle) => {
          const thread = await resolvePageThread(handle, threadId);
          const openThreadCounts = await countOpenPageThreads(handle);
          return { thread, openThreadCounts };
        }),
        (project, { thread, openThreadCounts }) => ({
          ...withThread(project, thread),
          openThreadCounts,
        }),
      );
      return result?.thread;
    },
    async reopenPageThread(threadId) {
      const result = await write(
        threadWork(threadId, async (handle) => {
          const thread = await reopenPageThread(handle, threadId);
          const openThreadCounts = await countOpenPageThreads(handle);
          return { thread, openThreadCounts };
        }),
        (project, { thread, openThreadCounts }) => ({
          ...withThread(project, thread),
          openThreadCounts,
        }),
      );
      return result?.thread;
    },
    async deletePageThread(threadId) {
      const result = await write(
        threadWork(threadId, async (handle) => {
          const deletion = await deletePageThread(handle, threadId);
          const openThreadCounts = await countOpenPageThreads(handle);
          return { deletion, openThreadCounts };
        }),
        (project, { deletion, openThreadCounts }) => {
          forgetThread(deletion.deleted.id);
          return {
            ...withoutThread(project, deletion.deleted.id),
            openThreadCounts,
          };
        },
        () => ({ notice: "thread deleted", noticeKind: "info" }),
      );
      return result?.deletion;
    },
    async createPage(name, folder) {
      let created: PageRecord | undefined;
      const refused = await docsNaming(
        async (handle) => {
          created = await createPage(handle, { name, folder: folder ?? "" });
          return created;
        },
        (_, page) => ({
          select: { kind: "page", id: page.id },
          body: bodyOf(page),
        }),
      );
      if (refused !== undefined) return { refused };
      // A create that resolves with no refusal has made its page.
      return created === undefined ? { refused: NO_PROJECT_NOTICE } : { created };
    },
    createFolder(name, parent) {
      return docsNaming(
        async (handle) => {
          // A name holding `/` would make a path of several folders.
          checkFolderName(name);
          if (parent === null) return createFolder(handle, name);
          const above = await getFolder(handle, parent);
          return createFolder(handle, `${above.path}/${name}`);
        },
        (_, folder) => ({ select: { kind: "folder", id: folder.id } }),
      );
    },
    async renamePage(id, name) {
      const counted: LinkCount = {};
      const refused = await docsNaming(
        pathChange((handle) => renamePage(handle, id, name), counted),
        (_, { value: page, broken }) => ({
          select: { kind: "page", id },
          body: bodyOf(page),
          ...brokenLinksNotice("page renamed", broken),
        }),
      );
      // A refused rename has been reported already, and its failure may be the count's own.
      if (counted.failure !== undefined && refused === undefined) {
        fail(counted.failure.error, counted.failure.handle);
      }
      return refused;
    },
    async renameFolder(id, name) {
      const counted: LinkCount = {};
      const refused = await docsNaming(
        pathChange((handle) => renameFolder(handle, id, name), counted),
        (_, { broken }) => ({
          select: { kind: "folder", id },
          ...brokenLinksNotice("folder renamed", broken),
        }),
      );
      if (counted.failure !== undefined && refused === undefined) {
        fail(counted.failure.error, counted.failure.handle);
      }
      return refused;
    },
    async movePage(id, folder) {
      const counted: LinkCount = {};
      const moved = await docsWrite(
        pathChange((handle) => movePage(handle, id, folder ?? ""), counted),
        (_, { value: page, broken }) => ({
          select: { kind: "page", id },
          body: bodyOf(page),
          ...brokenLinksNotice("page moved", broken),
        }),
      );
      if (counted.failure !== undefined && moved !== undefined) {
        fail(counted.failure.error, counted.failure.handle);
      }
      return moved?.value;
    },
    async moveFolder(id, target) {
      const counted: LinkCount = {};
      const moved = await docsWrite(
        pathChange((handle) => moveFolder(handle, id, target ?? ""), counted),
        (_, { broken }) => ({
          select: { kind: "folder", id },
          ...brokenLinksNotice("folder moved", broken),
        }),
      );
      if (counted.failure !== undefined && moved !== undefined) {
        fail(counted.failure.error, counted.failure.handle);
      }
      return moved?.value;
    },
    deletePage(id) {
      return docsWrite(
        (handle) => deletePage(handle, id),
        (_, { deleted }) => ({ notice: `page "${deleted.name}" deleted` }),
      );
    },
    deleteFolder(id) {
      return docsWrite(
        (handle) => deleteFolder(handle, id),
        (_, deletion) => ({ notice: folderDeletionNotice(deletion) }),
      );
    },
    async setDocArchived(row, archived) {
      const verb = archived ? "archived" : "unarchived";
      await docsWrite(
        async (handle) => {
          if (row.kind === "folder") {
            return { name: (await setFolderArchived(handle, row.id, archived)).folder.path };
          }
          // The folder is read from the store, as the shown data may be stale.
          const before = (await getPage(handle, row.id)).folder;
          const page = await setPageArchived(handle, row.id, archived);
          return { name: page.name, moved: before !== null && page.folder === null };
        },
        (_, { name, moved }) => ({
          notice: `${row.kind} "${name}" ${verb}${moved === true ? " to the top level" : ""}`,
          ...(archived ? {} : { select: row }),
        }),
      );
    },

    pushDocEditor(id) {
      const top: Screen = { ...screen("doc-editor"), pageId: id };
      set({ screens: [...state.screens, top] });
      if (state.project?.bodies.has(id) !== true) void showBody(id);
      return top;
    },
    savePageBody(id, body, ifEtag) {
      return queued(async () => {
        const project = state.project;
        if (project === null) {
          set({ notice: NO_PROJECT_NOTICE, noticeKind: "error" });
          return undefined;
        }
        if (readOnlyNotice !== null) {
          set({ notice: readOnlyNotice, noticeKind: "error" });
          return undefined;
        }
        try {
          const saved = await docsNow(
            project.handle,
            (handle) => writePageBody(handle, id, body, ifEtag),
            (_, page) => ({ body: bodyOf(page) }),
          );
          return { saved };
        } catch (error) {
          if (error instanceof HacopaError && error.code === "conflict") {
            log.logError("tui.error", error);
            return { refused: error };
          }
          fail(error, project.handle);
          return undefined;
        }
      });
    },
    readPage(id) {
      return queued(async () => {
        const project = state.project;
        if (project === null) {
          set({ notice: NO_PROJECT_NOTICE, noticeKind: "error" });
          return undefined;
        }
        try {
          // A page deleted elsewhere is gone from the lists too, which close its views, before the
          // read fails.
          let missing: HacopaError | undefined;
          const page = await docsNow(
            project.handle,
            async (handle) => {
              try {
                return await getPage(handle, id);
              } catch (error) {
                if (!(error instanceof HacopaError) || error.code !== "not-found") throw error;
                missing = error;
                return undefined;
              }
            },
            (_, read) => (read === undefined ? {} : { body: bodyOf(read) }),
          );
          if (page === undefined) throw missing ?? pageNotFound(id);
          return page;
        } catch (error) {
          fail(error, project.handle);
          return undefined;
        }
      });
    },
    tickTask(id, taskLine, seen) {
      return queued(async () => {
        const project = state.project;
        if (project === null) {
          set({ notice: NO_PROJECT_NOTICE, noticeKind: "error" });
          return undefined;
        }
        if (readOnlyNotice !== null) {
          set({ notice: readOnlyNotice, noticeKind: "error" });
          return undefined;
        }
        const held = project.bodies.get(id);
        if (held === undefined || held.body === null) return undefined;
        const name = () => pageOf(state.project ?? project, id)?.name;
        // The page was read again since the tick, so its line may hold another task.
        if (tickRoot(held.etag) !== tickRoot(seen)) {
          set({ notice: tickConflictNotice(name()), noticeKind: "error" });
          return undefined;
        }
        const ticked = toggleTask(held.body, taskLine);
        if (ticked === held.body) return undefined;
        const keep = (_: DocsData, page: PageRecord) => ({ body: bodyOf(page) });
        try {
          const page = await docsNow(
            project.handle,
            (handle) => writePageBody(handle, id, ticked, held.etag),
            keep,
          );
          tickedFrom.set(page.etag, tickRoot(held.etag));
          return page;
        } catch (error) {
          if (!(error instanceof HacopaError) || error.code !== "conflict") {
            fail(error, project.handle);
            return undefined;
          }
          log.logError("tui.error", error);
        }
        try {
          await docsNow(project.handle, (handle) => getPage(handle, id), keep);
          set({ notice: tickConflictNotice(name()), noticeKind: "error" });
        } catch (error) {
          fail(error, project.handle);
        }
        return undefined;
      });
    },

    changeTicketStatus(id, status) {
      return queued(async () => {
        const project = state.project;
        if (project === null) {
          set({ notice: NO_PROJECT_NOTICE, noticeKind: "error" });
          return undefined;
        }
        // Without the record there is no etag to check the write against.
        const held = project.tickets.find((ticket) => ticket.id === id);
        if (held === undefined) return undefined;
        // Checked before the read-only state: a change with nothing to do is no write.
        if (sameStatusName(held.status, status)) {
          actions.selectTicket(id);
          return held;
        }
        let conflict = false;
        const changed = await ticketWriteNow(
          async (handle) => {
            try {
              return await updateTicket(handle, id, { status }, held.etag);
            } catch (error) {
              if (!(error instanceof HacopaError) || error.code !== "conflict") throw error;
              log.logError("tui.error", error);
              conflict = true;
              return getTicket(handle, id);
            }
          },
          (current, ticket) => ({
            ...current,
            tickets: current.tickets.map((each) => (each.id === ticket.id ? ticket : each)),
          }),
          (current, ticket) => ({
            ...selectionPatch(current, id),
            ...(conflict
              ? { notice: statusConflictNotice(id), noticeKind: "error" }
              : { notice: `#${id} moved to ${ticket.status}`, noticeKind: "info" }),
          }),
        );
        return conflict ? undefined : changed;
      });
    },
    async deleteTicket(id) {
      // The service names the tickets that lost the dependency, so the tickets are read again.
      const result = await ticketWrite(
        async (handle) => ({
          deletion: await deleteTicket(handle, id),
          tickets: await listTickets(handle),
        }),
        (project, { tickets }) => {
          const ticketComments = new Map(project.ticketComments);
          ticketComments.delete(id);
          return withoutItems(
            { ...project, tickets, ticketComments },
            (item) => item.about.kind === "ticket-comment" && item.about.ticketId === id,
          );
        },
        (project, { deletion }) => ({
          ...selectionPatch(project, id),
          notice: deletionNotice(deletion),
          noticeKind: "info",
        }),
      );
      return result?.deletion;
    },
    addTicketComment(ticketId, body) {
      return write(
        (handle) => addTicketComment(handle, ticketId, body, state.user.name ?? null),
        (project, created) => {
          knowTicketComments(ticketId, [created]);
          const list = project.ticketComments.get(ticketId);
          if (list === undefined) return project;
          const ticketComments = new Map(project.ticketComments);
          ticketComments.set(ticketId, [...list, created]);
          return { ...project, ticketComments };
        },
      );
    },
    deleteTicketComment(ticketId, commentId) {
      return write(
        (handle) => deleteTicketComment(handle, commentId),
        (project, deletion) => {
          const ticketComments = new Map(project.ticketComments);
          const list = ticketComments.get(ticketId);
          if (list !== undefined) {
            ticketComments.set(
              ticketId,
              list.filter((comment) => comment.id !== deletion.deleted.id),
            );
          }
          return withoutItems(
            { ...project, ticketComments },
            (item) =>
              item.about.kind === "ticket-comment" && item.about.commentId === deletion.deleted.id,
          );
        },
        () => ({ notice: "comment deleted", noticeKind: "info" }),
      );
    },

    pushMilestone(id) {
      const top: Screen = { ...screen("milestone"), milestoneId: id };
      set({
        screens: [...state.screens, top],
        milestonesPage: { ...state.milestonesPage, ticket: null, ticketIndex: 0 },
      });
      return top;
    },
    queryMilestones(query) {
      if (state.milestonesPage.query !== query) {
        set({ milestonesPage: { ...state.milestonesPage, query, index: 0 } });
      }
    },
    selectMilestone(id, index) {
      const page = state.milestonesPage;
      if (page.selected !== id || page.index !== index) {
        set({ milestonesPage: { ...page, selected: id, index } });
      }
    },
    selectMilestoneTicket(id, index) {
      const page = state.milestonesPage;
      if (page.ticket !== id || page.ticketIndex !== index) {
        set({ milestonesPage: { ...page, ticket: id, ticketIndex: index } });
      }
    },
    createMilestone(name, date, description) {
      return milestoneSave(async (handle) => {
        const created = await createMilestone(handle, name, date, description);
        const milestones = await listMilestones(handle);
        const tickets = await ticketsAfter(handle, milestones);
        return { milestones, id: created.id, ...(tickets === undefined ? {} : { tickets }) };
      });
    },
    editMilestone(id, change, ifEtag) {
      return milestoneSave(async (handle) => {
        const update = await onHeldMilestone(id, () => updateMilestone(handle, id, change, ifEtag));
        // A rename gives the milestone's tickets its new name and new etags.
        const renamed = update.changedTicketIds.length > 0;
        const milestones = await listMilestones(handle);
        const tickets = await ticketsAfter(handle, milestones, renamed);
        return { milestones, id, ...(tickets === undefined ? {} : { tickets }) };
      });
    },
    readMilestone(id) {
      return queued(async () => {
        const project = state.project;
        if (project === null) {
          set({ notice: NO_PROJECT_NOTICE, noticeKind: "error" });
          return undefined;
        }
        try {
          await checkProjectSchema(project.handle);
          const [tickets, milestones, plans] = await Promise.all([
            listTickets(project.handle),
            listMilestones(project.handle),
            listPlans(project.handle),
          ]);
          const held = state.project?.milestones.find((each) => each.id === id);
          const current = state.project;
          if (current?.handle === project.handle) {
            set(withProject({ ...current, tickets, milestones, plans }));
          }
          const milestone = milestones.find((each) => each.id === id);
          if (milestone === undefined) throw milestoneDeleted(id, held);
          return milestone;
        } catch (error) {
          fail(error, project.handle);
          return undefined;
        }
      });
    },
    async moveMilestoneBy(id, step) {
      const result = await write(
        milestoneWork(async (handle) => {
          const { milestone, all } = await heldMilestone(handle, id);
          // The move steps over the rows the filter shows, so the milestone passes one in sight.
          const shown = filterMilestones(all, state.milestonesPage.query);
          const among = shown.includes(milestone) ? shown : all;
          const neighbour = among[among.indexOf(milestone) + step];
          const place = step < 0 ? "before" : "after";
          const milestones =
            neighbour === undefined
              ? all
              : await onHeldMilestone(id, () => moveMilestone(handle, id, place, neighbour.id));
          // A plan lists its milestones in milestone order.
          const plans = await listPlans(handle);
          return { milestones, plans, tickets: await ticketsAfter(handle, milestones) };
        }),
        (project, { milestones, plans, tickets }) => ({
          ...project,
          milestones,
          plans,
          ...(tickets === undefined ? {} : { tickets }),
        }),
        (_, { milestones }) => ({
          milestonesPage: {
            ...state.milestonesPage,
            ...revealRow(milestones, state.milestonesPage.query, filterMilestones, id),
            selected: id,
          },
        }),
      );
      return result?.milestones;
    },
    deleteMilestone(id) {
      return ticketWrite(
        milestoneWork(async (handle) => {
          // Gone from the milestones read after it, so its tickets are read again with them.
          return onHeldMilestone(id, () => deleteMilestone(handle, id));
        }),
        (project) => project,
        (_, deletion) => ({ notice: milestoneDeletionNotice(deletion), noticeKind: "info" }),
      );
    },

    queryPlans(query) {
      if (state.plansPage.query !== query)
        set({ plansPage: { ...state.plansPage, query, index: 0 } });
    },
    selectPlan(id, index) {
      const page = state.plansPage;
      if (page.selected !== id || page.index !== index) {
        set({ plansPage: { ...page, selected: id, index } });
      }
    },
    pushPlanForm(id) {
      const form = screen("plan-form");
      const top: Screen = id === undefined ? form : { ...form, planId: id };
      set({ screens: [...state.screens, top] });
      return top;
    },
    createPlan(plan) {
      return planSave((handle) => createPlan(handle, plan));
    },
    savePlan(id, change, ifEtag) {
      return planSave(async (handle) => {
        return onHeldPlan(id, () => updatePlan(handle, id, change, ifEtag));
      });
    },
    readPlan(id) {
      return queued(async () => {
        const project = state.project;
        if (project === null) {
          set({ notice: NO_PROJECT_NOTICE, noticeKind: "error" });
          return undefined;
        }
        try {
          await checkProjectSchema(project.handle);
          // The form names milestones and tickets, which may have changed with the plan.
          const [tickets, milestones, plans] = await Promise.all([
            listTickets(project.handle),
            listMilestones(project.handle),
            listPlans(project.handle),
          ]);
          const held = state.project?.plans.find((each) => each.id === id);
          const current = state.project;
          if (current?.handle === project.handle) {
            set(withProject({ ...current, tickets, milestones, plans }));
          }
          const plan = plans.find((each) => each.id === id);
          if (plan === undefined) throw planDeleted(id, held);
          return plan;
        } catch (error) {
          fail(error, project.handle);
          return undefined;
        }
      });
    },
    async deletePlan(id) {
      const result = await write(
        planWork(async (handle) => {
          const deletion = await onHeldPlan(id, () => deletePlan(handle, id));
          return { deletion, plans: await listPlans(handle) };
        }),
        (project, { plans }) => ({ ...project, plans }),
        (_, { deletion }) => ({
          notice: `plan "${deletion.deleted.name}" deleted`,
          noticeKind: "info",
        }),
      );
      return result?.deletion;
    },
    pushPlan(id) {
      const project = state.project;
      const plan = project?.plans.find((each) => each.id === id);
      const top: Screen = {
        ...screen("plan"),
        planId: id,
        ...(project === null || plan === undefined ? {} : { planView: planViewStart() }),
      };
      set({ screens: [...state.screens, top] });
      return top;
    },
    pushMilestonePlan(id) {
      const project = state.project;
      const milestone = project?.milestones.find((each) => each.id === id);
      const top: Screen = {
        ...screen("plan"),
        milestoneId: id,
        ...(project === null || milestone === undefined ? {} : { planView: planViewStart() }),
      };
      set({ screens: [...state.screens, top] });
      return top;
    },
    pushDescription(of) {
      const top: Screen = { ...screen("description"), ...of };
      set({ screens: [...state.screens, top] });
      return top;
    },
    setPlanView(screenId, view) {
      const at = state.screens.findIndex((each) => each.id === screenId);
      const shown = state.screens[at];
      if (shown === undefined || shown.planView === view) return;
      const screens = [...state.screens];
      screens[at] = { ...shown, planView: view };
      set({ screens });
    },
    pushDiagram(pageId, index) {
      const project = state.project;
      const page = project === null ? undefined : pageOf(project, pageId);
      if (project === null || page === undefined) {
        set({ notice: "the page was deleted", noticeKind: "error" });
        return undefined;
      }
      const held = project.bodies.get(pageId);
      if (held !== undefined && drawnDiagram(held.body, index) === undefined) {
        set({ notice: goneDiagramsNotice([page.name]), noticeKind: "error" });
        return undefined;
      }
      const top: Screen = {
        ...screen("diagram"),
        pageId,
        diagram: index,
        diagramView: diagramViewStart(),
      };
      set({ screens: [...state.screens, top] });
      if (held === undefined) void showBody(pageId);
      return top;
    },
    setDiagramView(screenId, view) {
      const at = state.screens.findIndex((each) => each.id === screenId);
      const shown = state.screens[at];
      if (shown?.kind !== "diagram" || shown.diagramView === view) return;
      const screens = [...state.screens];
      screens[at] = { ...shown, diagramView: view };
      set({ screens });
    },
    pushDiagramSource(pageId, index) {
      const top: Screen = { ...screen("diagram-source"), pageId, diagram: index };
      set({ screens: [...state.screens, top] });
      return top;
    },
    removeFromPlan(plan, ticketId) {
      return queued(async () => {
        const project = state.project;
        if (project === null) {
          set({ notice: NO_PROJECT_NOTICE, noticeKind: "error" });
          return undefined;
        }
        if (readOnlyNotice !== null) {
          set({ notice: readOnlyNotice, noticeKind: "error" });
          return undefined;
        }
        const { handle } = project;
        try {
          await checkProjectSchema(handle);
          if (!project.tickets.some((each) => each.id === ticketId)) throw ticketNotFound(ticketId);
          await planWork((held) =>
            onHeldPlan(plan.id, () =>
              updatePlan(held, plan.id, removalChange(plan, ticketId), plan.etag),
            ),
          )(handle);
          const plans = await listPlans(handle);
          const current = state.project;
          if (current?.handle === handle) {
            set({
              ...withProject({ ...current, plans }),
              notice: `#${ticketId} removed from plan "${plan.name}"`,
              noticeKind: "info",
            });
          }
          return plans.find((each) => each.id === plan.id);
        } catch (error) {
          // The view acts on a ticket of the state, so an unknown one was deleted elsewhere.
          const deleted =
            error instanceof HacopaError &&
            error.details.rule === "plan-filter" &&
            error.details.field === "id";
          if (!(error instanceof HacopaError) || (error.code !== "conflict" && !deleted)) {
            fail(error, handle);
            return undefined;
          }
          log.logError("tui.error", error);
          try {
            const [tickets, milestones, plans] = await Promise.all([
              listTickets(handle),
              listMilestones(handle),
              listPlans(handle),
            ]);
            const current = state.project;
            if (current?.handle === handle) {
              set({
                ...withProject({ ...current, tickets, milestones, plans }),
                notice: deleted
                  ? `#${ticketId} was deleted elsewhere; the plan was read again`
                  : `plan "${plan.name}" changed elsewhere and was read again; nothing was removed`,
                noticeKind: "info",
              });
            }
          } catch (failure) {
            fail(failure, handle);
          }
          return undefined;
        }
      });
    },
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    actions,
  };
}
