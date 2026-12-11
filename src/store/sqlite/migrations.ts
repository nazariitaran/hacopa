import type { Database } from "bun:sqlite";

/**
 * One step from the version before it to `version`. It runs inside the migration's write
 * transaction with foreign keys off, so it may rebuild a table; a step that leaves a broken
 * reference fails the whole migration.
 */
export interface Migration {
  readonly version: number;
  readonly migrate: (db: Database) => void;
}

/** The schema of the first release. A database stamped below it is not one hacopa can open. */
export const BASELINE_VERSION = 1;

/**
 * Every schema change since the baseline, in order, one version each. A change to `schema.sql`
 * adds the step that makes the same change to an existing database.
 */
export const MIGRATIONS: readonly Migration[] = [];

/** The version a database has after every step of `migrations`. */
export function latestVersion(migrations: readonly Migration[]): number {
  return migrations.at(-1)?.version ?? BASELINE_VERSION;
}
