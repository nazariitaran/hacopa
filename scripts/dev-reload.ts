// Recreates a project's data across a schema change: `dump` runs with the build that made the
// database, `load` with the new one. Both read and write the rows with SQL, keeping every id, rank,
// etag and time, so the new database lists the same tickets and statuses byte for byte.
//
// Usage:
//   bun scripts/dev-reload.ts dump <file> [--project <name>]
//   bun scripts/dev-reload.ts load <file> [--name <name>]
//
// `dump` finds the project as a command does: `--project`, else the working directory. `load`
// creates the project in the data folder that HACOPA_HOME names and registers no folder; run
// `hacopa init --link <name>` in the project's folder to open it from there.
import { type Database, SQLiteError } from "bun:sqlite";
import { randomBytes } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { checkDependencies } from "../src/core/dependencies.ts";
import { HacopaError } from "../src/core/errors.ts";
import { isProjectId } from "../src/core/ids.ts";
import { checkProjectName } from "../src/core/project.ts";
import { rankParts } from "../src/core/rank.ts";
import { sanitize } from "../src/core/sanitize.ts";
import { isStatusCategory } from "../src/core/status.ts";
import { isEtag } from "../src/core/ticket.ts";
import { resolveProject } from "../src/service/projects.ts";
import { projectDatabasePath, projectFolder } from "../src/store/paths.ts";
import { lockRegistry, projectById, projectByName, withProject } from "../src/store/registry.ts";
import { openDatabaseFile, SETTING, writeTransaction } from "../src/store/sqlite/database.ts";
import { createProjectDatabase } from "../src/store/sqlite/sqlite-store.ts";
import { readStatuses } from "../src/store/sqlite/status-rows.ts";

export const DUMP_VERSION = 1;

const SEQUENCES = ["status", "ticket", "tag"] as const;
type Sequence = (typeof SEQUENCES)[number];

export interface DumpStatus {
  readonly id: number;
  readonly name: string;
  readonly category: string;
  readonly position: number;
  readonly isFixed: boolean;
  readonly isStarting: boolean;
}

export interface DumpTicket {
  readonly id: number;
  readonly title: string;
  readonly description: string | null;
  readonly statusId: number;
  readonly assignee: string | null;
  readonly rank: string;
  /** Milliseconds since the Unix epoch, as the database holds them. */
  readonly created: number;
  readonly updated: number;
  readonly etag: string;
  readonly tagIds: readonly number[];
  readonly dependsOn: readonly number[];
}

export interface Dump {
  readonly version: number;
  readonly project: { readonly id: string; readonly name: string };
  /** The `setting` rows other than the project's id and name. */
  readonly settings: Readonly<Record<string, string>>;
  /** The last id each AUTOINCREMENT table gave, so a removed id is not given again. */
  readonly sequences: Readonly<Record<Sequence, number>>;
  readonly statuses: readonly DumpStatus[];
  readonly tags: readonly { readonly id: number; readonly name: string }[];
  readonly tickets: readonly DumpTicket[];
}

type Env = Readonly<Record<string, string | undefined>>;

function readDump(db: Database): Omit<Dump, "version"> {
  const settings: Record<string, string> = {};
  let id: string | undefined;
  let name: string | undefined;
  for (const row of db
    .query<{ key: string; value: string }, []>("SELECT key, value FROM setting ORDER BY key")
    .all()) {
    if (row.key === SETTING.projectId) id = row.value;
    else if (row.key === SETTING.projectName) name = row.value;
    else settings[row.key] = row.value;
  }
  if (id === undefined || name === undefined) {
    const missing = id === undefined ? SETTING.projectId : SETTING.projectName;
    throw new HacopaError(
      "validation",
      `the project database has no ${missing} setting, so its dump could not be loaded`,
      { rule: "dump-source", key: missing },
    );
  }

  const sequences = { status: 0, ticket: 0, tag: 0 };
  for (const row of db
    .query<{ name: string; seq: number }, []>("SELECT name, seq FROM sqlite_sequence")
    .all()) {
    if ((SEQUENCES as readonly string[]).includes(row.name)) {
      sequences[row.name as Sequence] = row.seq;
    }
  }

  const statuses = readStatuses(db).map((s) => ({
    id: s.id,
    name: s.name,
    category: s.category,
    position: s.position,
    isFixed: s.isFixed,
    isStarting: s.isStarting,
  }));
  const tags = db
    .query<{ id: number; name: string }, []>("SELECT id, name FROM tag ORDER BY id")
    .all();

  const tagIds = new Map<number, number[]>();
  for (const row of db
    .query<{ ticket_id: number; tag_id: number }, []>(
      "SELECT ticket_id, tag_id FROM ticket_tag ORDER BY ticket_id, tag_id",
    )
    .all()) {
    tagIds.set(row.ticket_id, [...(tagIds.get(row.ticket_id) ?? []), row.tag_id]);
  }
  const dependsOn = new Map<number, number[]>();
  for (const row of db
    .query<{ ticket_id: number; depends_on_id: number }, []>(
      "SELECT ticket_id, depends_on_id FROM ticket_dependency ORDER BY ticket_id, depends_on_id",
    )
    .all()) {
    dependsOn.set(row.ticket_id, [...(dependsOn.get(row.ticket_id) ?? []), row.depends_on_id]);
  }

  interface TicketRow {
    id: number;
    title: string;
    description: string | null;
    status_id: number;
    assignee: string | null;
    rank: string;
    created: number;
    updated: number;
    etag: string;
  }
  const tickets = db
    .query<TicketRow, []>(
      `SELECT id, title, description, status_id, assignee, rank, created, updated, etag
       FROM ticket ORDER BY id`,
    )
    .all()
    .map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      statusId: row.status_id,
      assignee: row.assignee,
      rank: row.rank,
      created: row.created,
      updated: row.updated,
      etag: row.etag,
      tagIds: tagIds.get(row.id) ?? [],
      dependsOn: dependsOn.get(row.id) ?? [],
    }));

  return { project: { id, name }, settings, sequences, statuses, tags, tickets };
}

/** The dump holds the project's content, so only its owner may read it. */
function writePrivateFile(path: string, text: string): void {
  const temp = `${path}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    const fd = openSync(temp, "wx", 0o600);
    try {
      writeFileSync(fd, text);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, path);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

/** Writes the project's rows to `file` and returns what it wrote. */
export async function dump(file: string, place: { cwd: string; env: Env; project?: string }) {
  const project = resolveProject(place);
  const path = projectDatabasePath(project.id, place.env);
  if (!existsSync(path)) {
    throw new HacopaError("not-found", `project "${project.name}" has no database at ${path}`, {
      id: project.id,
    });
  }
  const db = await openDatabaseFile(path);
  let data: Dump;
  try {
    data = { version: DUMP_VERSION, ...db.transaction(() => readDump(db)).deferred() };
  } finally {
    db.close();
  }
  if (data.project.id !== project.id) {
    throw new HacopaError(
      "validation",
      `the database of project ${project.id} holds the project id ${data.project.id}`,
      { rule: "dump-source", key: SETTING.projectId },
    );
  }
  writePrivateFile(file, `${JSON.stringify(data, null, 2)}\n`);
  return data;
}

/** Reads the file first, so a file that cannot be read is not reported as invalid JSON. */
export function readDumpFile(path: string): Dump {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? "an unknown error";
    if (code === "ENOENT") throw new HacopaError("not-found", `${path} does not exist`);
    throw new HacopaError("unexpected", `${path} could not be read: ${code}`, { file: path });
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw invalid("it is not valid JSON");
  }
  return parseDump(value);
}

function invalid(reason: string): HacopaError {
  return new HacopaError("validation", `the dump file is not valid: ${reason}`, {
    rule: "dump-file",
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isInt = (v: unknown) => Number.isSafeInteger(v);
const isId = (v: unknown) => isInt(v) && (v as number) > 0;
const isText = (v: unknown) => typeof v === "string";
const isTextOrNull = (v: unknown) => v === null || typeof v === "string";
const isFlag = (v: unknown) => typeof v === "boolean";
const isIds = (v: unknown) => Array.isArray(v) && v.every(isId);

function checkList(value: unknown, what: string, fields: Record<string, (v: unknown) => boolean>) {
  if (!Array.isArray(value)) throw invalid(`${what} is not a list`);
  value.forEach((item, n) => {
    if (!isObject(item)) throw invalid(`${what}[${n}] is not an object`);
    for (const [field, ok] of Object.entries(fields)) {
      if (!ok(item[field]))
        throw invalid(`${what}[${n}].${field} is missing or has the wrong type`);
    }
  });
}

export function parseDump(value: unknown): Dump {
  if (!isObject(value)) throw invalid("it is not an object");
  if (value.version !== DUMP_VERSION) {
    throw invalid(
      `its version is ${JSON.stringify(value.version)}; this script reads ${DUMP_VERSION}`,
    );
  }
  const project = value.project;
  if (!isObject(project) || !isText(project.id) || !isText(project.name)) {
    throw invalid("project is not an object with an id and a name");
  }
  if (!isProjectId(project.id as string)) throw invalid("project.id is not a project id");
  const { settings, sequences } = value;
  if (!isObject(settings) || !Object.values(settings).every(isText)) {
    throw invalid("settings is not an object of strings");
  }
  if (
    !isObject(sequences) ||
    !SEQUENCES.every((name) => isInt(sequences[name]) && (sequences[name] as number) >= 0)
  ) {
    throw invalid(`sequences does not hold a number for each of ${SEQUENCES.join(", ")}`);
  }
  checkList(value.statuses, "statuses", {
    id: isId,
    name: isText,
    category: isText,
    position: isInt,
    isFixed: isFlag,
    isStarting: isFlag,
  });
  checkList(value.tags, "tags", { id: isId, name: isText });
  checkList(value.tickets, "tickets", {
    id: isId,
    title: isText,
    description: isTextOrNull,
    statusId: isId,
    assignee: isTextOrNull,
    rank: isText,
    created: isInt,
    updated: isInt,
    etag: isText,
    tagIds: isIds,
    dependsOn: isIds,
  });
  const data = value as unknown as Dump;
  checkRows(data);
  return data;
}

/**
 * The rules a hand-edited or truncated dump could break and the schema does not enforce. Names are
 * not checked: a dump comes from hacopa itself.
 */
function checkRows(data: Dump): void {
  const fixed = data.statuses.filter((s) => s.isFixed);
  if (fixed.length !== 1 || fixed[0]?.category !== "backlog") {
    throw invalid("it needs exactly one fixed status, in the backlog category");
  }
  if (data.statuses.filter((s) => s.isStarting).length !== 1) {
    throw invalid("it needs exactly one starting status");
  }
  const positions = data.statuses.map((s) => s.position).sort((a, b) => a - b);
  if (positions.some((position, n) => position !== n)) {
    throw invalid("the status positions are not 0 to n - 1");
  }
  for (const status of data.statuses) {
    if (!isStatusCategory(status.category)) throw invalid(`status ${status.id} has no category`);
  }
  const statusIds = new Set(data.statuses.map((s) => s.id));
  const tagIds = new Set(data.tags.map((t) => t.id));
  const graph = new Map(data.tickets.map((t) => [t.id, t.dependsOn]));
  for (const ticket of data.tickets) {
    if (!statusIds.has(ticket.statusId)) {
      throw invalid(`ticket ${ticket.id} is in status ${ticket.statusId}, which the dump lacks`);
    }
    const unknownTag = ticket.tagIds.find((id) => !tagIds.has(id));
    if (unknownTag !== undefined) {
      throw invalid(`ticket ${ticket.id} has tag ${unknownTag}, which the dump lacks`);
    }
    try {
      rankParts(ticket.rank);
    } catch {
      throw invalid(`ticket ${ticket.id} has a rank that is not a valid key`);
    }
    if (!isEtag(ticket.etag)) throw invalid(`ticket ${ticket.id} has a malformed etag`);
    try {
      checkDependencies(graph, ticket.dependsOn, ticket.id);
    } catch (error) {
      if (!(error instanceof HacopaError)) throw error;
      throw invalid(error.message);
    }
  }
}

function writeRows(db: Database, data: Dump): void {
  // The new database starts with the default statuses; the dump's replace them.
  db.run("DELETE FROM status");
  const status = db.query(
    "INSERT INTO status (id, name, category, position, is_fixed, is_starting) VALUES (?, ?, ?, ?, ?, ?)",
  );
  for (const s of data.statuses) {
    status.run(s.id, s.name, s.category, s.position, s.isFixed ? 1 : 0, s.isStarting ? 1 : 0);
  }
  const setting = db.query("INSERT INTO setting (key, value) VALUES (?, ?)");
  for (const [key, value] of Object.entries(data.settings)) {
    if (key === SETTING.projectId || key === SETTING.projectName) {
      throw invalid(`settings holds ${key}, which comes from project`);
    }
    setting.run(key, value);
  }
  const tag = db.query("INSERT INTO tag (id, name) VALUES (?, ?)");
  for (const t of data.tags) tag.run(t.id, t.name);
  const ticket = db.query(
    `INSERT INTO ticket (id, title, description, status_id, assignee, rank, created, updated, etag)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const ticketTag = db.query("INSERT INTO ticket_tag (ticket_id, tag_id) VALUES (?, ?)");
  const dependency = db.query(
    "INSERT INTO ticket_dependency (ticket_id, depends_on_id) VALUES (?, ?)",
  );
  for (const t of data.tickets) {
    ticket.run(
      t.id,
      t.title,
      t.description,
      t.statusId,
      t.assignee,
      t.rank,
      t.created,
      t.updated,
      t.etag,
    );
  }
  for (const t of data.tickets) {
    for (const id of t.tagIds) ticketTag.run(t.id, id);
    for (const id of t.dependsOn) dependency.run(t.id, id);
  }
  const sequence = db.query("INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)");
  for (const name of SEQUENCES) {
    const top = db.query<{ top: number | null }, []>(`SELECT max(id) AS top FROM ${name}`).get();
    db.run("DELETE FROM sqlite_sequence WHERE name = ?", [name]);
    sequence.run(name, Math.max(data.sequences[name], top?.top ?? 0));
  }
}

/**
 * Creates the project from the dump under the registry lock, refusing a name or id the registry
 * has, and writes the registry entry last, as `hacopa init` does.
 */
export async function load(data: Dump, options: { env: Env; name?: string }) {
  const name = options.name ?? data.project.name;
  checkProjectName(name);
  const id = data.project.id;
  if (!isProjectId(id)) throw invalid("project.id is not a project id");
  using lock = lockRegistry({ env: options.env });
  const registry = lock.read();
  const sameName = projectByName(registry, name);
  if (sameName !== undefined) {
    throw new HacopaError("name-taken", `a project named "${sameName.name}" exists; pass --name`, {
      name: sameName.name,
      id: sameName.id,
    });
  }
  if (projectById(registry, id) !== undefined || existsSync(projectFolder(id, options.env))) {
    throw new HacopaError(
      "project-exists",
      `the data folder already holds project ${id}; load into another data folder`,
      { id },
    );
  }
  try {
    await (await createProjectDatabase({ id, name }, options.env)).close();
    const db = await openDatabaseFile(projectDatabasePath(id, options.env));
    try {
      writeTransaction(db, () => writeRows(db, data));
    } catch (error) {
      if (!(error instanceof SQLiteError)) throw error;
      throw invalid(`its rows do not fit the database: ${error.message}`);
    } finally {
      db.close();
    }
    lock.write(withProject(registry, { id, name, folders: [] }));
  } catch (error) {
    rmSync(projectFolder(id, options.env), { recursive: true, force: true });
    throw error;
  }
  return { id, name };
}

const USAGE = `usage:
  bun scripts/dev-reload.ts dump <file> [--project <name>]
  bun scripts/dev-reload.ts load <file> [--name <name>]`;

/** Names, paths and messages can hold anything a stored value holds. */
function say(line: string): void {
  console.log(sanitize(`dev-reload: ${line}`));
}

function complain(line: string): void {
  console.error(sanitize(`dev-reload: ${line}`));
}

function usage(message: string): never {
  complain(`${message}\n${USAGE}`);
  process.exit(2);
}

function parse(argv: readonly string[]) {
  try {
    return parseArgs({
      args: [...argv],
      options: { project: { type: "string" }, name: { type: "string" } },
      allowPositionals: true,
    });
  } catch (error) {
    usage((error as Error).message);
  }
}

async function main(argv: readonly string[]): Promise<void> {
  const parsed = parse(argv);
  const [step, file, ...rest] = parsed.positionals;
  if (file === undefined || rest.length > 0) usage("give one step and one file");
  const { project, name } = parsed.values;
  const env = process.env;
  const path = resolve(file);
  if (step === "dump") {
    if (name !== undefined) usage("dump takes --project, not --name");
    const data = await dump(path, {
      cwd: process.cwd(),
      env,
      ...(project === undefined ? {} : { project }),
    });
    say(`wrote ${data.tickets.length} tickets of "${data.project.name}" to ${path}`);
  } else if (step === "load") {
    if (project !== undefined) usage("load takes --name, not --project");
    const data = readDumpFile(path);
    const loaded = await load(data, { env, ...(name === undefined ? {} : { name }) });
    say(
      `loaded ${data.tickets.length} tickets into project "${loaded.name}"; ` +
        `run "hacopa init --link ${loaded.name}" in its folder to open it there`,
    );
  } else {
    usage(`unknown step ${JSON.stringify(step)}`);
  }
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof HacopaError)) throw error;
    complain(error.message);
    process.exit(1);
  }
}
