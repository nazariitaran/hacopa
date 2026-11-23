import { HacopaError } from "../../core/errors.ts";
import { ICONS, type Icons } from "../../core/icons.ts";
import {
  type ProjectSettingChange,
  type SettingEntry,
  USER_SETTING_DEFAULTS,
  type UserSettingKey,
  type UserSettings,
} from "../../core/settings.ts";
import { type StatusRecord, type StatusRemoval, sameStatusName } from "../../core/status.ts";
import { appliedTheme, unknownThemeNotice } from "../../core/themes/names.ts";
import type { Theme } from "../../core/themes/tokens.ts";
import {
  type NewTicket,
  type TicketChange,
  type TicketDeletion,
  type TicketRecord,
  ticketNotFound,
} from "../../core/ticket.ts";
import type { Logger } from "../../log/logger.ts";
import {
  createProject,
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
import { setUserSetting, userSettings, userSettingsFile } from "../../service/user-settings.ts";
import { placeInList, placeTicket, type TicketMove } from "./ticket-moves.ts";
import { selectionAfterChange } from "./ticket-selection.ts";
import {
  TICKET_TABLE_START,
  type TicketTableSort,
  type TicketTableState,
  tableRows,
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
  | "docs"
  | "start"
  | "dialog"
  | "settings"
  | "palette"
  | "help"
  | "ticket"
  | "ticket-form";

/** The kinds that need nothing but their kind; a ticket's detail comes from `pushTicket()`. */
export type PlainScreenKind = Exclude<ScreenKind, "ticket">;

export interface Screen {
  readonly id: number;
  readonly kind: ScreenKind;
  /** The ticket a `ticket` screen, a ticket's detail, shows, or a `ticket-form` screen edits. */
  readonly ticketId?: number;
}

/** What the start page offers a folder that opens no project. */
export interface StartChoices {
  /** The name a project created here gets unless another is given. */
  readonly defaultName: string;
  /** The registered projects' names, which the folder can be linked to. */
  readonly projects: readonly string[];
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
  /** The full path of `settings.json`. */
  readonly settingsFile: string;
  /** The Tickets page's view and the selected ticket; loading another project starts them afresh. */
  readonly ticketsPage: TicketsPageState;
  /** The table view's sort and filter; they last until hacopa quits. */
  readonly ticketTable: TicketTableState;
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
   * Makes the page the only screen. A page of that kind at the bottom of the stack stays, with its
   * state, and the screens over it close; any other stack gives way to a new page.
   */
  showPage(kind: PlainScreenKind): void;
  showNotice(text: string, kind?: NoticeKind): void;
  /** Shows the view on the Tickets page; the selection stays. */
  showTicketsView(view: TicketView): void;
  /** Selects a ticket by id, shared by every view; `null` selects none. */
  selectTicket(id: number | null): void;
  clearNotice(): void;
  /** Shows the error as the notice and logs it. */
  showError(error: unknown): void;

  // The table view's sort and filter.
  /** `null` is rank order. */
  sortTicketTable(sort: TicketTableSort | null): void;
  filterTicketTable(filter: string): void;

  // The settings screen's writes. Each resolves to the message of a refused or failed write, which
  // the screen shows under its field, or to undefined once the value is saved.
  /** `undefined` removes the key, so its default applies. */
  setUserSetting(key: UserSettingKey, value: unknown): Promise<string | undefined>;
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

  // The ticket form. Its writes resolve to the saved record, or to a `validation` or `conflict`
  // refusal, which the form shows or asks about; any other failure is the notice and resolves to
  // undefined.
  /** Pushes the form: an edit of the ticket, or a new ticket when no id is given. */
  pushTicketForm(id?: number): Screen;
  /** Takes the screen off the stack wherever it stands. */
  closeScreen(id: number): void;
  /** Reads the statuses and the tickets again through the service, and gives back the ticket. */
  readTicket(id: number): Promise<TicketRecord | undefined>;
  /** Creates the ticket, at the end of the order, and selects it. */
  saveNewTicket(ticket: NewTicket): Promise<TicketSave | undefined>;
  /** Changes the ticket if its etag is still `ifEtag`. */
  saveTicket(id: number, change: TicketChange, ifEtag: string): Promise<TicketSave | undefined>;
}

/** What a ticket form's write came to. */
export type TicketSave = { readonly saved: TicketRecord } | { readonly refused: HacopaError };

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

const NO_CHOICES: StartChoices = { defaultName: "", projects: [] };

/** A handle no longer used; a failure to close it changes nothing the app shows. */
async function closeQuietly(handle: ProjectHandle): Promise<void> {
  try {
    await handle.close();
  } catch {}
}

type Appearance = Pick<AppState, "theme" | "icons" | "user">;

function isNewerSchema(error: HacopaError): boolean {
  const { found, expected } = error.details;
  return typeof found === "number" && typeof expected === "number" && found > expected;
}

function projectTheme(settings: readonly SettingEntry[]): string | undefined {
  const theme = settings.find((entry) => entry.key === "theme")?.value;
  return typeof theme === "string" ? theme : undefined;
}

function projectName(handle: ProjectHandle, settings: readonly SettingEntry[]): string {
  const name = settings.find((entry) => entry.key === "name")?.value;
  return typeof name === "string" ? name : handle.name;
}

/** The page the project setting `startupPage` names: `board` is on the Tickets page. */
function startupPage(project: ProjectState): PlainScreenKind {
  const page = project.settings.find((entry) => entry.key === "startupPage")?.value;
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
    ? `ticket ${ids[0]} was deleted`
    : `tickets ${ids.join(", ")} were deleted`;
}

function deletionNotice(deletion: TicketDeletion): string {
  const lost = deletion.changedTicketIds.length;
  const deleted = `ticket ${deletion.deleted.id} deleted`;
  if (lost === 0) return deleted;
  return `${deleted}; ${lost} ${lost === 1 ? "ticket" : "tickets"} lost a dependency`;
}

function statusConflictNotice(id: number): string {
  return `ticket ${id} changed elsewhere, so its status was not changed; it now shows as saved`;
}

/**
 * Closes the details of tickets the project no longer holds, wherever they stand on the stack, and
 * says which tickets were deleted, unless the same change brought a notice of its own.
 * Another project closes every detail, with no notice.
 */
function withoutGoneDetails(before: AppState, next: AppState): Partial<AppState> {
  if (!next.screens.some((screen) => screen.kind === "ticket")) return {};
  const held = new Set(next.project?.tickets.map((ticket) => ticket.id));
  const sameProject = before.project !== null && before.project.handle === next.project?.handle;
  const gone = next.screens.filter(
    (screen) =>
      screen.kind === "ticket" &&
      (!sameProject || screen.ticketId === undefined || !held.has(screen.ticketId)),
  );
  if (gone.length === 0) return {};
  const screens = next.screens.filter((screen) => !gone.includes(screen));
  const ids = [...new Set(gone.flatMap((screen) => screen.ticketId ?? []))].sort((a, b) => a - b);
  const newNotice = next.notice !== null && next.notice !== before.notice;
  if (!sameProject || ids.length === 0 || newNotice) return { screens };
  return { screens, notice: deletedNotice(ids), noticeKind: "info" };
}

/** The table view's rows of the project under the sort and filter, with every ticket. */
function tableOf(project: ProjectState, table: TicketTableState) {
  return { rows: tableRows(project.tickets, project.statuses, table), tickets: project.tickets };
}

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
    return error instanceof HacopaError
      ? error.message
      : `an unexpected error stopped the action; see ${log.file()}`;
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
    let failure: unknown;
    let problem: string | null = null;
    try {
      user = userSettings(env);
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
    ...appearance(null, null).look,
  };

  /**
   * The patch that makes `project` the state's: the selection stays on its ticket, or moves on when
   * that ticket is gone, or, on the table, when the filter no longer shows it; another project
   * starts the Tickets page and the table afresh.
   */
  function withProject(
    project: ProjectState,
  ): Pick<AppState, "project" | "ticketsPage" | "ticketTable"> {
    const before = state.project;
    const same = before?.handle === project.handle;
    const page = same ? state.ticketsPage : TICKETS_PAGE_START;
    const table = same ? state.ticketTable : TICKET_TABLE_START;
    let selected = selectionAfter(before?.tickets ?? [], project.tickets, page.selected);
    if (before !== null && same && page.view === "table" && selected === page.selected) {
      selected = tableSelection(tableOf(before, table), tableOf(project, table), selected);
    }
    return {
      project,
      ticketsPage: selected === page.selected ? page : { ...page, selected },
      ticketTable: table,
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
    const [settings, statuses, tickets] = await Promise.all([
      listProjectSettings(handle),
      listStatuses(handle),
      listTickets(handle),
    ]);
    return { handle, name: projectName(handle, settings), settings, statuses, tickets };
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

  /** Reads the project into the state; run it inside `queued()`. */
  async function loadNow(handle: ProjectHandle): Promise<boolean> {
    const previous = state.project?.handle;
    log.setProject(handle.id);
    try {
      const project = await read(handle);
      if (previous === handle) {
        set({ ...withProject(project), ...appearance(project, state.notice).look });
      } else {
        readOnlyNotice = null;
        set({
          ...withProject(project),
          readOnly: false,
          ...appearance(project, state.notice).look,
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
    const selected = selectionAfterChange(page.view, state.ticketTable, before, next, id);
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
        const saved = await work(project.handle);
        const current = state.project;
        if (current?.handle === project.handle) {
          const patch = withProject(apply(current, saved));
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
        const handle = state.project?.handle;
        if (handle === undefined) {
          const { look, read } = appearance(null, state.notice);
          set(look);
          return read;
        }
        try {
          const project = await read(handle);
          set({ ...withProject(project), ...appearance(project, state.notice).look });
          return true;
        } catch (error) {
          fail(error, handle);
          return false;
        }
      });
    },
    createTicket(ticket) {
      return write(
        (handle) => createTicket(handle, ticket),
        (project, created) => ({ ...project, tickets: [...project.tickets, created] }),
      );
    },
    updateTicket(id, change, ifEtag) {
      return write(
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
      set({ screens: [...state.screens.slice(0, -1), top] });
      return top;
    },
    popScreen() {
      if (state.screens.length > 0) set({ screens: state.screens.slice(0, -1) });
    },
    pushTicket(id) {
      const top: Screen = { ...screen("ticket"), ticketId: id };
      set({ screens: [...state.screens, top] });
      return top;
    },
    showPage(kind) {
      const [bottom] = state.screens;
      if (bottom?.kind !== kind) set({ screens: [screen(kind)] });
      else if (state.screens.length > 1) set({ screens: [bottom] });
    },
    showNotice(text, kind = "info") {
      set({ notice: text, noticeKind: kind });
    },
    showTicketsView(view) {
      if (state.ticketsPage.view !== view) set({ ticketsPage: { ...state.ticketsPage, view } });
    },
    selectTicket(id) {
      if (state.ticketsPage.selected !== id) {
        set({ ticketsPage: { ...state.ticketsPage, selected: id } });
      }
    },
    clearNotice() {
      if (state.notice !== null) set({ notice: null, noticeKind: "info" });
    },
    showError: fail,

    sortTicketTable(sort) {
      set({ ticketTable: { ...state.ticketTable, sort } });
    },
    filterTicketTable(filter) {
      if (state.ticketTable.filter === filter) return;
      const table = { ...state.ticketTable, filter };
      const project = state.project;
      const page = state.ticketsPage;
      const selected =
        project === null
          ? page.selected
          : tableSelection(
              tableOf(project, state.ticketTable),
              tableOf(project, table),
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
    setProjectSetting(change) {
      return settingWrite(
        (handle) => setProjectSetting(handle, change, env),
        (project, entry) => ({
          ...project,
          name: change.key === "name" ? change.value : project.name,
          settings: project.settings.map((each) => (each.key === entry.key ? entry : each)),
        }),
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
      // The tickets name their status, so they are read again.
      return settingWrite(
        async (handle) => ({
          renamed: await renameStatus(handle, name, newName),
          tickets: await listTickets(handle),
        }),
        (project, { renamed, tickets }) => ({
          ...project,
          statuses: project.statuses.map((status) => (status.id === renamed.id ? renamed : status)),
          tickets,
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
      const result = await write(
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
        set({ screens: state.screens.filter((each) => each.id !== id) });
      }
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
          // A status added or renamed elsewhere may be the ticket's now, and a rename changes the
          // status every other ticket names, so the statuses and the tickets are read together.
          const [statuses, tickets] = await Promise.all([
            listStatuses(project.handle),
            listTickets(project.handle),
          ]);
          const current = state.project;
          if (current?.handle === project.handle) {
            set(withProject({ ...current, statuses, tickets }));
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
      );
    },
    saveTicket(id, change, ifEtag) {
      return ticketSave((handle) => updateTicket(handle, id, change, ifEtag), withTicket, false);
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
        const changed = await writeNow(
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
              : { notice: `ticket ${id} is now in ${ticket.status}`, noticeKind: "info" }),
          }),
        );
        return conflict ? undefined : changed;
      });
    },
    async deleteTicket(id) {
      // The service names the tickets that lost the dependency, so the tickets are read again.
      const result = await write(
        async (handle) => ({
          deletion: await deleteTicket(handle, id),
          tickets: await listTickets(handle),
        }),
        (project, { tickets }) => ({ ...project, tickets }),
        (project, { deletion }) => ({
          ...selectionPatch(project, id),
          notice: deletionNotice(deletion),
          noticeKind: "info",
        }),
      );
      return result?.deletion;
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
