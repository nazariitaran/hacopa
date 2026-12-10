// Recreates a project's data across a schema change: `dump` runs with the build that made the
// database, `load` with the new one. Both read and write the rows with SQL, keeping every id, rank,
// etag and time, so the new database lists the same tickets, statuses, milestones, plans, folders,
// pages and comments byte for byte. `load` also takes format 1 (before folders and pages), format 2
// (before comments), format 3 (before milestones), format 4 (before milestone etags), format 5
// (before plans), format 6 (before milestone and plan descriptions), format 7 (before closed
// folders), format 8 (before archiving), format 9 (before plan filters) and format 10 (before the
// Inbox) dumps, filling the absent tables as empty, the absent descriptions as null, every folder as
// open, every folder and page as live, giving each milestone of a format 4 dump a new etag, and
// turning each plan's include and exclude lists into the filter that holds the same tickets.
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
import {
  checkAuthor,
  checkCommentBody,
  checkThreadAnchors,
  type PageThreadAnchor,
} from "../src/core/comment.ts";
import { checkDependencies } from "../src/core/dependencies.ts";
import { HacopaError } from "../src/core/errors.ts";
import { checkFolderName, FolderTree } from "../src/core/folder.ts";
import { isProjectId } from "../src/core/ids.ts";
import { checkInboxTarget } from "../src/core/inbox.ts";
import { checkMilestoneName, isMilestoneDate } from "../src/core/milestone.ts";
import { sameName } from "../src/core/names.ts";
import { checkPageName } from "../src/core/page.ts";
import { parseFilter, quoteFilterText, storedFilter } from "../src/core/plan/filter.ts";
import { isLaneChoice } from "../src/core/plan/lanes.ts";
import { checkPlanName } from "../src/core/plan/record.ts";
import { checkProjectName } from "../src/core/project.ts";
import { rankParts } from "../src/core/rank.ts";
import { sanitize } from "../src/core/sanitize.ts";
import { isStatusCategory } from "../src/core/status.ts";
import { isEtag, newEtag } from "../src/core/ticket.ts";
import { resolveProject } from "../src/service/projects.ts";
import { projectDatabasePath, projectFolder } from "../src/store/paths.ts";
import { lockRegistry, projectById, projectByName, withProject } from "../src/store/registry.ts";
import { openDatabaseFile, SETTING, writeTransaction } from "../src/store/sqlite/database.ts";
import { createProjectDatabase } from "../src/store/sqlite/sqlite-store.ts";
import { readStatuses } from "../src/store/sqlite/status-rows.ts";

export const DUMP_VERSION = 11;

/**
 * Format 1 has no folders, pages, comments, milestones or plans, format 2 no comments, milestones
 * or plans, format 3 no milestones or plans, format 4 no milestone etags or plans, format 5 no
 * plans, format 6 no milestone or plan descriptions, format 7 no closed folders, format 8 no
 * archived folders or pages, format 9 keeps a plan's tickets in include and exclude lists, and
 * format 10 has no inbox items.
 */
const FIRST_VERSION = 1;
const SECOND_VERSION = 2;
const THIRD_VERSION = 3;
const FOURTH_VERSION = 4;
const FIFTH_VERSION = 5;
const SIXTH_VERSION = 6;
const SEVENTH_VERSION = 7;
const EIGHTH_VERSION = 8;
const NINTH_VERSION = 9;
const TENTH_VERSION = 10;
const VERSIONS = [
  FIRST_VERSION,
  SECOND_VERSION,
  THIRD_VERSION,
  FOURTH_VERSION,
  FIFTH_VERSION,
  SIXTH_VERSION,
  SEVENTH_VERSION,
  EIGHTH_VERSION,
  NINTH_VERSION,
  TENTH_VERSION,
  DUMP_VERSION,
];
const FIRST_SEQUENCES = ["status", "ticket", "tag"] as const;
const SECOND_SEQUENCES = [...FIRST_SEQUENCES, "folder", "page"] as const;
const THIRD_SEQUENCES = [
  ...SECOND_SEQUENCES,
  "page_thread",
  "page_comment",
  "ticket_comment",
] as const;
const FOURTH_SEQUENCES = [...THIRD_SEQUENCES, "milestone"] as const;
const FIFTH_SEQUENCES = [...FOURTH_SEQUENCES, "plan"] as const;
const SEQUENCES = [...FIFTH_SEQUENCES, "inbox_item"] as const;
type Sequence = (typeof SEQUENCES)[number];

const SEQUENCES_OF: Readonly<Record<number, readonly Sequence[]>> = {
  [FIRST_VERSION]: FIRST_SEQUENCES,
  [SECOND_VERSION]: SECOND_SEQUENCES,
  [THIRD_VERSION]: THIRD_SEQUENCES,
  [FOURTH_VERSION]: FOURTH_SEQUENCES,
  [FIFTH_VERSION]: FOURTH_SEQUENCES,
  [SIXTH_VERSION]: FIFTH_SEQUENCES,
  [SEVENTH_VERSION]: FIFTH_SEQUENCES,
  [EIGHTH_VERSION]: FIFTH_SEQUENCES,
  [NINTH_VERSION]: FIFTH_SEQUENCES,
  [TENTH_VERSION]: FIFTH_SEQUENCES,
  [DUMP_VERSION]: SEQUENCES,
};

export interface DumpStatus {
  readonly id: number;
  readonly name: string;
  readonly category: string;
  readonly position: number;
  readonly isFixed: boolean;
  readonly isStarting: boolean;
}

export interface DumpMilestone {
  readonly id: number;
  readonly name: string;
  readonly description: string | null;
  readonly position: number;
  /** `YYYY-MM-DD`, or null. */
  readonly date: string | null;
  readonly etag: string;
}

export interface DumpPlan {
  readonly id: number;
  readonly name: string;
  readonly description: string | null;
  readonly lanes: string;
  /** The filter's text, or null for none. */
  readonly filter: string | null;
  readonly etag: string;
}

/** One side of a format 9 plan's lists: ticket ids and milestone ids, each in id order. */
interface ListSide {
  readonly tickets: readonly number[];
  readonly milestones: readonly number[];
}

export interface DumpTicket {
  readonly id: number;
  readonly title: string;
  readonly description: string | null;
  readonly statusId: number;
  readonly assignee: string | null;
  /** Null when the ticket is in no milestone. */
  readonly milestoneId: number | null;
  readonly rank: string;
  /** Milliseconds since the Unix epoch, as the database holds them. */
  readonly created: number;
  readonly updated: number;
  readonly etag: string;
  readonly tagIds: readonly number[];
  readonly dependsOn: readonly number[];
}

export interface DumpFolder {
  readonly id: number;
  /** Null at the top level. */
  readonly parentId: number | null;
  readonly name: string;
  /** True when the Docs tree shows the folder closed. */
  readonly collapsed: boolean;
  readonly archived: boolean;
}

export interface DumpPage {
  readonly id: number;
  /** Null at the top level. */
  readonly folderId: number | null;
  readonly name: string;
  readonly body: string | null;
  readonly created: number;
  readonly updated: number;
  readonly etag: string;
  readonly archived: boolean;
}

export interface DumpPageComment {
  readonly id: number;
  readonly author: string | null;
  readonly body: string;
  readonly created: number;
}

export interface DumpPageThread {
  readonly id: number;
  readonly pageId: number;
  readonly resolved: boolean;
  readonly created: number;
  readonly updated: number;
  readonly anchors: readonly PageThreadAnchor[];
  readonly comments: readonly DumpPageComment[];
}

export interface DumpTicketComment {
  readonly id: number;
  readonly ticketId: number;
  readonly author: string | null;
  readonly body: string;
  readonly created: number;
}

export interface DumpInboxItem {
  readonly id: number;
  readonly pageCommentId: number | null;
  readonly ticketCommentId: number | null;
  readonly read: number | null;
  readonly created: number;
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
  readonly milestones: readonly DumpMilestone[];
  readonly tickets: readonly DumpTicket[];
  readonly plans: readonly DumpPlan[];
  readonly folders: readonly DumpFolder[];
  readonly pages: readonly DumpPage[];
  readonly pageThreads: readonly DumpPageThread[];
  readonly ticketComments: readonly DumpTicketComment[];
  readonly inboxItems: readonly DumpInboxItem[];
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

  const sequences: Record<Sequence, number> = {
    status: 0,
    ticket: 0,
    tag: 0,
    folder: 0,
    page: 0,
    page_thread: 0,
    page_comment: 0,
    ticket_comment: 0,
    milestone: 0,
    plan: 0,
    inbox_item: 0,
  };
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
  const milestones = db
    .query<DumpMilestone, []>(
      "SELECT id, name, description, position, date, etag FROM milestone ORDER BY id",
    )
    .all()
    .map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      position: row.position,
      date: row.date,
      etag: row.etag,
    }));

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
    milestone_id: number | null;
    rank: string;
    created: number;
    updated: number;
    etag: string;
  }
  const tickets = db
    .query<TicketRow, []>(
      `SELECT id, title, description, status_id, assignee, milestone_id, rank, created, updated,
       etag FROM ticket ORDER BY id`,
    )
    .all()
    .map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      statusId: row.status_id,
      assignee: row.assignee,
      milestoneId: row.milestone_id,
      rank: row.rank,
      created: row.created,
      updated: row.updated,
      etag: row.etag,
      tagIds: tagIds.get(row.id) ?? [],
      dependsOn: dependsOn.get(row.id) ?? [],
    }));

  const plans: DumpPlan[] = db
    .query<DumpPlan, []>("SELECT id, name, description, lanes, filter, etag FROM plan ORDER BY id")
    .all()
    .map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      lanes: row.lanes,
      filter: row.filter,
      etag: row.etag,
    }));

  const folders = db
    .query<
      { id: number; parentId: number | null; name: string; collapsed: number; archived: number },
      []
    >("SELECT id, parent_id AS parentId, name, collapsed, archived FROM folder ORDER BY id")
    .all()
    .map((row) => ({
      id: row.id,
      parentId: row.parentId,
      name: row.name,
      collapsed: row.collapsed === 1,
      archived: row.archived === 1,
    }));
  const pages = db
    .query<Omit<DumpPage, "archived"> & { archived: number }, []>(
      `SELECT id, folder_id AS folderId, name, body, created, updated, etag, archived
       FROM page ORDER BY id`,
    )
    .all()
    .map((row) => ({
      id: row.id,
      folderId: row.folderId,
      name: row.name,
      body: row.body,
      created: row.created,
      updated: row.updated,
      etag: row.etag,
      archived: row.archived === 1,
    }));

  const anchorsByThread = new Map<number, PageThreadAnchor[]>();
  interface AnchorRow {
    thread_id: number;
    segment_key: string;
    start: number;
    end: number;
    quote: string;
    prefix: string;
    suffix: string;
    detached: number;
  }
  for (const row of db
    .query<AnchorRow, []>(
      `SELECT thread_id, segment_key, start, end, quote, prefix, suffix, detached
       FROM page_thread_anchor ORDER BY thread_id, position`,
    )
    .all()) {
    const anchor: PageThreadAnchor = {
      segmentKey: row.segment_key,
      start: row.start,
      end: row.end,
      quote: row.quote,
      prefix: row.prefix,
      suffix: row.suffix,
      detached: row.detached !== 0,
    };
    const list = anchorsByThread.get(row.thread_id);
    if (list === undefined) anchorsByThread.set(row.thread_id, [anchor]);
    else list.push(anchor);
  }

  const commentsByThread = new Map<number, DumpPageComment[]>();
  interface PageCommentRow {
    id: number;
    thread_id: number;
    author: string | null;
    body: string;
    created: number;
  }
  for (const row of db
    .query<PageCommentRow, []>(
      "SELECT id, thread_id, author, body, created FROM page_comment ORDER BY thread_id, id",
    )
    .all()) {
    const comment: DumpPageComment = {
      id: row.id,
      author: row.author,
      body: row.body,
      created: row.created,
    };
    const list = commentsByThread.get(row.thread_id);
    if (list === undefined) commentsByThread.set(row.thread_id, [comment]);
    else list.push(comment);
  }

  interface ThreadRow {
    id: number;
    page_id: number;
    resolved: number;
    created: number;
    updated: number;
  }
  const pageThreads: DumpPageThread[] = db
    .query<ThreadRow, []>(
      "SELECT id, page_id, resolved, created, updated FROM page_thread ORDER BY id",
    )
    .all()
    .map((row) => ({
      id: row.id,
      pageId: row.page_id,
      resolved: row.resolved !== 0,
      created: row.created,
      updated: row.updated,
      anchors: anchorsByThread.get(row.id) ?? [],
      comments: commentsByThread.get(row.id) ?? [],
    }));

  const ticketComments: DumpTicketComment[] = db
    .query<DumpTicketComment, []>(
      "SELECT id, ticket_id AS ticketId, author, body, created FROM ticket_comment ORDER BY id",
    )
    .all()
    .map((row) => ({
      id: row.id,
      ticketId: row.ticketId,
      author: row.author,
      body: row.body,
      created: row.created,
    }));

  const inboxItems = db
    .query<DumpInboxItem, []>(
      `SELECT id, page_comment_id AS pageCommentId, ticket_comment_id AS ticketCommentId, read,
              created
       FROM inbox_item ORDER BY id`,
    )
    .all()
    .map((row) => ({
      id: row.id,
      pageCommentId: row.pageCommentId,
      ticketCommentId: row.ticketCommentId,
      read: row.read,
      created: row.created,
    }));

  return {
    project: { id, name },
    settings,
    sequences,
    statuses,
    tags,
    milestones,
    tickets,
    plans,
    folders,
    pages,
    pageThreads,
    ticketComments,
    inboxItems,
  };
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
const isBool = (v: unknown) => typeof v === "boolean";
const isTextOrNull = (v: unknown) => v === null || typeof v === "string";
const isFlag = (v: unknown) => typeof v === "boolean";
const isIds = (v: unknown) => Array.isArray(v) && v.every(isId);
const isIdOrNull = (v: unknown) => v === null || isId(v);
const isIntOrNull = (v: unknown) => v === null || isInt(v);
const isPlanSide = (v: unknown) => isObject(v) && isIds(v.tickets) && isIds(v.milestones);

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
  const version = value.version;
  if (typeof version !== "number" || !VERSIONS.includes(version)) {
    throw invalid(
      `its version is ${JSON.stringify(version)}; this script reads ` +
        `${VERSIONS.slice(0, -1).join(", ")} and ${DUMP_VERSION}`,
    );
  }
  const sequenceNames = SEQUENCES_OF[version] ?? SEQUENCES;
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
    !sequenceNames.every((name) => isInt(sequences[name]) && (sequences[name] as number) >= 0)
  ) {
    throw invalid(`sequences does not hold a number for each of ${sequenceNames.join(", ")}`);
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
    ...(version >= FOURTH_VERSION ? { milestoneId: isIdOrNull } : {}),
  });
  if (version >= SECOND_VERSION) {
    checkList(value.folders, "folders", {
      id: isId,
      parentId: isIdOrNull,
      name: isText,
      ...(version >= EIGHTH_VERSION ? { collapsed: isBool } : {}),
      ...(version >= NINTH_VERSION ? { archived: isBool } : {}),
    });
    checkList(value.pages, "pages", {
      id: isId,
      folderId: isIdOrNull,
      name: isText,
      body: isTextOrNull,
      created: isInt,
      updated: isInt,
      etag: isText,
      ...(version >= NINTH_VERSION ? { archived: isBool } : {}),
    });
  }
  if (version >= THIRD_VERSION) {
    checkList(value.pageThreads, "pageThreads", {
      id: isId,
      pageId: isId,
      resolved: isFlag,
      created: isInt,
      updated: isInt,
      anchors: Array.isArray,
      comments: Array.isArray,
    });
    const threads = value.pageThreads as Record<string, unknown>[];
    threads.forEach((thread, n) => {
      checkList(thread.anchors, `pageThreads[${n}].anchors`, {
        segmentKey: isText,
        start: isInt,
        end: isInt,
        quote: isText,
        prefix: isText,
        suffix: isText,
        detached: isFlag,
      });
      checkList(thread.comments, `pageThreads[${n}].comments`, {
        id: isId,
        author: isTextOrNull,
        body: isText,
        created: isInt,
      });
    });
    checkList(value.ticketComments, "ticketComments", {
      id: isId,
      ticketId: isId,
      author: isTextOrNull,
      body: isText,
      created: isInt,
    });
  }
  if (version >= FOURTH_VERSION) {
    checkList(value.milestones, "milestones", {
      id: isId,
      name: isText,
      position: isInt,
      date: isTextOrNull,
      ...(version >= FIFTH_VERSION ? { etag: isText } : {}),
      ...(version >= SEVENTH_VERSION ? { description: isTextOrNull } : {}),
    });
  }
  if (version >= SIXTH_VERSION) {
    checkList(value.plans, "plans", {
      id: isId,
      name: isText,
      ...(version >= SEVENTH_VERSION ? { description: isTextOrNull } : {}),
      lanes: isText,
      etag: isText,
      ...(version >= TENTH_VERSION
        ? { filter: isTextOrNull }
        : { include: isPlanSide, exclude: isPlanSide }),
    });
  }
  if (version >= DUMP_VERSION) {
    checkList(value.inboxItems, "inboxItems", {
      id: isId,
      pageCommentId: isIdOrNull,
      ticketCommentId: isIdOrNull,
      read: isIntOrNull,
      created: isInt,
    });
  }
  const data = upgraded(value, version) as unknown as Dump;
  checkMilestones(data);
  checkPlans(data);
  checkRows(data);
  checkFolders(data.folders);
  checkPages(data.pages, data.folders);
  checkComments(data);
  checkInboxItems(data);
  return data;
}

/** A dump of an earlier format as the current one, with the tables it lacks empty. */
function upgraded(value: Record<string, unknown>, version: number): Record<string, unknown> {
  let data = value;
  const sequences = () => data.sequences as Record<string, number>;
  if (version < SECOND_VERSION) {
    data = { ...data, sequences: { ...sequences(), folder: 0, page: 0 }, folders: [], pages: [] };
  }
  if (version < THIRD_VERSION) {
    data = {
      ...data,
      sequences: { ...sequences(), page_thread: 0, page_comment: 0, ticket_comment: 0 },
      pageThreads: [],
      ticketComments: [],
    };
  }
  if (version < FOURTH_VERSION) {
    data = {
      ...data,
      sequences: { ...sequences(), milestone: 0 },
      milestones: [],
      tickets: (data.tickets as Record<string, unknown>[]).map((t) => ({
        ...t,
        milestoneId: null,
      })),
    };
  }
  if (version < FIFTH_VERSION) {
    data = {
      ...data,
      milestones: (data.milestones as Record<string, unknown>[]).map((m) => ({
        ...m,
        etag: newEtag(),
      })),
    };
  }
  if (version < SIXTH_VERSION) {
    data = { ...data, sequences: { ...sequences(), plan: 0 }, plans: [] };
  }
  if (version < SEVENTH_VERSION) {
    const described = (rows: unknown) =>
      (rows as Record<string, unknown>[]).map((row) => ({ ...row, description: null }));
    data = { ...data, milestones: described(data.milestones), plans: described(data.plans) };
  }
  if (version < EIGHTH_VERSION) {
    data = {
      ...data,
      folders: (data.folders as Record<string, unknown>[]).map((f) => ({ ...f, collapsed: false })),
    };
  }
  if (version < NINTH_VERSION) {
    const live = (rows: unknown) =>
      (rows as Record<string, unknown>[]).map((row) => ({ ...row, archived: false }));
    data = { ...data, folders: live(data.folders), pages: live(data.pages) };
  }
  if (version < TENTH_VERSION) {
    const names = new Map(
      (data.milestones as { id: number; name: string }[]).map((m) => [m.id, m.name]),
    );
    data = {
      ...data,
      plans: (data.plans as Record<string, unknown>[]).map(({ include, exclude, ...plan }) => ({
        ...plan,
        filter: listsFilter(plan.id as number, include as ListSide, exclude as ListSide, names),
      })),
    };
  }
  if (version < DUMP_VERSION) {
    data = { ...data, sequences: { ...sequences(), inbox_item: 0 }, inboxItems: [] };
  }
  return { ...data, version: DUMP_VERSION };
}

/**
 * The filter that holds what a format 9 plan's lists held: a ticket whose id is excluded is out, one
 * whose id is included in; else one whose milestone is excluded is out, one whose milestone is
 * included in, and any other in only when the plan includes nothing.
 */
export function listsFilter(
  plan: number,
  include: ListSide,
  exclude: ListSide,
  milestoneNames: ReadonlyMap<number, string>,
): string | null {
  // The store kept each ticket and milestone in one list at most, which the rule below relies on.
  for (const [what, listed] of [
    ["ticket", [...include.tickets, ...exclude.tickets]],
    ["milestone", [...include.milestones, ...exclude.milestones]],
  ] as const) {
    const seen = new Set<number>();
    for (const id of listed) {
      if (seen.has(id)) throw invalid(`plan ${plan} lists ${what} ${id} twice`);
      seen.add(id);
    }
  }
  const named = (ids: readonly number[]) =>
    ids.map((id) => {
      const name = milestoneNames.get(id);
      if (name === undefined)
        throw invalid(`plan ${plan} lists milestone ${id}, which the dump lacks`);
      return quoteFilterText(name);
    });
  const compare = (field: string, values: readonly string[], negated: boolean) =>
    values.length === 1
      ? `${field} ${negated ? "!=" : "="} ${values[0]}`
      : `${field} ${negated ? "not in" : "in"} (${values.join(", ")})`;
  const ids = (list: readonly number[]) => list.map(String);
  named(exclude.milestones);
  const parts: string[] = [];
  if (include.tickets.length > 0) parts.push(compare("id", ids(include.tickets), false));
  if (include.milestones.length > 0) {
    parts.push(compare("milestone", named(include.milestones), false));
  }
  let held: string | null;
  if (parts.length > 0) held = parts.join(" or ");
  else if (exclude.milestones.length > 0) {
    held = compare("milestone", named(exclude.milestones), true);
  } else held = null;
  if (exclude.tickets.length === 0) return held;
  const out = compare("id", ids(exclude.tickets), true);
  if (held === null) return out;
  return `${out} and ${parts.length > 1 ? `(${held})` : held}`;
}

/** Plan names are unique ignoring case beyond ASCII only in code, as are the lane and filter rules. */
function checkPlans(data: Dump): void {
  checkUniqueIds(data.plans, "plan");
  const kept: DumpPlan[] = [];
  for (const plan of data.plans) {
    const problem = nameError(() => checkPlanName(plan.name));
    if (problem !== undefined) throw invalid(`plan ${plan.id}: ${problem}`);
    const holder = kept.find((p) => sameName(p.name, plan.name));
    if (holder !== undefined) throw invalid(`plans ${holder.id} and ${plan.id} have the same name`);
    kept.push(plan);
    if (!isLaneChoice(plan.lanes)) throw invalid(`plan ${plan.id} has lanes of an unknown kind`);
    if (plan.description === "") {
      throw invalid(`plan ${plan.id} has an empty description rather than null`);
    }
    if (plan.filter !== null && storedFilter(plan.filter) === null) {
      throw invalid(`plan ${plan.id} has a blank filter rather than null`);
    }
    const filterProblem = nameError(() => parseFilter(plan.filter ?? ""));
    if (filterProblem !== undefined) throw invalid(`plan ${plan.id}: ${filterProblem}`);
    if (!isEtag(plan.etag)) throw invalid(`plan ${plan.id} has a malformed etag`);
  }
}

/** Milestone names are unique ignoring case beyond ASCII only in code, as are the date rules. */
function checkMilestones(data: Dump): void {
  checkUniqueIds(data.milestones, "milestone");
  const kept: DumpMilestone[] = [];
  for (const milestone of data.milestones) {
    const problem = nameError(() => checkMilestoneName(milestone.name));
    if (problem !== undefined) throw invalid(`milestone ${milestone.id}: ${problem}`);
    const holder = kept.find((m) => sameName(m.name, milestone.name));
    if (holder !== undefined) {
      throw invalid(`milestones ${holder.id} and ${milestone.id} have the same name`);
    }
    kept.push(milestone);
    if (milestone.date !== null && !isMilestoneDate(milestone.date)) {
      throw invalid(`milestone ${milestone.id} has a date that is not a real day`);
    }
    if (!isEtag(milestone.etag)) throw invalid(`milestone ${milestone.id} has a malformed etag`);
    if (milestone.description === "") {
      throw invalid(`milestone ${milestone.id} has an empty description rather than null`);
    }
  }
  const positions = data.milestones.map((m) => m.position).sort((a, b) => a - b);
  if (positions.some((position, n) => position !== n)) {
    throw invalid("the milestone positions are not 0 to n - 1");
  }
  const ids = new Set(data.milestones.map((m) => m.id));
  for (const ticket of data.tickets) {
    if (ticket.milestoneId !== null && !ids.has(ticket.milestoneId)) {
      throw invalid(
        `ticket ${ticket.id} is in milestone ${ticket.milestoneId}, which the dump lacks`,
      );
    }
  }
}

/**
 * The rules a hand-edited or truncated dump could break and the schema does not enforce. Status, tag
 * and ticket names are not checked: a dump comes from hacopa itself.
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

function nameError(check: () => void): string | undefined {
  try {
    check();
    return undefined;
  } catch (error) {
    if (!(error instanceof HacopaError)) throw error;
    return error.message;
  }
}

function checkUniqueIds(rows: readonly { readonly id: number }[], what: string): void {
  const seen = new Set<number>();
  for (const row of rows) {
    if (seen.has(row.id)) throw invalid(`two ${what}s have the id ${row.id}`);
    seen.add(row.id);
  }
}

/**
 * Folder and page names are checked, since their uniqueness ignoring case beyond ASCII is kept only
 * in code, and the folders must form a tree for their rows to be written parents first.
 */
function checkFolders(folders: readonly DumpFolder[]): void {
  checkUniqueIds(folders, "folder");
  const ids = new Set(folders.map((f) => f.id));
  for (const folder of folders) {
    const problem = nameError(() => checkFolderName(folder.name));
    if (problem !== undefined) throw invalid(`folder ${folder.id}: ${problem}`);
    if (folder.parentId !== null && !ids.has(folder.parentId)) {
      throw invalid(`folder ${folder.id} is in folder ${folder.parentId}, which the dump lacks`);
    }
  }
  const tree = new FolderTree(folders);
  const reached = new Set(tree.below(null).map((f) => f.id));
  const looped = folders.find((f) => !reached.has(f.id));
  if (looped !== undefined) throw invalid(`folder ${looped.id} is below itself`);
  for (const folder of folders) {
    const holder = tree.child(folder.parentId, folder.name);
    if (holder !== undefined && holder.id !== folder.id) {
      throw invalid(`folders ${holder.id} and ${folder.id} have the same name in one folder`);
    }
    const parent = folder.parentId === null ? undefined : tree.get(folder.parentId);
    if (parent?.archived === true && !folder.archived) {
      throw invalid(`folder ${folder.id} is live in the archived folder ${parent.id}`);
    }
  }
}

function checkPages(pages: readonly DumpPage[], folders: readonly DumpFolder[]): void {
  checkUniqueIds(pages, "page");
  const folderIds = new Set(folders.map((f) => f.id));
  const archivedFolders = new Set(folders.filter((f) => f.archived).map((f) => f.id));
  const kept: DumpPage[] = [];
  for (const page of pages) {
    const problem = nameError(() => checkPageName(page.name));
    if (problem !== undefined) throw invalid(`page ${page.id}: ${problem}`);
    const holder = kept.find((p) => sameName(p.name, page.name));
    if (holder !== undefined) {
      throw invalid(`pages ${holder.id} and ${page.id} have the same name`);
    }
    kept.push(page);
    if (page.folderId !== null && !folderIds.has(page.folderId)) {
      throw invalid(`page ${page.id} is in folder ${page.folderId}, which the dump lacks`);
    }
    if (page.folderId !== null && archivedFolders.has(page.folderId) && !page.archived) {
      throw invalid(`page ${page.id} is live in the archived folder ${page.folderId}`);
    }
    if (page.body === "") throw invalid(`page ${page.id} has an empty body rather than null`);
    if (!isEtag(page.etag)) throw invalid(`page ${page.id} has a malformed etag`);
  }
}

function checkComments(data: Dump): void {
  checkUniqueIds(data.pageThreads, "page thread");
  const allPageComments = data.pageThreads.flatMap((t) => t.comments);
  checkUniqueIds(allPageComments, "page comment");
  checkUniqueIds(data.ticketComments, "ticket comment");

  const pageIds = new Set(data.pages.map((p) => p.id));
  const ticketIds = new Set(data.tickets.map((t) => t.id));

  for (const thread of data.pageThreads) {
    if (!pageIds.has(thread.pageId)) {
      throw invalid(`page thread ${thread.id} is on page ${thread.pageId}, which the dump lacks`);
    }
    const anchorProblem = nameError(() => checkThreadAnchors(thread.anchors));
    if (anchorProblem !== undefined) {
      throw invalid(`page thread ${thread.id}: ${anchorProblem}`);
    }
    if (thread.comments.length === 0) {
      throw invalid(`page thread ${thread.id} has no comments`);
    }
    for (const comment of thread.comments) {
      const bodyProblem = nameError(() => checkCommentBody(comment.body));
      if (bodyProblem !== undefined) {
        throw invalid(`page comment ${comment.id}: ${bodyProblem}`);
      }
      if (comment.author === "") {
        throw invalid(`page comment ${comment.id} has an empty author rather than null`);
      }
      const authorProblem = nameError(() => checkAuthor(comment.author));
      if (authorProblem !== undefined) {
        throw invalid(`page comment ${comment.id}: ${authorProblem}`);
      }
    }
  }

  for (const comment of data.ticketComments) {
    if (!ticketIds.has(comment.ticketId)) {
      throw invalid(
        `ticket comment ${comment.id} is on ticket ${comment.ticketId}, which the dump lacks`,
      );
    }
    const bodyProblem = nameError(() => checkCommentBody(comment.body));
    if (bodyProblem !== undefined) {
      throw invalid(`ticket comment ${comment.id}: ${bodyProblem}`);
    }
    if (comment.author === "") {
      throw invalid(`ticket comment ${comment.id} has an empty author rather than null`);
    }
    const authorProblem = nameError(() => checkAuthor(comment.author));
    if (authorProblem !== undefined) {
      throw invalid(`ticket comment ${comment.id}: ${authorProblem}`);
    }
  }
}

function checkInboxItems(data: Dump): void {
  checkUniqueIds(data.inboxItems, "inbox item");
  const pageCommentIds = new Set(data.pageThreads.flatMap((t) => t.comments.map((c) => c.id)));
  const ticketCommentIds = new Set(data.ticketComments.map((c) => c.id));
  const flagged = new Set<string>();
  for (const item of data.inboxItems) {
    const targetProblem = nameError(() =>
      checkInboxTarget(item.pageCommentId, item.ticketCommentId),
    );
    if (targetProblem !== undefined) throw invalid(`inbox item ${item.id}: ${targetProblem}`);
    const [kind, commentId, known] =
      item.pageCommentId !== null
        ? ["page", item.pageCommentId, pageCommentIds]
        : ["ticket", item.ticketCommentId ?? 0, ticketCommentIds];
    if (!known.has(commentId)) {
      throw invalid(
        `inbox item ${item.id} is on ${kind} comment ${commentId}, which the dump lacks`,
      );
    }
    const key = `${kind} ${commentId}`;
    if (flagged.has(key)) throw invalid(`${kind} comment ${commentId} has two inbox items`);
    flagged.add(key);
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
  const milestone = db.query(
    `INSERT INTO milestone (id, name, description, position, date, etag)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  for (const m of data.milestones) {
    milestone.run(m.id, m.name, m.description, m.position, m.date, m.etag);
  }
  const ticket = db.query(
    `INSERT INTO ticket
       (id, title, description, status_id, assignee, milestone_id, rank, created, updated, etag)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      t.milestoneId,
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
  const plan = db.query(
    "INSERT INTO plan (id, name, description, lanes, filter, etag) VALUES (?, ?, ?, ?, ?, ?)",
  );
  for (const p of data.plans) plan.run(p.id, p.name, p.description, p.lanes, p.filter, p.etag);
  const folder = db.query(
    "INSERT INTO folder (id, parent_id, name, collapsed, archived) VALUES (?, ?, ?, ?, ?)",
  );
  const collapsed = new Map(data.folders.map((f) => [f.id, f.collapsed]));
  for (const f of new FolderTree(data.folders).below(null)) {
    folder.run(f.id, f.parentId, f.name, collapsed.get(f.id) === true ? 1 : 0, f.archived ? 1 : 0);
  }
  const page = db.query(
    `INSERT INTO page (id, folder_id, name, body, created, updated, etag, archived)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const p of data.pages) {
    page.run(p.id, p.folderId, p.name, p.body, p.created, p.updated, p.etag, p.archived ? 1 : 0);
  }
  const pageThread = db.query(
    `INSERT INTO page_thread (id, page_id, resolved, created, updated)
     VALUES (?, ?, ?, ?, ?)`,
  );
  const pageThreadAnchor = db.query(
    `INSERT INTO page_thread_anchor
       (thread_id, position, segment_key, start, end, quote, prefix, suffix, detached)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const pageComment = db.query(
    `INSERT INTO page_comment (id, thread_id, author, body, created)
     VALUES (?, ?, ?, ?, ?)`,
  );
  for (const thread of data.pageThreads) {
    pageThread.run(
      thread.id,
      thread.pageId,
      thread.resolved ? 1 : 0,
      thread.created,
      thread.updated,
    );
    thread.anchors.forEach((anchor, position) => {
      pageThreadAnchor.run(
        thread.id,
        position,
        anchor.segmentKey,
        anchor.start,
        anchor.end,
        anchor.quote,
        anchor.prefix,
        anchor.suffix,
        anchor.detached ? 1 : 0,
      );
    });
    for (const comment of thread.comments) {
      pageComment.run(comment.id, thread.id, comment.author, comment.body, comment.created);
    }
  }
  const ticketComment = db.query(
    `INSERT INTO ticket_comment (id, ticket_id, author, body, created)
     VALUES (?, ?, ?, ?, ?)`,
  );
  for (const comment of data.ticketComments) {
    ticketComment.run(comment.id, comment.ticketId, comment.author, comment.body, comment.created);
  }
  const inboxItem = db.query(
    `INSERT INTO inbox_item (id, page_comment_id, ticket_comment_id, read, created)
     VALUES (?, ?, ?, ?, ?)`,
  );
  for (const item of data.inboxItems) {
    inboxItem.run(item.id, item.pageCommentId, item.ticketCommentId, item.read, item.created);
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
    say(
      `wrote ${data.tickets.length} tickets and ${data.pages.length} pages of ` +
        `"${data.project.name}" to ${path}`,
    );
  } else if (step === "load") {
    if (project !== undefined) usage("load takes --name, not --project");
    const data = readDumpFile(path);
    const loaded = await load(data, { env, ...(name === undefined ? {} : { name }) });
    say(
      `loaded ${data.tickets.length} tickets and ${data.pages.length} pages into project ` +
        `"${loaded.name}"; ` +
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
