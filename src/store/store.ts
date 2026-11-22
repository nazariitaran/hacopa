/** The project's own record, as its database holds it. */
export interface ProjectRecord {
  readonly id: string;
  readonly name: string;
}

/**
 * One project's storage. Every method returns a promise, so a provider that is not in-process can
 * stand behind it. Callers are services; they validate input before it reaches the store.
 */
export interface Store {
  getProject(): Promise<ProjectRecord>;
  renameProject(name: string): Promise<ProjectRecord>;
  close(): Promise<void>;
}
