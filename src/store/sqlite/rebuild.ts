import type { Database } from "bun:sqlite";

export interface TableRebuild {
  /** The table's name, which it keeps. */
  readonly table: string;
  /** The new `CREATE TABLE` statement, naming the table and any reference to itself by that name. */
  readonly create: string;
  /**
   * SQL expressions over the old table's columns, by the new column they fill. Every other column
   * the new table shares by name with the old one is copied as it is; the rest take their default.
   */
  readonly values?: Readonly<Record<string, string>>;
  /**
   * The table's indexes and triggers, which replace the old ones. By default the old ones are
   * created again from their stored SQL.
   */
  readonly after?: readonly string[];
}

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

function columnsOf(db: Database, table: string): string[] {
  return db
    .query<{ name: string }, []>(`PRAGMA table_info(${quoted(table)})`)
    .all()
    .map((column) => column.name);
}

function sequenceOf(db: Database, table: string): number | undefined {
  const rows = db
    .query<{ seq: number }, [string]>("SELECT seq FROM sqlite_sequence WHERE name = ?")
    .all(table);
  return rows.length === 0 ? undefined : Math.max(...rows.map((row) => row.seq));
}

function hasSequenceTable(db: Database): boolean {
  return db.query("SELECT 1 FROM sqlite_schema WHERE name = 'sqlite_sequence'").get() !== null;
}

/**
 * Rebuilds a table, for a change `ALTER TABLE` cannot make, inside a migration step. The old table
 * is renamed aside with `legacy_alter_table` on, so no other table's reference, trigger or view is
 * rewritten to follow it, and the new one is created under the table's own name, so a reference to
 * itself is right as written. Its `sqlite_sequence` value is kept: dropping the old table would
 * otherwise let a deleted id above the highest remaining one be given again.
 */
export function rebuildTable(db: Database, rebuild: TableRebuild): void {
  const { table } = rebuild;
  const aside = `${table}_rebuilt_from`;
  const sequenced = hasSequenceTable(db);
  const sequence = sequenced ? sequenceOf(db, table) : undefined;
  const after =
    rebuild.after ??
    db
      .query<{ sql: string }, [string]>(
        "SELECT sql FROM sqlite_schema WHERE tbl_name = ? AND type IN ('index', 'trigger') AND sql IS NOT NULL ORDER BY type, name",
      )
      .all(table)
      .map((row) => row.sql);
  const legacy = db.query<{ legacy_alter_table: number }, []>("PRAGMA legacy_alter_table").get();
  db.run("PRAGMA legacy_alter_table = ON");
  try {
    db.run(`ALTER TABLE ${quoted(table)} RENAME TO ${quoted(aside)}`);
  } finally {
    db.run(`PRAGMA legacy_alter_table = ${legacy?.legacy_alter_table === 1 ? "ON" : "OFF"}`);
  }
  db.run(rebuild.create);
  if (columnsOf(db, table).length === 0) {
    throw new Error("a table rebuild's statement did not create the table it names");
  }
  const old = new Set(columnsOf(db, aside));
  const values = rebuild.values ?? {};
  const columns = columnsOf(db, table);
  if (Object.keys(values).some((key) => !columns.includes(key))) {
    throw new Error("a table rebuild gives a value for a column the new table lacks");
  }
  const given = (column: string) => (Object.hasOwn(values, column) ? values[column] : undefined);
  const filled = columns.filter((column) => given(column) !== undefined || old.has(column));
  const select = filled.map((column) => given(column) ?? quoted(column));
  db.run(
    `INSERT INTO ${quoted(table)} (${filled.map(quoted).join(", ")}) SELECT ${select.join(", ")} FROM ${quoted(aside)}`,
  );
  db.run(`DROP TABLE ${quoted(aside)}`);
  for (const sql of after) db.run(sql);
  if (sequence !== undefined) {
    // sqlite_sequence has no unique index, so INSERT OR REPLACE would add a second row.
    const kept = Math.max(sequence, sequenceOf(db, table) ?? 0);
    db.run("DELETE FROM sqlite_sequence WHERE name = ?", [table]);
    db.run("INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)", [table, kept]);
  }
}
