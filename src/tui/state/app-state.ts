import { HacopaError } from "../../core/errors.ts";
import { ICONS, type Icons } from "../../core/icons.ts";
import {
  type ProjectSettingChange,
  type SettingEntry,
  USER_SETTING_DEFAULTS,
  type UserSettingKey,
  type UserSettings,
} from "../../core/settings.ts";
import type { StatusPlace, StatusRecord, StatusRemoval } from "../../core/status.ts";
import { appliedTheme, unknownThemeNotice } from "../../core/themes/names.ts";
import type { Theme } from "../../core/themes/tokens.ts";
import type { NewTicket, TicketChange, TicketRecord } from "../../core/ticket.ts";
import type { Logger } from "../../log/logger.ts";
import type { ProjectHandle } from "../../service/projects.ts";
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
import { createTicket, listTickets, updateTicket } from "../../service/tickets.ts";
import { setUserSetting, userSettings, userSettingsFile } from "../../service/user-settings.ts";

export type ScreenKind = "tickets" | "docs" | "dialog" | "settings";

export interface Screen {
  readonly id: number;
  readonly kind: ScreenKind;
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
  /** The user settings the look was read from; the defaults when `settings.json` does not read. */
  readonly user: UserSettings;
  /** The full path of `settings.json`. */
  readonly settingsFile: string;
}

export interface AppActions {
  /**
   * Reads the project into the state and makes it the open one. False when the read failed, which
   * leaves the open project as it was.
   */
  load(project: ProjectHandle): Promise<boolean>;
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
  pushScreen(kind: ScreenKind): Screen;
  /** Replaces the top screen, or pushes one onto an empty stack. */
  replaceScreen(kind: ScreenKind): Screen;
  popScreen(): void;
  /**
   * Makes the page the only screen. A page of that kind at the bottom of the stack stays, with its
   * state, and the screens over it close; any other stack gives way to a new page.
   */
  showPage(kind: ScreenKind): void;
  showNotice(text: string, kind?: NoticeKind): void;
  clearNotice(): void;
  /** Shows the error as the notice and logs it. */
  showError(error: unknown): void;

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
  moveStatus(
    name: string,
    place: StatusPlace,
    anchor: string,
  ): Promise<readonly StatusRecord[] | undefined>;
  /** Moves the status's tickets to `moveTo`, or to Backlog when it is not given. */
  removeStatus(name: string, moveTo?: string): Promise<StatusRemoval | undefined>;
}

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

export function createAppStore(options: { readonly log: Logger; readonly env: Env }): AppStore {
  const { log, env } = options;
  // The theme or settings problem the last read found, so a refresh does not show it again.
  let appearanceProblem: string | null = null;
  let readOnlyNotice: string | null = null;
  let nextScreenId = 1;
  const listeners = new Set<() => void>();
  // Service calls run one at a time, so a slow read cannot land after a later write and undo it.
  let queue: Promise<unknown> = Promise.resolve();

  function set(patch: Partial<AppState>): void {
    state = { ...state, ...patch };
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
    settingsFile: userSettingsFile(env),
    ...appearance(null, null).look,
  };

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

  /** Checks the stamp, runs the service call and puts its result in the state with `apply`. */
  function write<T>(
    work: (handle: ProjectHandle) => Promise<T>,
    apply: (project: ProjectState, result: T) => ProjectState,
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
        await checkProjectSchema(project.handle);
        const result = await work(project.handle);
        const current = state.project;
        if (current?.handle === project.handle) set({ project: apply(current, result) });
        return result;
      } catch (error) {
        fail(error, project.handle);
        return undefined;
      }
    });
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
          set({ project: next, ...appearance(next, state.notice).look });
        }
        return undefined;
      } catch (error) {
        return refusal(error, project.handle);
      }
    });
  }

  function screen(kind: ScreenKind): Screen {
    return { id: nextScreenId++, kind };
  }

  const actions: AppActions = {
    load(handle) {
      return queued(async () => {
        const previous = state.project?.handle;
        log.setProject(handle.id);
        try {
          const project = await read(handle);
          if (previous === handle) {
            set({ project, ...appearance(project, state.notice).look });
          } else {
            readOnlyNotice = null;
            set({ project, readOnly: false, ...appearance(project, state.notice).look });
          }
          return true;
        } catch (error) {
          fail(error, handle);
          log.setProject(previous?.id ?? null);
          return false;
        }
      });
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
          set({ project, ...appearance(project, state.notice).look });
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
    showPage(kind) {
      const [bottom] = state.screens;
      if (bottom?.kind !== kind) set({ screens: [screen(kind)] });
      else if (state.screens.length > 1) set({ screens: [bottom] });
    },
    showNotice(text, kind = "info") {
      set({ notice: text, noticeKind: kind });
    },
    clearNotice() {
      if (state.notice !== null) set({ notice: null, noticeKind: "info" });
    },
    showError: fail,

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
    moveStatus(name, place, anchor) {
      return write(
        (handle) => moveStatus(handle, name, place, anchor),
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
