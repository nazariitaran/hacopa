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
 */
export interface Store {
  getProject(): Promise<ProjectRecord>;
  renameProject(name: string): Promise<ProjectRecord>;

  /** Every status, in order. */
  listStatuses(): Promise<StatusRecord[]>;
  /** Adds a status at the end of the order. */
  addStatus(name: string, category: string): Promise<StatusRecord>;
  renameStatus(id: number, name: string): Promise<StatusRecord>;
  /** Places the status before or after `anchor`, and returns every status in the new order. */
  moveStatus(id: number, place: StatusPlace, anchor: number): Promise<StatusRecord[]>;
  /**
   * Moves the status's tickets to `moveTo`, or to Backlog when it is not given, and removes the
   * status, in one transaction.
   */
  removeStatus(id: number, moveTo?: number): Promise<StatusRemoval>;
  /** Makes the status the one new tickets start in, and takes the flag off the one that had it. */
  setStartingStatus(id: number): Promise<StatusRecord>;

  close(): Promise<void>;
}
