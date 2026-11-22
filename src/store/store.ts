import type { StartupPage } from "../core/project.ts";
import type { StoredProjectSettings } from "../core/settings.ts";
import type { StatusPlace, StatusRecord, StatusRemoval } from "../core/status.ts";

/** The project's own record, as its database holds it. */
export interface ProjectRecord {
  readonly id: string;
  readonly name: string;
}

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

  /** Every status, in order. */
  listStatuses(): Promise<StatusRecord[]>;
  /** Adds a status at the end of the order. */
  addStatus(name: string, category: string): Promise<StatusRecord>;
  renameStatus(name: string, newName: string): Promise<StatusRecord>;
  /** Places the status before or after `anchor`, and returns every status in the new order. */
  moveStatus(name: string, place: StatusPlace, anchor: string): Promise<StatusRecord[]>;
  /**
   * Moves the status's tickets to `moveTo`, or to Backlog when it is not given, and removes the
   * status, in one transaction. Each moved ticket gets a new etag and update time.
   */
  removeStatus(name: string, moveTo?: string): Promise<StatusRemoval>;
  /** Makes the status the one new tickets start in, and takes the flag off the one that had it. */
  setStartingStatus(name: string): Promise<StatusRecord>;

  // Project settings. The name is `renameProject`. A setting given `undefined` is removed, so its
  // default applies.
  getProjectSettings(): Promise<StoredProjectSettings>;
  setStartupPage(page: StartupPage | undefined): Promise<StoredProjectSettings>;
  setProjectTheme(theme: string | undefined): Promise<StoredProjectSettings>;

  close(): Promise<void>;
}
