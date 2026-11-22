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
  close(): Promise<void>;
}
